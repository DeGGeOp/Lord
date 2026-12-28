import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { distToEdges, pointInPoly, type P2 } from '../core/geom';
const distEdge = (x: number, z: number, p: P2[]) => distToEdges(x, z, p);
import { DAY, isNight } from '../data/daynight';
import { hash01 } from '../data/fidget';
import { LABOR } from '../data/labor';
import { WATER, WELL, vesselOf, usePerSecond, type Vessel } from '../data/water';
import type { BuildingState } from '../entities/Building';
import { getLayout, localToWorld } from '../entities/BuildingLayout';
import type { Household } from '../entities/Household';
import type { UnitStateData, WaterPhase, WaterTrip } from '../entities/Unit';
import { wellSpots } from '../entities/WellGeom';
import type { ColliderSystem } from './ColliderSystem';
import type { FactionController } from './FactionController';
import type { LaborSystem } from './Labor';
import { parted, stranded, walk } from './Movement';
import { isChild } from './People';

/** 물통 자리 (월드): 물통 가운데, 다가가 서는 점, 높이 */
export interface JarSpot { x: number; z: number; ax: number; az: number; house: number }

export type JarStatus = 'ample' | 'low' | 'empty';

/** 우물에서 하는 동작 순서 (두레박 throw~pour는 횟수만큼 되풀이) */
const DRAW_LOOP: WaterPhase[] = ['throw', 'lower', 'pull', 'pour'];

const JAR_UID = -9;

/**
 * 물 (수맥 없이). 수치는 data/water.
 * - 가구마다 물통(Household.water). 시간이 지나면 가구 인원에 비례해 줄어든다.
 * - 물통이 WATER.fetchBelow 아래면 한 사람이 물을 길으러 간다 (가구마다 한 번에 한 명).
 *   누가: 노동 종류 fetch_water 자격이 있는 쉬는 주민(villager·child) 중 who 순서(성인 여자 → 아이 → 성인 남자) → 가까운 사람.
 *   일하러 배정된 사람(일꾼 역할)은 일을 놓은 동안만 (밤·쉬는 때에는 주민으로 돌아와 있다) — 밤에는 아무도 안 간다.
 * - 우물: 집안 우물(같은 부지)이 먼저, 없으면 반경 안 가장 가까운 공용 우물. 남의 집안 우물은 안 쓴다.
 * - 동작: 물통에서 빈 그릇 챙기기 → 우물 → (자리가 다 차면 차례 기다리기) → 그릇 내려놓기 →
 *   두레박 던지기·내리기·줄 당기기·붓기 × 횟수 → 두레박 걸쳐 놓기 → 이기·메기 → 집 물통에 붓기 → 그릇 두기.
 * - 물이 바닥난 가구는 만족도가 떨어진다 (수정자 'satisfaction.water'). 예전 세이브는 첫날 벌점 없음 (state.waterGrace).
 * 일하는 동안 역할은 'water', home = 우물 uid. 끝나면 주민으로 돌아간다 (집 배정은 HouseholdSystem).
 */
export class WaterSystem implements System {
  readonly name = 'water';
  /** 디버그: 물 쓰는 속도 배율 */
  useSpeed = 1;
  /** 하루 흐름 배속 (VillagerSystem.daySpeed — main이 잇는다) */
  daySpeed: () => number = () => 1;
  /** 가구 부지 다각형 (main이 PlotSystem으로 채운다) */
  plotPoly: (plotId: number) => P2[] | undefined = () => undefined;
  /** 가구의 집 (부엌이 있는 완공된 집) */
  houseOf: (h: Household) => BuildingState | undefined = () => undefined;
  private acc = 0;
  private rand = simRandom;
  private jars = new Map<number, { key: string; spot: JarSpot }>();
  private jarKey = '';
  private slotCache = new Map<number, { key: string; pts: [number, number][] }>();
  /** 줄이 길어 돌아간 가구: 이 시각(날) 전엔 다시 안 간다 (저장 안 함) */
  private retryAt = new Map<number, number>();
  private ticket = 0;

  constructor(private state: GameState, private labor: LaborSystem, private faction: FactionController, private colliders: ColliderSystem) {}

  // ── 우물 ─────────────────────────────

  isWell(b: BuildingState) { return Registry.building(b.defId).role.type === 'well'; }
  wells(): BuildingState[] { return this.state.buildings.filter((b) => b.status === 'complete' && this.isWell(b)); }

  /** 우물 사용 반경 (수정자 'well.radius') */
  radius(defId = 'well'): number {
    const r = Registry.building(defId).role;
    return this.faction.apply('well.radius', r.type === 'well' ? r.radius : WATER.radius);
  }

  /** 이 가구가 쓰는 우물: 집안 우물 먼저, 아니면 반경 안 가장 가까운 공용 우물 */
  wellFor(h: Household): BuildingState | undefined {
    const ws = this.wells();
    const home = ws.find((b) => b.plot === h.plot);
    if (home) return home;
    const j = this.jar(h);
    if (!j) return undefined;
    let best: BuildingState | undefined, bd = Infinity;
    for (const b of ws) {
      if (b.plot != null) continue;
      const d = Math.hypot(b.x - j.x, b.z - j.z);
      if (d <= this.radius(b.defId) && d < bd && !parted(j.x, j.z, b.x, b.z)) { bd = d; best = b; }
    }
    return best;
  }

  /** 이 우물을 쓰는 가구 수 (패널) */
  usersOf(b: BuildingState): number {
    return this.state.households.filter((h) => this.wellFor(h)?.uid === b.uid).length;
  }

  /** 자리 (월드) */
  spotsOf(b: BuildingState) {
    return wellSpots().map((s) => {
      const [x, z] = localToWorld(s.x, s.z, b.x, b.z, b.rot);
      const [sx, sz] = localToWorld(s.sx, s.sz, b.x, b.z, b.rot);
      return { x, z, sx, sz, fx: b.x, fz: b.z };
    });
  }

  /**
   * 줄 자리 (월드, 앞에서부터): 물 긷는 자리에서 우물 바깥으로 한 줄.
   * 충돌체와 겹치는 자리는 앞자리를 축으로 조금씩 좌우로 꺾는다. 우물마다 한 번 계산해 둔다
   */
  queueSlots(b: BuildingState): [number, number][] {
    const key = `${b.x}|${b.z}|${b.rot}`;
    const hit = this.slotCache.get(b.uid);
    if (hit && hit.key === key) return hit.pts;
    const Q = WELL.queue;
    const s = wellSpots()[0];
    const [sx, sz] = localToWorld(s.x, s.z, b.x, b.z, b.rot);
    let dx = sx - b.x, dz = sz - b.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const pts: [number, number][] = [];
    let px = sx, pz = sz, d = Q.first;
    for (let k = 0; k < Q.max + 1; k++) {
      let best: [number, number] | undefined;
      for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) {
        const c = Math.cos(turn), sn = Math.sin(turn);
        const ex = dx * c - dz * sn, ez = dx * sn + dz * c;
        const x = px + ex * d, z = pz + ez * d;
        if (!this.colliders.blockedAt(x, z)) { best = [x, z]; dx = ex; dz = ez; break; }
      }
      if (!best) best = [px + dx * d, pz + dz * d];
      pts.push(best);
      [px, pz] = best;
      d = Q.gap;
    }
    this.slotCache.set(b.uid, { key, pts });
    return pts;
  }

  /** 이 우물에 줄 선 사람 (차례대로) */
  queueOf(b: BuildingState): UnitStateData[] {
    return this.state.units.filter((x) => x.role === 'water' && x.water?.well === b.uid && x.water.phase === 'queue').sort((p, q) => (p.water!.q ?? 0) - (q.water!.q ?? 0));
  }

  /** 줄이 꽉 차지 않은 다른 우물 (이 가구 물통에서 반경 안, 가까운 것) */
  private otherWell(h: Household, not: number): BuildingState | undefined {
    const j = this.jar(h);
    if (!j) return undefined;
    let best: BuildingState | undefined, bd = Infinity;
    for (const b of this.wells()) {
      if (b.uid === not || (b.plot != null && b.plot !== h.plot)) continue;
      const d = Math.hypot(b.x - j.x, b.z - j.z);
      if (d > this.radius(b.defId) || d >= bd) continue;
      if (this.queueOf(b).length >= WELL.queue.max) continue;
      bd = d; best = b;
    }
    return best;
  }

  // ── 물통 ─────────────────────────────

  /** 물통 자리: 집 부엌 칸 바깥쪽 (앞면이 아닌 쪽 먼저, 문 앞은 피한다) — 집이 없으면 부지 가운데 쯤 */
  jar(h: Household): JarSpot | undefined {
    const house = this.houseOf(h);
    const key = house ? `${house.uid}|${house.x}|${house.z}|${house.rot}` : `p${h.plot}`;
    const hit = this.jars.get(h.id);
    if (hit && hit.key === key) return hit.spot;
    let spot: JarSpot | undefined;
    if (house) spot = jarOfHouse(house, this.plotPoly(h.plot));
    if (!spot) {
      const poly = this.plotPoly(h.plot);
      if (poly?.length) {
        const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cz = poly.reduce((a, p) => a + p[1], 0) / poly.length;
        spot = { x: cx + 1.2, z: cz, ax: cx + 1.2, az: cz + 0.8, house: -1 };
      }
    }
    if (spot) this.jars.set(h.id, { key, spot });
    return spot;
  }

  capacity(_h?: Household) { return WATER.tub.capacity; }
  level(h: Household) { return h.water ?? WATER.tub.capacity; }

  status(h: Household): JarStatus {
    const f = this.level(h) / this.capacity(h);
    return f <= 1e-3 ? 'empty' : f >= WATER.ample ? 'ample' : 'low';
  }

  /** 만족도 물 배율 (0~1, 수정자 'satisfaction.water') */
  factor(h: Household): number {
    if (this.state.time < this.state.waterGrace) return 1;
    const S = WATER.shortage;
    const k = Math.min(1, (h.dry ?? 0) / S.days);
    return Math.max(0, Math.min(1, this.faction.apply('satisfaction.water', 1 - (1 - S.floor) * k)));
  }

  /** 물통 옆에 놓아 둔 그릇 — 이 집에서 물을 길을 사람(우선순위)의 그릇 */
  vesselOfHouse(h: Household): Vessel {
    const f = this.fetcherOf(h);
    if (f?.water) return f.water.vessel;
    const ms = h.members.map((id) => this.state.unit(id)).filter((u): u is UnitStateData => !!u);
    const order: Vessel[] = ['bucket', 'small', 'jige'];
    let best: Vessel | undefined;
    for (const u of ms) {
      const v = vesselOf(isChild(u) ? 'child' : 'adult', u.sex ?? 'm');
      if (!best || order.indexOf(v) < order.indexOf(best)) best = v;
    }
    return best ?? 'bucket';
  }

  /** 디버그: 물통 비우기 */
  empty(h: Household) { h.water = 0; }

  // ── 매 틱 ────────────────────────────

  update(dt: number): void {
    const st = this.state;
    const days = (dt * this.daySpeed()) / DAY.length;
    const grace = st.time < st.waterGrace;
    // 물 쓰기 + 바닥난 날 세기
    for (const h of st.households) {
      const cap = this.capacity(h);
      const use = usePerSecond(h.members.length, DAY.length) * dt * this.daySpeed() * this.useSpeed;
      h.water = Math.max(0, Math.min(cap, this.level(h) - use));
      if (h.water <= 1e-3 && !grace) h.dry = (h.dry ?? 0) + days * this.useSpeed;
      else if (h.dry) h.dry = Math.max(0, h.dry - days * WATER.shortage.recover * 4);
    }
    // 길으러 가는 중인 사람
    const taken = new Map<number, Map<number, number>>();
    const busy = new Set<number>();
    for (const u of st.units) {
      if (u.role !== 'water' || !u.water) continue;
      busy.add(u.water.hh);
      if (u.water.spot !== undefined) {
        let m = taken.get(u.water.well);
        if (!m) taken.set(u.water.well, (m = new Map()));
        m.set(u.water.spot, u.id);
      }
    }
    for (const u of st.units) {
      if (u.role !== 'water') continue;
      if (!u.water) { this.release(u); continue; }
      this.step(u, u.water, dt, taken);
    }
    // 물통 충돌체 (집이 바뀌면 다시)
    this.syncJars();
    if ((this.acc += dt) < WATER.interval) return;
    this.acc = 0;
    const clock = st.clock;
    if (isNight(clock) || clock < WATER.hours[0] || clock > WATER.hours[1]) return;
    for (const h of st.households) {
      if (busy.has(h.id) || this.level(h) >= this.capacity(h) * WATER.fetchBelow) continue;
      if ((this.retryAt.get(h.id) ?? -1) > st.time) continue;
      const well = this.wellFor(h);
      if (!well) continue;
      const u = this.pick(h, well);
      if (u) this.send(u, h, well);
    }
  }

  /** 길으러 갈 사람: 쉬는 가구원 중 who 순서 → 가까운 사람 */
  private pick(h: Household, well: BuildingState): UnitStateData | undefined {
    const who = LABOR.kinds.fetch_water.who;
    let best: UnitStateData | undefined, bs = Infinity;
    for (const id of h.members) {
      const u = this.state.unit(id);
      if (!u || (u.role !== 'villager' && u.role !== 'child') || u.debug || u.duty != null || u.ownFarm != null || u.unitType || u.inside != null || u.state === 'sit') continue;
      if ((u.age ?? 30) < WATER.minAge || !this.labor.can(u, 'fetch_water')) continue;
      const g = isChild(u) ? 'child' : 'adult', sex = u.sex ?? 'm';
      const rank = who.findIndex((r) => (!r.age || r.age === g) && (!r.sex || r.sex === sex));
      if (rank < 0) continue;
      const s = rank * 1000 + Math.hypot(u.x - well.x, u.z - well.z);
      if (s < bs) { bs = s; best = u; }
    }
    return best;
  }

  private send(u: UnitStateData, h: Household, well: BuildingState) {
    const vessel = vesselOf(isChild(u) ? 'child' : 'adult', u.sex ?? 'm');
    const V = WATER.vessel[vessel];
    const seed = u.seed ?? u.id;
    const total = Math.round(V.draws[0] + hash01(seed, 61) * (V.draws[1] - V.draws[0]));
    u.role = 'water';
    u.home = well.uid;
    u.state = 'toSpot';
    u.timer = 0;
    u.action = undefined;
    u.target = well.uid;
    u.tx = u.tz = undefined;
    u.run = false;
    u.water = { well: well.uid, hh: h.id, vessel, phase: 'toJar', t: 0, dur: 0, amt: 0, draws: total, total, bucket: 0 };
  }

  /** 끝·취소: 주민으로 (집 배정은 HouseholdSystem) */
  release(u: UnitStateData) {
    u.water = undefined;
    u.role = isChild(u) ? 'child' : 'villager';
    u.home = -1;
    u.state = 'idle';
    u.action = undefined;
    u.target = undefined;
    u.fx = u.fz = undefined;
    u.timer = simRandom() * 2;
  }

  /** 단계 길이 (사람마다·횟수마다 조금씩 다르게) */
  private dur(u: UnitStateData, ph: WaterPhase, k = 0): number {
    const r = WATER.act[ph];
    if (!r) return 0;
    const a = hash01((u.seed ?? u.id) + k * 13.1, 70 + ph.length) * 0.6 + this.rand() * 0.4;
    return r[0] + (r[1] - r[0]) * a;
  }

  private begin(u: UnitStateData, w: WaterTrip, ph: WaterPhase, k = 0) {
    w.phase = ph;
    w.t = 0;
    w.dur = this.dur(u, ph, k);
    u.action = ph;
    u.timer = 0;
    u.state = ph === 'toJar' || ph === 'toWell' || ph === 'toSpot' || ph === 'toHome' ? 'toSpot' : ph === 'queue' ? 'wait' : 'work';
  }

  private step(u: UnitStateData, w: WaterTrip, dt: number, taken: Map<number, Map<number, number>>) {
    const well = this.state.building(w.well);
    const h = this.state.household(w.hh);
    if (!h || !h.members.includes(u.id)) { this.release(u); return; }
    // 우물이 없어졌으면: 아직 물을 안 길었으면 그만두고, 길었으면 집으로
    if (!well || well.status !== 'complete') {
      if (w.amt > 0 && w.phase !== 'toHome' && w.phase !== 'jar' && w.phase !== 'put') { this.freeSpot(w, taken); this.begin(u, w, 'toHome'); }
      else if (w.amt <= 0 && w.phase !== 'toJar' && w.phase !== 'take' && w.phase !== 'put') { this.freeSpot(w, taken); this.release(u); return; }
    }
    const jar = this.jar(h);
    if (!jar) { this.release(u); return; }
    const V = WATER.vessel[w.vessel];
    const full = w.amt > 0;
    switch (w.phase) {
      case 'toJar':
        u.state = 'toSpot';
        if (walk(u, jar.ax, jar.az, dt)) { this.face(u, jar.x, jar.z); this.begin(u, w, 'take'); }
        return;
      case 'toWell': {
        u.state = 'toSpot';
        if (!well) return;
        const slots = this.queueSlots(well);
        const q0 = slots[0];
        // 가까이 오면: 자리가 비고 줄이 없으면 바로, 아니면 줄 끝에 선다 (줄이 꽉 찼으면 다른 우물 / 집으로)
        if (Math.hypot(u.x - q0[0], u.z - q0[1]) < WELL.queue.joinDist) {
          const line = this.queueOf(well);
          if (!line.length && this.reserve(u, w, well, taken) !== undefined) { this.begin(u, w, 'toSpot'); return; }
          if (line.length < WELL.queue.max) {
            w.q = this.state.time + (++this.ticket % 1000) * 1e-7;
            this.begin(u, w, 'queue');
            return;
          }
          const other = this.otherWell(h, well.uid);
          if (other) { w.well = other.uid; u.home = other.uid; u.target = other.uid; return; }
          this.retryAt.set(h.id, this.state.time + WELL.queue.retry);
          this.begin(u, w, 'toHome');
          return;
        }
        walk(u, q0[0], q0[1], dt);
        // 우물이 강 건너라 못 간다
        if (stranded(u)) { this.retryAt.set(h.id, this.state.time + WELL.queue.retry); this.begin(u, w, 'toHome'); }
        return;
      }
      case 'queue': {
        if (!well) return;
        const line = this.queueOf(well);
        const k = Math.max(0, line.indexOf(u));
        // 맨 앞이고 자리가 비면 물 긷는 자리로
        if (k === 0 && this.reserve(u, w, well, taken) !== undefined) { w.q = undefined; this.begin(u, w, 'toSpot'); return; }
        // 내 칸으로 걸어서 당긴다 (순간이동 없음)
        const [qx, qz] = this.queueSlots(well)[Math.min(k, WELL.queue.max)];
        if (Math.hypot(u.x - qx, u.z - qz) > 0.12) {
          u.state = 'toSpot';
          if (walk(u, qx, qz, dt)) u.state = 'wait';
        } else u.state = 'wait';
        if (u.state === 'wait') this.face(u, well.x, well.z);
        return;
      }
      case 'toSpot': {
        u.state = 'toSpot';
        if (!well || w.spot === undefined) { this.begin(u, w, 'toWell'); return; }
        const s = this.spotsOf(well)[w.spot];
        if (walk(u, s.x, s.z, dt)) { this.face(u, well.x, well.z); this.begin(u, w, 'set'); }
        return;
      }
      case 'toHome':
        u.state = 'toSpot';
        if (walk(u, jar.ax, jar.az, dt * (full ? V.speed : 1))) { this.face(u, jar.x, jar.z); this.begin(u, w, full ? 'jar' : 'put'); }
        return;
    }
    // 제자리 동작
    w.t += dt;
    u.timer = w.t;
    if (well && w.spot !== undefined && (w.phase === 'set' || DRAW_LOOP.includes(w.phase) || w.phase === 'hang' || w.phase === 'lift')) this.face(u, well.x, well.z);
    if (w.t < w.dur) {
      if (w.phase === 'pull') w.bucket = 1;
      return;
    }
    const drawn = w.total - w.draws;
    switch (w.phase) {
      case 'take': this.begin(u, w, 'toWell'); break;
      case 'set': this.begin(u, w, 'throw', drawn); break;
      case 'throw': this.begin(u, w, 'lower', drawn); break;
      case 'lower': w.bucket = 1; this.begin(u, w, 'pull', drawn); break;
      case 'pull': this.begin(u, w, 'pour', drawn); break;
      case 'pour':
        w.bucket = 0;
        w.draws--;
        w.amt = Math.min(V.capacity, V.capacity * ((w.total - w.draws) / w.total));
        if (w.draws > 0) this.begin(u, w, 'throw', drawn + 1);
        else this.begin(u, w, 'hang');
        break;
      case 'hang': this.begin(u, w, 'lift'); break;
      case 'lift':
        this.freeSpot(w, taken);
        this.begin(u, w, 'toHome');
        break;
      case 'jar':
        h.water = Math.min(this.capacity(h), this.level(h) + w.amt);
        w.amt = 0;
        this.begin(u, w, 'put');
        break;
      case 'put':
        this.release(u);
        break;
    }
  }

  private face(u: UnitStateData, x: number, z: number) { u.fx = x; u.fz = z; }

  /** 이 우물의 빈 자리 예약 (가까운 자리부터) */
  private reserve(u: UnitStateData, w: WaterTrip, b: BuildingState, taken: Map<number, Map<number, number>>): number | undefined {
    if (w.spot !== undefined) return w.spot;
    let m = taken.get(b.uid);
    if (!m) taken.set(b.uid, (m = new Map()));
    const spots = this.spotsOf(b);
    let best = -1, bd = Infinity;
    spots.forEach((s, i) => {
      if (m!.has(i)) return;
      const d = Math.hypot(s.x - u.x, s.z - u.z);
      if (d < bd) { bd = d; best = i; }
    });
    if (best < 0) return undefined;
    m.set(best, u.id);
    w.spot = best;
    return best;
  }

  private freeSpot(w: WaterTrip, taken: Map<number, Map<number, number>>) {
    if (w.spot === undefined) return;
    taken.get(w.well)?.delete(w.spot);
    w.spot = undefined;
  }

  /** 물 긷는 사람 (디버그·렌더) */
  fetchers(): UnitStateData[] { return this.state.units.filter((u) => u.role === 'water' && !!u.water); }

  /** 이 가구의 물 긷는 사람 */
  fetcherOf(h: Household): UnitStateData | undefined { return this.state.units.find((u) => u.role === 'water' && u.water?.hh === h.id); }

  /** 물통 충돌체 (작은 원) */
  private jarSpots: JarSpot[] = [];
  private syncJars() {
    const spots: JarSpot[] = [];
    for (const h of this.state.households) { const j = this.jar(h); if (j && j.house >= 0) spots.push(j); }
    if (spots.length === this.jarSpots.length && spots.every((s, i) => s === this.jarSpots[i])) return;
    this.jarSpots = spots;
    const key = spots.map((s) => `${s.x.toFixed(2)},${s.z.toFixed(2)}`).join('|');
    if (key === this.jarKey) return;
    this.jarKey = key;
    if (!spots.length) { this.colliders.dropStatic(JAR_UID); return; }
    const shapes = spots.map((s, i) => ({ id: `jar:${i}`, k: 'circle' as const, x: s.x, z: s.z, r: WATER_JAR_R }));
    const xs = spots.map((s) => s.x), zs = spots.map((s) => s.z);
    this.colliders.setStatic(JAR_UID, key, { shapes, floors: [], portals: [], box: { x0: Math.min(...xs) - 1, z0: Math.min(...zs) - 1, x1: Math.max(...xs) + 1, z1: Math.max(...zs) + 1 } });
  }

  /** 불러온 뒤: 예약은 단위 상태에서 다시 만들어지므로 물통 캐시만 버린다 */
  reset() { this.jars.clear(); this.jarKey = ''; this.slotCache.clear(); this.retryAt.clear(); }
}

/** 물통 반지름 (렌더 render/WaterRenderer와 같은 값) */
export const WATER_JAR_R = WATER.tub.r + 0.02;

/** 물통 옆 빈 그릇 자리 (물통 → 다가오는 쪽에 직각으로 비켜) */
export function vesselRestOf(j: JarSpot): { x: number; z: number; heading: number } {
  const dx = j.ax - j.x, dz = j.az - j.z, l = Math.hypot(dx, dz) || 1;
  return { x: j.x + (-dz / l) * 0.6 + (dx / l) * 0.15, z: j.z + (dx / l) * 0.6 + (dz / l) * 0.15, heading: Math.atan2(dx, dz) };
}

/**
 * 집의 물통 자리: 부엌 칸 둘레 네 변 중 (뒤·옆 먼저) 기단 바깥으로 밀어낸 점.
 * 문·댓돌 앞 1.1m 안이면 건너뛴다.
 */
export function jarOfHouse(b: BuildingState, plot?: P2[]): JarSpot | undefined {
  const def = Registry.building(b.defId);
  const L = getLayout(def, b.variantId, b.seed ?? b.uid);
  const kitchen = L.rooms.find((r) => r.use === 'kitchen') ?? L.rooms[0];
  if (!kitchen) return undefined;
  const R = kitchen.rect;
  const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
  // 뒤(-z) → 왼쪽(-x) → 오른쪽(+x) → 앞(+z)
  const sides: [number, number, number, number][] = [
    [cx + (R.x1 - R.x0) * 0.2, R.z0, 0, -1], [R.x0, cz - (R.z1 - R.z0) * 0.15, -1, 0], [R.x1, cz - (R.z1 - R.z0) * 0.15, 1, 0], [cx, R.z1, 0, 1],
  ];
  const doors = L.entries.filter((e) => !e.interior).map((e) => e.out);
  for (const [x0, z0, nx, nz] of sides) {
    let d = 0;
    while (d < 4 && pointInPoly(x0 + nx * d, z0 + nz * d, L.foundation)) d += 0.1;
    if (d >= 4) continue;
    const px = x0 + nx * (d + 0.5), pz = z0 + nz * (d + 0.5);
    if (doors.some((p) => Math.hypot(p[0] - px, p[1] - pz) < 1.4)) continue;
    const ax = px + nx * 0.75, az = pz + nz * 0.75;
    const [wx, wz] = localToWorld(px, pz, b.x, b.z, b.rot);
    const [wax, waz] = localToWorld(ax, az, b.x, b.z, b.rot);
    // 부지 안 (담장 자리 0.6m 안쪽)에 물통과 다가설 자리가 다 들어가야 한다
    if (plot && (!pointInPoly(wx, wz, plot) || !pointInPoly(wax, waz, plot) || distEdge(wax, waz, plot) < 0.6)) continue;
    return { x: wx, z: wz, ax: wax, az: waz, house: b.uid };
  }
  return undefined;
}
