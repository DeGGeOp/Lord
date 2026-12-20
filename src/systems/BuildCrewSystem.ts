import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { ACTIONS, FIDGET, REACT, WORK_SPOTS, pickWeighted } from '../data/workMotion';
import { ECONOMY } from '../data/economy';
import { LABOR } from '../data/labor';
import type { ResourceId } from '../data/resources';
import type { StageId } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import { getLayout, localToWorld, polyToWorld, type P2 } from '../entities/BuildingLayout';
import { ringPath, ringProject, ringSamples, siteGeom } from '../entities/SiteGeom';
import type { UnitStateData } from '../entities/Unit';
import { startAct, stepAct } from './Carry';
import type { ConstructionSystem } from './ConstructionSystem';
import type { DebugCrewSystem } from './DebugCrewSystem';
import type { LaborSystem } from './Labor';
import { walk } from './Movement';
import { doorPoint, type Stockpile } from './Stockpile';

/** 작업 지점 (월드 좌표, 건물 몸체 바깥 둘레 땅) */
export interface BuildSpot {
  x: number;
  z: number;
  /** 바라보는 점 (건물 쪽) */
  fx: number;
  fz: number;
}

/** 걷는 다리: path = 길찾기 걷기, line = 곧장 (slow = 반 발짝 옆걸음) */
interface Leg { k: 'path' | 'line'; x: number; z: number; slow?: boolean }

interface Site {
  key: string;
  stage: StageId;
  spots: BuildSpot[];
  /** 지점 번호 → 예약한 사람 */
  taken: Map<number, number>;
  walk: P2[];
  pile: P2;
}

/** 비계가 서 있는 단계 (둘레 길이 기단과 비계 사이로 바뀐다) */
const SCAFFOLD_STAGES: StageId[] = ['pillars', 'frame', 'rafters', 'walls', 'roof'];

/**
 * 건설 현장 일꾼 (role 'build', home = 현장 uid). 배정은 LaborSystem.
 * - 지금 단계를 할 자격이 있으면 작업, 없으면 그 단계 동안 자재를 나른다 (단계가 바뀌면 다시 판단)
 * - 작업: 다음 부재 가까운 빈 지점을 예약 → 건물 둘레를 돌아 걸어감 (몸체를 가로지르지 않는다, 언제나 땅) →
 *   주섬주섬 몇 초 → 가끔 반 발짝 옆으로·다른 지점으로·자재 가지러
 * - 부재가 나타나면 가장 가까운 일꾼이 폴짝 / 끄덕
 * - 자재: 창고에서 (자동 공급이면 현장 앞 길가에서) 지고 와 현장 자재더미에 내려 반입
 * 노동량은 지점에서 일하는 사람 수 × 자격 효율 × workRate, 자재가 없으면 ConstructionSystem이 멈춘다.
 */
export class BuildCrewSystem implements System {
  readonly name = 'buildCrew';
  private sites = new Map<number, Site>();
  private legs = new Map<number, Leg[]>();
  /** 나르러 가는 중인 자재 (사람 → 자원·양) */
  private claims = new Map<number, { res: ResourceId; amt: number; from?: number }>();
  private rand = Math.random;
  /** 지금 단계의 다음 부재 위치 (월드 x, y, z) */
  upcoming: (b: BuildingState, n: number) => [number, number, number][] = () => [];

  constructor(
    private state: GameState,
    private construction: ConstructionSystem,
    private labor: LaborSystem,
    private stock: Stockpile,
    private crew: DebugCrewSystem,
  ) {}

  /** 불러오기·초기화: 현장 기억을 모두 버린다 */
  reset() { this.sites.clear(); this.legs.clear(); this.claims.clear(); }

  // ── 지점 ─────────────────────────────

  /** 현장 지점 (단계가 바뀌면 다시 만든다) */
  site(b: BuildingState): Site | null {
    const st = this.construction.stage(b);
    if (!st) return null;
    const key = `${b.stageIndex}|${b.x}|${b.z}|${b.rot}`;
    const old = this.sites.get(b.uid);
    if (old && old.key === key) return old;
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const g = siteGeom(L);
    const P = (p: P2) => localToWorld(p[0], p[1], b.x, b.z, b.rot);
    const walkL = SCAFFOLD_STAGES.includes(st.id) ? g.walkScaffold : g.walk;
    const M = WORK_SPOTS;
    // 둘레 길 위에 간격마다, 건물 쪽을 본다. 기둥과 겹치거나 서로 붙은 지점은 뺀다
    const pillarsW = L.pillars.map(P);
    const spots: BuildSpot[] = [];
    for (const smp of ringSamples(walkL, M.spotGap)) {
      const [x, z] = P(smp.p), [fx, fz] = P([smp.p[0] - smp.n[0], smp.p[1] - smp.n[1]]);
      if (pillarsW.some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.35)) continue;
      if (spots.some((k) => Math.hypot(k.x - x, k.z - z) < M.minApart)) continue;
      spots.push({ x, z, fx, fz });
    }
    const site: Site = { key, stage: st.id, spots, taken: new Map(), walk: polyToWorld(walkL, b.x, b.z, b.rot), pile: P(g.pile) };
    this.sites.set(b.uid, site);
    // 단계가 바뀌면 예약은 모두 풀고 다시 고른다
    for (const u of this.state.units) {
      if (u.role !== 'build' || u.home !== b.uid) continue;
      u.spot = undefined;
      if (u.state === 'work' || u.state === 'toSpot' || u.state === 'wait') this.toIdle(u);
    }
    return site;
  }

  /** 디버그: 현장 작업 지점 */
  spotsOf(uid: number): BuildSpot[] {
    const b = this.state.building(uid);
    return b && b.status !== 'complete' ? this.site(b)?.spots ?? [] : [];
  }

  // ── 매 틱 ────────────────────────────

  update(dt: number): void {
    const k = dt * this.crew.speed;
    const byHome = new Map<number, UnitStateData[]>();
    for (const u of this.state.units) {
      if (u.role !== 'build') continue;
      let l = byHome.get(u.home);
      if (!l) byHome.set(u.home, (l = []));
      l.push(u);
    }
    for (const b of this.state.buildings) {
      if (b.status === 'complete') { this.sites.delete(b.uid); continue; }
      const ws = byHome.get(b.uid) ?? [];
      b.workers = ws.map((u) => u.id);
      const site = this.site(b);
      if (!site) continue;
      const kind = this.labor.stageKind(b);
      let work = 0;
      // 모두 단계 일을 할 수 있어 운반할 사람이 없는데 자재가 모자라면, 몇 명은 자재를 나른다 (LABOR.build.selfHaul)
      const able = ws.filter((u) => kind && this.labor.can(u, kind));
      let carriers = 0;
      if (able.length === ws.length && ws.length > 1 && Object.values(this.construction.missing(b)).some((n) => (n ?? 0) > 0)) {
        carriers = Math.max(1, Math.round(ws.length * LABOR.build.selfHaul));
      }
      const selfHaul = new Set(able.slice(able.length - carriers).map((u) => u.id));
      for (const u of ws) {
        const task = kind && this.labor.can(u, kind) && !selfHaul.has(u.id) ? 'work' : 'haul';
        if (task !== u.task) {
          // 단계가 바뀌어 할 일이 달라짐: 지고 있던 자재는 마저 나르고, 아니면 새로
          u.task = task;
          if (!u.carry && !this.claims.has(u.id)) { this.freeSpot(u, site); this.toIdle(u); }
        }
        if (u.task === 'work' && !this.claims.has(u.id) && !u.carry) {
          this.stepWork(u, b, site, dt);
          if (u.state === 'work' && u.action && ACTIONS[u.action]?.work) work += this.labor.efficiency(u, kind!) * LABOR.build.workRate;
        } else this.stepHaul(u, b, site, dt);
      }
      this.construction.applyWork(b, work * k, dt);
    }
    // 없어진 현장
    for (const uid of this.sites.keys()) if (!this.state.building(uid)) this.sites.delete(uid);
    if (this.claims.size) for (const id of this.claims.keys()) if (!this.state.units.some((u) => u.id === id && u.role === 'build')) this.claims.delete(id);
    for (const id of this.legs.keys()) if (!this.state.units.some((u) => u.id === id)) this.legs.delete(id);
  }

  private toIdle(u: UnitStateData) {
    u.state = 'idle';
    u.action = undefined;
    u.timer = 0;
    this.legs.delete(u.id);
  }

  private freeSpot(u: UnitStateData, site: Site) {
    if (u.spot !== undefined && site.taken.get(u.spot) === u.id) site.taken.delete(u.spot);
    u.spot = undefined;
  }

  // ── 작업: 주섬주섬 ─────────────────────

  private stepWork(u: UnitStateData, b: BuildingState, site: Site, dt: number) {
    switch (u.state) {
      case 'toSpot':
        if (this.follow(u, dt)) {
          u.state = 'work';
          u.timer = 0;
        }
        return;
      case 'work':
        u.timer += dt;
        if (u.timer < (u.dur ?? 3)) return;
        this.after(u, b, site);
        return;
      default:
        this.choose(u, b, site);
    }
  }

  private start(u: UnitStateData, action: string) {
    const a = ACTIONS[action];
    u.action = action;
    u.dur = a.time[0] + this.rand() * (a.time[1] - a.time[0]);
    u.timer = 0;
  }

  /** 한 번 끝난 뒤: 다른 지점으로 / 반 발짝 옆으로 (방향 살짝) / 그 자리에서 한 번 더 */
  private after(u: UnitStateData, b: BuildingState, site: Site) {
    const r = this.rand();
    if (r < FIDGET.moveChance || u.spot === undefined) { this.freeSpot(u, site); this.toIdle(u); this.choose(u, b, site); return; }
    const s = site.spots[u.spot];
    this.start(u, 'fidget');
    // 방향: 지점의 정면에서 ±turn 안
    const turn = (this.rand() * 2 - 1) * FIDGET.turn;
    const dx = s.fx - s.x, dz = s.fz - s.z, c = Math.cos(turn), sn = Math.sin(turn);
    u.fx = u.x + dx * c - dz * sn; u.fz = u.z + dx * sn + dz * c;
    if (r < FIDGET.moveChance + FIDGET.stepChance) {
      // 반 발짝 옆 (둘레를 따라, 지점에서 너무 멀어지지 않게)
      const d = (FIDGET.step[0] + this.rand() * (FIDGET.step[1] - FIDGET.step[0])) * (this.rand() < 0.5 ? -1 : 1);
      const L = Math.hypot(dx, dz) || 1, tx = -dz / L, tz = dx / L;
      let nx = u.x + tx * d, nz = u.z + tz * d;
      if (Math.hypot(nx - s.x, nz - s.z) > FIDGET.step[1] * 1.5) { nx = u.x - tx * d; nz = u.z - tz * d; }
      this.legs.set(u.id, [{ k: 'line', x: nx, z: nz, slow: true }]);
      u.fx += nx - u.x; u.fz += nz - u.z;
      u.state = 'toSpot';
      return;
    }
    u.state = 'work';
  }

  /** 새 지점 고르기 */
  private choose(u: UnitStateData, b: BuildingState, site: Site) {
    // 가끔 일꾼도 직접 자재를 가지러 간다 (운반 일꾼이 없을 때는 더 자주)
    const haulers = this.state.units.some((x) => x.role === 'build' && x.home === b.uid && x.task === 'haul');
    const fetch = haulers ? LABOR.build.workerFetch : LABOR.build.workerFetch * 3;
    if (this.rand() < fetch && this.planHaul(u, b, site)) return;
    const idx = this.pickSpot(u, b, site);
    if (idx < 0) { this.waitNear(u, site); return; }
    site.taken.set(idx, u.id);
    u.spot = idx;
    const s = site.spots[idx];
    this.start(u, 'fidget');
    u.fx = s.fx; u.fz = s.fz;
    this.route(u, site, s);
    u.state = 'toSpot';
  }

  /** 다음 부재와 가까운 빈 지점 (사람마다 조금씩 흔들어 같은 지점에 몰리지 않게) */
  private pickSpot(u: UnitStateData, b: BuildingState, site: Site): number {
    const next = this.upcoming(b, 6);
    let best = -1, bs = Infinity;
    site.spots.forEach((s, i) => {
      const who = site.taken.get(i);
      if (who !== undefined && who !== u.id) return;
      let d = 0;
      if (next.length) {
        d = Infinity;
        for (const [x, , z] of next) d = Math.min(d, Math.hypot(x - s.x, z - s.z));
      }
      const score = d + this.rand() * 2.5 + Math.hypot(s.x - u.x, s.z - u.z) * 0.12;
      if (score < bs) { bs = score; best = i; }
    });
    return best;
  }

  /** 지점이 없으면 자재더미 옆에서 서서 기다린다 */
  private waitNear(u: UnitStateData, site: Site) {
    const a = (u.id * 2.3) % (Math.PI * 2);
    const [px, pz] = site.pile;
    u.spot = undefined;
    this.start(u, 'rest');
    this.legs.set(u.id, [{ k: 'path', x: px + Math.cos(a) * 2, z: pz + Math.sin(a) * 2 }]);
    u.fx = px; u.fz = pz;
    u.state = 'toSpot';
  }

  /** 부재가 나타남: 가장 가까운 일꾼이 제자리에서 폴짝 / 끄덕 */
  partShown(uid: number, x: number, z: number) {
    let best: UnitStateData | undefined, bd = REACT.radius;
    for (const u of this.state.units) {
      if (u.role !== 'build' || u.home !== uid || u.task !== 'work' || u.state !== 'work' || u.action !== 'fidget') continue;
      const d = Math.hypot(u.x - x, u.z - z);
      if (d < bd) { bd = d; best = u; }
    }
    if (!best) return;
    // 반응이 끝나면 남은 주섬주섬을 이어서 (after에서 다시 고른다)
    this.start(best, pickWeighted(REACT.kinds, this.rand())!);
  }

  // ── 동선: 둘레를 돌아 걷는다 ───────────

  private route(u: UnitStateData, site: Site, to: BuildSpot) {
    const legs: Leg[] = [];
    const ring = site.walk;
    const a = ringProject(ring, u.x, u.z), b = ringProject(ring, to.x, to.z);
    const pts = ringPath(ring, a.s, b.s);
    // 둘레에서 멀면 길찾기로 둘레까지
    if (a.d > 1.2) legs.push({ k: 'path', x: pts[0][0], z: pts[0][1] });
    for (const p of pts.slice(a.d > 1.2 ? 1 : 0)) legs.push({ k: 'line', x: p[0], z: p[1] });
    legs.push({ k: 'line', x: to.x, z: to.z });
    this.legs.set(u.id, legs);
  }

  /** 다리 따라가기. 다 왔으면 true */
  private follow(u: UnitStateData, dt: number): boolean {
    const legs = this.legs.get(u.id);
    if (!legs || !legs.length) return true;
    const L = legs[0];
    const v = ECONOMY.walkSpeed * WORK_SPOTS.walkMul * (L.slow ? 0.45 : 1);
    const arrived = L.k === 'path' ? walk(u, L.x, L.z, dt) : line(u, L.x, L.z, v * dt);
    if (arrived) legs.shift();
    return !legs.length;
  }

  // ── 나르기 ───────────────────────────

  /** 가장 모자란 자재 (이미 나르러 간 몫은 뺀다) */
  private needed(b: BuildingState): { res: ResourceId; amt: number } | null {
    const miss = this.construction.missing(b);
    let best: { res: ResourceId; amt: number } | null = null;
    for (const [res, m] of Object.entries(miss) as [ResourceId, number][]) {
      let left = m;
      for (const [id, c] of this.claims) {
        const u = this.state.units.find((x) => x.id === id);
        if (u && u.home === b.uid && c.res === res) left -= c.amt;
      }
      for (const u of this.state.units) if (u.role === 'build' && u.home === b.uid && u.carry?.res === res && !this.claims.has(u.id)) left -= u.carry.amt;
      if (left > 1e-3 && (!best || left > best.amt)) best = { res, amt: left };
    }
    return best;
  }

  /** 자재 가지러 갈 계획 (없으면 false) */
  private planHaul(u: UnitStateData, b: BuildingState, site: Site): boolean {
    const need = this.needed(b);
    if (!need) return false;
    const amt = Math.min(need.amt, LABOR.build.carryAmt);
    let from: number | undefined;
    if (!this.crew.autoSupply) {
      // 그 자재가 있는 가장 가까운 창고
      let bd = Infinity;
      for (const s of this.stock.stores()) {
        if ((s.store?.[need.res] ?? 0) < 0.5) continue;
        const d = Math.hypot(s.x - u.x, s.z - u.z);
        if (d < bd) { bd = d; from = s.uid; }
      }
      if (from === undefined) return false;
    }
    this.freeSpot(u, site);
    this.claims.set(u.id, { res: need.res, amt, from });
    u.action = undefined;
    const [tx, tz] = this.sourcePoint(b, from);
    this.legs.set(u.id, [{ k: 'path', x: tx, z: tz }]);
    u.state = 'toPile';
    return true;
  }

  /** 자재를 받는 곳: 창고 문 앞 / 자동 공급이면 현장 앞 길가 */
  private sourcePoint(b: BuildingState, from?: number): [number, number] {
    const s = from !== undefined ? this.state.building(from) : undefined;
    if (s) return doorPoint(s, 2.3);
    return doorPoint(b, LABOR.build.supplyDist);
  }

  private stepHaul(u: UnitStateData, b: BuildingState, site: Site, dt: number) {
    switch (u.state) {
      case 'toPile': {
        if (!this.follow(u, dt)) return;
        const c = this.claims.get(u.id);
        if (!c) { this.toIdle(u); return; }
        const got = c.from === undefined ? c.amt : this.withdrawFrom(c.from, c.res, c.amt);
        if (got <= 1e-3) { this.claims.delete(u.id); this.toIdle(u); return; }
        u.carry = { res: c.res, amt: got };
        startAct(u, 'load', c.res, got);
        return;
      }
      case 'load':
        if (stepAct(u, dt)) {
          this.claims.delete(u.id);
          const [px, pz] = site.pile;
          const a = (u.id * 1.7) % (Math.PI * 2);
          this.legs.set(u.id, [{ k: 'path', x: px + Math.cos(a) * 0.9, z: pz + Math.sin(a) * 0.9 }]);
          u.fx = px; u.fz = pz;
          u.state = 'toSite';
        }
        return;
      case 'toSite':
        if (!this.follow(u, dt)) return;
        if (u.carry) startAct(u, 'unload', u.carry.res, u.carry.amt);
        else this.toIdle(u);
        return;
      case 'unload':
        if (!stepAct(u, dt)) return;
        if (u.carry) this.construction.deliver(b, u.carry.res, u.carry.amt);
        // 단계가 바뀌어 받지 않는 자재는 현장에 두고 간다
        u.carry = undefined;
        this.toIdle(u);
        return;
      case 'toSpot':
      case 'work':
        // 나르는 사람이 쉬는 중 (나를 것이 없을 때)
        if (u.state === 'work') { u.timer += dt; if (u.timer < (u.dur ?? 2)) return; this.toIdle(u); return; }
        if (this.follow(u, dt)) { u.state = 'work'; u.timer = 0; }
        return;
      default: {
        if (u.task === 'work') { this.toIdle(u); return; }
        if (this.planHaul(u, b, site)) return;
        // 나를 자재가 없으면 자재더미 옆에서 쉰다
        this.waitNear(u, site);
      }
    }
  }

  private withdrawFrom(uid: number, res: ResourceId, amt: number): number {
    const s = this.state.building(uid);
    if (!s) return 0;
    const have = s.store?.[res] ?? 0;
    const t = Math.min(have, amt);
    if (t > 0) s.store = { ...s.store, [res]: have - t };
    return t;
  }
}

function line(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}
