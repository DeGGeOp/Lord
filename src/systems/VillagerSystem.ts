import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { POPULATION } from '../data/population';
import { REST, type RestKind } from '../data/restSpots';
import { ENTRY } from '../data/rooms';
import { DAY, isNight } from '../data/daynight';
import { COLLIDE } from '../data/colliders';
import type { UnitStateData } from '../entities/Unit';
import { reachable, stranded, walk } from './Movement';
import { isChild, personDefaults } from './People';
import { hash01, pickWeighted } from '../data/fidget';
import { Registry } from '../core/Registry';
import { resolveVariant } from '../data/buildings/types';
import type { ColliderSystem, WEntry, WRest } from './ColliderSystem';

/** 걷는 다리: path 길찾기 / line 곧장 (충돌 판정) / align 자리 맞추기 (충돌 판정 없음) / wait 멈춤 */
interface Leg { k: 'path' | 'line' | 'align' | 'wait'; x: number; z: number; t?: number; speed?: number }

interface Plan {
  legs: Leg[];
  /** 다 오면 */
  done: 'sit' | 'idle' | 'inside' | 'outside';
  rest?: WRest & { mode: NonNullable<UnitStateData['rest']> };
  /** 들어가는 건물 */
  enter?: number;
}

/**
 * 주민 (인구 시스템 전 임시):
 * - 모든 사람은 나이를 먹는다 (POPULATION.yearsPerDay). 아이가 성인 나이가 되면 '쉬는 주민'이 된다.
 * - 가구(HouseholdSystem)가 사람을 들이고 내보낸다. 여기서는 나이·하루·돌아다니기·쉬기.
 * - 하루 (data/daynight): 밤에는 가구원이 집 문으로 들어가 방에 앉아 쉬고(자리가 모자라면 마루·마당), 아침에 문으로 나온다.
 * - 쉬기 (data/restSpots): 마루 끝 걸터앉기 / 방 안 앉기(벽 기대기·책상다리) / 마당 서성이기 / 벽에 기대 서기.
 *   자리를 예약하고 그 앞까지 걸어가 마지막 한 걸음으로 몸을 맞춘다. 가족 가까운 자리를 더 고른다.
 * - 드나들기: 문 바깥 출입점(댓돌이 있으면 댓돌에서 신발 벗기) → 문 → 실내 점 (나올 때는 거꾸로).
 * - 아이는 집 둘레를 뛰어다니며 논다.
 */
export class VillagerSystem implements System {
  readonly name = 'villager';
  /** 디버그: 나이 먹는 배속 */
  ageSpeed = 1;
  /** 디버그: 하루 흐름 배속 */
  daySpeed = 1;
  /** 땅 높이 */
  heightAt: (x: number, z: number) => number = () => 0;
  /** 건물 충돌체 (드나드는 곳·쉬는 자리) */
  colliders: ColliderSystem | null = null;
  /** 이 사람이 기댈 담장 자리 (부지 담장 안쪽) — main이 채운다 */
  fenceRests: (u: UnitStateData) => WRest[] = () => [];

  private plans = new Map<number, Plan>();
  /** 예약된 쉬는 자리 key → 사람 */
  private taken = new Map<string, number>();
  private mine = new Map<number, string>();
  private wasNight = false;

  constructor(private state: GameState) {}

  get night() { return isNight(this.state.clock); }

  update(dt: number): void {
    const st = this.state;
    st.time += (dt * this.daySpeed) / DAY.length;
    const P = POPULATION;
    const years = ((dt * this.daySpeed) / DAY.length) * P.yearsPerDay * this.ageSpeed;
    for (const u of st.units) {
      personDefaults(u);
      u.age! += years;
      if (u.role === 'child' && !isChild(u)) u.role = 'villager';
    }
    const night = this.night;
    if (night !== this.wasNight) {
      this.wasNight = night;
      // 밤이 되면 / 아침이 되면 하던 쉬기를 그만두고 새로 고른다
      for (const u of st.units) if (this.resident(u) && u.state !== 'wander') u.timer = Math.min(u.timer, night ? simRandom() * 3 : 0);
    }
    for (const u of st.units) if (this.resident(u)) this.tickOne(u, dt);
    // 일에 불려 갔거나 없어진 사람의 자리·계획은 비운다
    if (this.plans.size || this.mine.size) {
      const alive = new Map(st.units.map((u) => [u.id, u]));
      for (const id of [...this.mine.keys()]) {
        const u = alive.get(id);
        if (!u || !this.resident(u)) this.release(id, u);
      }
      for (const id of [...this.plans.keys()]) {
        const u = alive.get(id);
        if (!u || !this.resident(u)) { this.plans.delete(id); if (u) { u.align = undefined; u.inside = undefined; } }
      }
    }
  }

  private resident(u: UnitStateData) { return (u.role === 'child' || u.role === 'villager') && u.duty == null && u.ownFarm == null && !u.fallen; }

  // ── 경보: 집 / 피신처로 (systems/AlarmSystem) ──
  /** 경보가 울리는 중인가 (main이 잇는다) */
  alarm: () => boolean = () => false;
  /** 피신처 (관아 등 — data/combat alarm.shelters) 와 한 채에 들어가는 사람 */
  shelters: () => number[] = () => [];
  hallCapacity = 40;

  /** 경보가 울림: 쉬거나 걷던 사람을 멈추고 곧 피신하게 한다 (이미 건물 안이면 그대로) */
  alarmRaised() {
    for (const u of this.state.units) {
      if (!this.resident(u) || u.inside !== undefined) continue;
      const plan = this.plans.get(u.id);
      if (plan?.enter !== undefined) { u.run = true; continue; }
      if (plan) this.plans.delete(u.id);
      if (u.state === 'sit') this.release(u.id, u);
      u.align = undefined; u.state = 'idle'; u.action = undefined; u.tx = undefined; u.tz = undefined;
      u.timer = simRandom() * 0.6;
    }
  }

  /** 피신: 집(살림집, 자리 있으면) → 가까운 피신처. 이미 건물 안이면 머문다. 갈 곳이 없으면 피신처 쪽으로 뛴다 */
  private goShelter(u: UnitStateData): boolean {
    if (u.inside !== undefined) {
      if (this.goRest(u, 'floor', u.inside, true)) return true;
      u.timer = 4;
      return true;
    }
    const home = this.home(u);
    let b = home && this.insideCount(home.uid) < Math.max(1, this.capacity(home.uid)) ? home : undefined;
    if (!b) {
      let bd = Infinity;
      for (const id of this.shelters()) {
        const h = this.state.building(id);
        if (!h || h.status !== 'complete' || this.insideCount(id) >= this.hallCapacity) continue;
        const d = Math.hypot(h.x - u.x, h.z - u.z);
        if (d < bd) { bd = d; b = h; }
      }
    }
    if (!b) { u.timer = 3; return false; }
    const e = this.doorOf(b.uid, u.x, u.z);
    if (!e) { u.timer = 3; return false; }
    this.start(u, { legs: this.enterLegs(e), done: 'inside', enter: b.uid });
    u.run = true;
    return true;
  }

  private release(id: number, u?: UnitStateData) {
    const k = this.mine.get(id);
    if (k !== undefined) { this.taken.delete(k); this.mine.delete(id); }
    if (u) { u.rest = undefined; u.seatH = undefined; u.align = undefined; if (u.state === 'sit') u.state = 'idle'; }
  }

  private tickOne(u: UnitStateData, dt: number) {
    const I = POPULATION.idle;
    // 쉬는 중 (앉기·기대기)
    if (u.state === 'sit') {
      u.timer -= dt;
      if (u.timer <= 0) this.standUp(u);
      return;
    }
    const plan = this.plans.get(u.id);
    if (u.state === 'wander' && plan) {
      if (this.follow(u, plan, dt) || stranded(u)) this.finish(u, plan);
      return;
    }
    if (u.state === 'wander' && u.tx !== undefined && u.tz !== undefined) {
      const speed = u.run ? POPULATION.runSpeed / 2.4 : u.role === 'villager' && u.action === 'stroll' ? I.strollSpeed : 1;
      if (walk(u, u.tx, u.tz, dt * speed) || stranded(u)) {
        u.state = 'idle';
        u.action = undefined;
        u.timer = u.role === 'child' ? 1 + simRandom() * 2.5 : I.loiterPause[0] + simRandom() * (I.loiterPause[1] - I.loiterPause[0]);
      }
      return;
    }
    u.state = 'idle';
    u.timer -= dt;
    if (u.timer > 0) return;
    // 경보: 집 / 피신처로 뛰어 들어간다
    if (this.alarm()) { this.goShelter(u); return; }
    // 밤: 집으로
    if (this.night && this.goHome(u)) return;
    // 집 안에 있으면 (낮·아침): 문으로 나온다
    if (u.inside !== undefined && this.goOut(u)) return;
    if (u.role === 'child') { this.roam(u); return; }
    // 성인: 쉬는 자리 / 서성이기 / 이웃 근처 걷기
    const kinds = Object.entries(REST.weights) as [RestKind | 'stroll', number][];
    kinds.push(['stroll', I.weights.stroll]);
    const pick = pickWeighted(kinds, simRandom());
    if (pick === 'stroll' && this.goStroll(u)) return;
    if (pick && pick !== 'stroll' && pick !== 'yard' && this.goRest(u, pick)) return;
    this.loiter(u);
  }

  // ── 다리 따라가기 ─────────────────────

  private follow(u: UnitStateData, plan: Plan, dt: number): boolean {
    const leg = plan.legs[0];
    if (!leg) return true;
    let arrived = false;
    // 뛰기 (경보 피신): 신발 벗기 기다림 없이, 걸음은 runSpeed 배
    const run = u.run ? POPULATION.runSpeed / 2.4 : 1;
    if (u.run && leg.k === 'wait') { plan.legs.shift(); return plan.legs.length === 0; }
    const v = 1.1 * (leg.speed ?? 1) * dt * run;
    if (leg.k === 'wait') { leg.t = (leg.t ?? 0) - dt; arrived = leg.t <= 0; }
    else if (leg.k === 'path') arrived = walk(u, leg.x, leg.z, dt * (leg.speed ?? 1) * run);
    else {
      u.align = leg.k === 'align' ? true : undefined;
      arrived = stepTo(u, leg.x, leg.z, leg.k === 'align' ? v * REST.alignSpeed : v);
      // 곧장 걷다 막혀 못 가면 (충돌체에 밀림) 길찾기로
      if (!arrived && leg.k === 'line') {
        leg.t = (leg.t ?? 0) + dt;
        if (leg.t > 4) { leg.k = 'path'; leg.t = 0; }
      }
    }
    if (arrived) plan.legs.shift();
    return plan.legs.length === 0;
  }

  private finish(u: UnitStateData, plan: Plan) {
    this.plans.delete(u.id);
    u.align = undefined;
    if (plan.enter !== undefined) u.inside = plan.enter;
    if (plan.done === 'outside') u.inside = undefined;
    if (plan.done === 'sit' && plan.rest) { this.sitDown(u, plan.rest); return; }
    u.state = 'idle';
    u.timer = plan.done === 'inside' ? 0.5 : 0.8 + simRandom();
  }

  private start(u: UnitStateData, plan: Plan) {
    this.plans.set(u.id, plan);
    u.state = 'wander';
    u.tx = u.tz = undefined;
    u.run = false;
    u.action = undefined;
  }

  // ── 문으로 드나들기 ─────────────────────

  private home(u: UnitStateData) {
    const b = u.home >= 0 ? this.state.building(u.home) : undefined;
    if (!b || b.status !== 'complete' || Registry.building(b.defId).role?.type !== 'housing') return undefined;
    return b;
  }

  /** 이 집 바깥 문 (가까운 것) */
  private doorOf(uid: number, x: number, z: number): WEntry | undefined {
    const es = this.colliders?.entriesOf(uid).filter((e) => !e.interior) ?? [];
    let best: WEntry | undefined, bd = Infinity;
    for (const e of es) { const d = Math.hypot(e.out[0] - x, e.out[1] - z); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  /** 들어가는 다리: 길찾기로 (댓돌 → 신발 벗기 →) 문 바깥 출입점 → 문 → 실내 점 */
  private enterLegs(e: WEntry): Leg[] {
    const legs: Leg[] = [];
    if (e.step) {
      legs.push({ k: 'path', x: e.step[0], z: e.step[1] });
      if (ENTRY.shoes) legs.push({ k: 'wait', x: 0, z: 0, t: ENTRY.shoesTime[0] + simRandom() * (ENTRY.shoesTime[1] - ENTRY.shoesTime[0]) });
      legs.push({ k: 'line', x: e.out[0], z: e.out[1] });
    } else legs.push({ k: 'path', x: e.out[0], z: e.out[1] });
    legs.push({ k: 'line', x: e.p[0], z: e.p[1], speed: 0.8 }, { k: 'line', x: e.inn[0], z: e.inn[1], speed: 0.8 });
    return legs;
  }

  /** 나오는 다리: 실내 점 → 문 → 바깥 출입점 (→ 댓돌) */
  private exitLegs(e: WEntry): Leg[] {
    const legs: Leg[] = [{ k: 'path', x: e.inn[0], z: e.inn[1] }, { k: 'line', x: e.p[0], z: e.p[1], speed: 0.8 }, { k: 'line', x: e.out[0], z: e.out[1], speed: 0.8 }];
    if (e.step) legs.push({ k: 'line', x: e.step[0], z: e.step[1] }, { k: 'line', x: e.step[0] + e.n[0] * 0.9, z: e.step[1] + e.n[1] * 0.9 });
    else legs.push({ k: 'line', x: e.out[0] + e.n[0] * 0.8, z: e.out[1] + e.n[1] * 0.8 });
    return legs;
  }

  private capacity(uid: number) {
    const b = this.state.building(uid);
    if (!b) return 0;
    const def = Registry.building(b.defId);
    const v = resolveVariant(def, b.variantId);
    return v.capacity ?? (def.role?.type === 'housing' ? def.role.capacity : 0);
  }

  private insideCount(uid: number) {
    let n = 0;
    for (const u of this.state.units) if (u.inside === uid || this.plans.get(u.id)?.enter === uid) n++;
    return n;
  }

  /** 밤: 집에 들어가 방에 앉는다 (자리가 없으면 마루 끝·마당) */
  private goHome(u: UnitStateData): boolean {
    const b = this.home(u);
    if (!b) return false;
    if (u.inside === b.uid) {
      // 이미 집 안: 방 자리에 앉아 아침까지
      if (this.goRest(u, 'floor', b.uid, true)) return true;
      u.timer = 6;
      return true;
    }
    if (this.insideCount(b.uid) >= this.capacity(b.uid)) {
      // 가득 참: 마루 끝이나 마당
      if (this.goRest(u, 'edge', b.uid, true)) return true;
      this.loiter(u);
      return true;
    }
    const e = this.doorOf(b.uid, u.x, u.z);
    if (!e) return false;
    this.start(u, { legs: this.enterLegs(e), done: 'inside', enter: b.uid });
    return true;
  }

  /** 아침·쉬다 나올 때: 문으로 나온다 */
  private goOut(u: UnitStateData): boolean {
    const uid = u.inside!;
    if (!this.colliders?.hasBuilding(uid)) { u.inside = undefined; return false; }
    // 사람마다 조금씩 늦게 나선다
    if (isNight(this.state.clock - DAY.morningSpread * hash01(u.seed ?? u.id, 7))) { u.timer = 2; return true; }
    const e = this.doorOf(uid, u.x, u.z);
    if (!e) { u.inside = undefined; return false; }
    this.start(u, { legs: this.exitLegs(e), done: 'outside' });
    return true;
  }

  // ── 쉬는 자리 ─────────────────────────

  private restCandidates(u: UnitStateData, kind: RestKind, uid?: number): WRest[] {
    const col = this.colliders;
    if (!col) return [];
    const home = this.home(u);
    const out: WRest[] = [];
    const ids = uid !== undefined ? [uid] : home ? [home.uid] : [];
    // 같은 부지의 평상 같은 쉼 자리 (부속 건물)
    if (uid === undefined && home?.plot != null) for (const b of this.state.buildings) if (b.plot === home.plot && b.uid !== home.uid && b.status === 'complete') ids.push(b.uid);
    for (const id of ids) for (const r of col.restsOf(id)) if (r.kind === kind) out.push(r);
    if (kind === 'lean') out.push(...this.fenceRests(u));
    if (kind === 'edge' && !out.length) {
      // 집이 없으면 가까운 완공 건물 마루
      for (const b of this.state.buildings) {
        if (b.status !== 'complete' || Math.hypot(b.x - u.x, b.z - u.z) > 25) continue;
        for (const r of col.restsOf(b.uid)) if (r.kind === 'edge') out.push(r);
      }
    }
    return out.filter((r) => !this.taken.has(r.key));
  }

  /** 쉬는 자리 하나 골라 예약하고 간다 */
  private goRest(u: UnitStateData, kind: RestKind, uid?: number, long = false): boolean {
    const cands = this.restCandidates(u, kind, uid);
    if (!cands.length) return false;
    // 가족 가까운 자리, 내 가까운 자리
    const fam = this.state.units.filter((o) => o !== u && o.household !== undefined && o.household === u.household);
    const scored = cands.map((r) => {
      let s = Math.hypot(r.x - u.x, r.z - u.z) * 0.05 + simRandom() * 1.5;
      if (fam.length) s += Math.min(...fam.map((o) => Math.hypot(o.x - r.x, o.z - r.z))) * REST.familyNear;
      // 다른 사람 바로 옆 자리는 피한다
      for (const k of this.taken.keys()) {
        const o = cands.find((c) => c.key === k);
        if (o && Math.hypot(o.x - r.x, o.z - r.z) < REST.gap) s += 5;
      }
      return { r, s };
    }).sort((a, b) => a.s - b.s);
    const r = scored[0].r;
    let mode: NonNullable<UnitStateData['rest']>;
    if (kind === 'edge') {
      const h = r.y - this.heightAt(r.x, r.z);
      if (h < REST.edgeHeight[0] || h > REST.edgeHeight[1]) return false;
      mode = 'edge';
    } else if (kind === 'floor') mode = r.bx === 0 && r.bz === 0 ? 'cross' : simRandom() < REST.crossChance ? 'cross' : 'wall';
    else mode = 'lean';
    this.taken.set(r.key, u.id);
    this.mine.set(u.id, r.key);
    const legs: Leg[] = [];
    const inside = u.inside;
    const target = kind === 'floor' ? r.uid : undefined;
    // 방 자리: 집 밖이면 문으로 들어간다 / 다른 집 안이면 나온 뒤
    if (target !== undefined && inside !== target) {
      if (inside !== undefined) { const e0 = this.doorOf(inside, u.x, u.z); if (e0) legs.push(...this.exitLegs(e0)); }
      const e = this.doorOf(target, u.x, u.z);
      if (!e) { this.release(u.id); return false; }
      legs.push(...this.enterLegs(e));
    } else if (target === undefined && inside !== undefined) {
      const e0 = this.doorOf(inside, u.x, u.z);
      if (e0) legs.push(...this.exitLegs(e0));
    }
    legs.push({ k: 'path', x: r.ax, z: r.az });
    legs.push({ k: 'align', x: r.x, z: r.z });
    const plan: Plan = { legs, done: 'sit', rest: { ...r, mode }, enter: target };
    if (target === undefined && inside !== undefined) plan.done = 'sit';
    this.start(u, plan);
    if (target === undefined && inside !== undefined) u.inside = undefined;
    (plan.rest as WRest & { long?: boolean }).long = long;
    return true;
  }

  private sitDown(u: UnitStateData, r: WRest & { mode: NonNullable<UnitStateData['rest']>; long?: boolean }) {
    u.state = 'sit';
    u.rest = r.mode;
    // 바라보는 쪽: 등(벽·마루 안쪽) 반대 — 책상다리 가운데 자리는 방 문 쪽
    const bx = r.bx || 0, bz = r.bz || 0;
    u.fx = r.x - bx * 2 + (bx === 0 && bz === 0 ? 0 : 0);
    u.fz = r.z - bz * 2 + (bx === 0 && bz === 0 ? 1 : 0);
    u.seatH = r.mode === 'edge' ? r.y - this.heightAt(r.x, r.z) : undefined;
    const [a, b] = REST.stay[r.kind];
    u.timer = r.long ? 1e6 : a + simRandom() * (b - a);
  }

  private standUp(u: UnitStateData) {
    const key = this.mine.get(u.id);
    const rest = u.rest;
    this.release(u.id, u);
    u.state = 'idle';
    u.timer = 0.6 + simRandom();
    // 마루 끝·벽 앞에서 일어나면 반 걸음 앞으로 (자리 맞추기 반대로)
    if (key && (rest === 'edge' || rest === 'lean' || rest === 'wall')) {
      const fx = (u.fx ?? u.x) - u.x, fz = (u.fz ?? u.z) - u.z, L = Math.hypot(fx, fz) || 1;
      this.start(u, { legs: [{ k: 'align', x: u.x + (fx / L) * 0.45, z: u.z + (fz / L) * 0.45 }], done: 'idle' });
    }
  }

  // ── 그 밖 ─────────────────────────────

  /** 아이: 집 둘레를 뛰어다니며 논다 */
  private roam(u: UnitStateData) {
    const r = POPULATION.wanderRadius;
    const a = simRandom() * Math.PI * 2, d = Math.sqrt(simRandom()) * r;
    this.target(u, (u.cx ?? u.x) + Math.cos(a) * d, (u.cz ?? u.z) + Math.sin(a) * d);
    u.run = simRandom() < 0.6;
    u.state = 'wander';
  }

  /** 성인: 집 앞·마당에서 서성이기 (충돌체 없는 곳) */
  private loiter(u: UnitStateData) {
    if (u.inside !== undefined) { if (this.goOut(u)) return; }
    const R = REST.yardR;
    // 물에 막혀 못 간 곳은 피한다
    for (let k = 0; k < 4; k++) {
      const a = simRandom() * Math.PI * 2, d = Math.sqrt(simRandom()) * Math.min(R, POPULATION.idle.loiterRadius);
      this.target(u, (u.cx ?? u.x) + Math.cos(a) * d, (u.cz ?? u.z) + Math.sin(a) * d);
      if (reachable(u, u.tx!, u.tz!)) break;
    }
    u.run = false;
    u.action = undefined;
    u.state = 'wander';
  }

  private target(u: UnitStateData, x: number, z: number) {
    const col = this.colliders;
    const [fx, fz] = col ? col.freePoint(x, z, COLLIDE.bodyR + 0.15, u) : [x, z];
    u.tx = fx; u.tz = fz;
  }

  /** 성인: 이웃 집 앞 근처를 천천히 걷기 */
  private goStroll(u: UnitStateData): boolean {
    if (u.inside !== undefined) return false;
    const I = POPULATION.idle;
    const cx = u.cx ?? u.x, cz = u.cz ?? u.z;
    const near = this.state.units.filter((o) => o.household !== undefined && o.household !== u.household && o.cx !== undefined
      && Math.hypot((o.cx ?? 0) - cx, (o.cz ?? 0) - cz) < I.strollRadius && reachable(u, o.cx!, o.cz!));
    if (!near.length) return false;
    const o = near[Math.floor(simRandom() * near.length)];
    const a = simRandom() * Math.PI * 2, d = simRandom() * I.strollNear;
    this.target(u, o.cx! + Math.cos(a) * d, o.cz! + Math.sin(a) * d);
    u.run = false;
    u.action = 'stroll';
    u.state = 'wander';
    return true;
  }

  /** 디버그: 예약된 쉬는 자리 수 */
  get reserved() { return this.taken.size; }
  /** 불러온 뒤 */
  reset() { this.plans.clear(); this.taken.clear(); this.mine.clear(); this.wasNight = this.night; }
}

function stepTo(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}
