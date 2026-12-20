import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { BUILD_ACTIONS, BUILD_MOTION, FINISH_ACTIONS, REST_ACTIONS, STAGE_ACTIONS, pickWeighted } from '../data/buildActions';
import { ECONOMY } from '../data/economy';
import { LABOR } from '../data/labor';
import type { ResourceId } from '../data/resources';
import { STAGE_INFO, type StageId } from '../data/stages';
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

/** 작업 자리 (월드 좌표) */
export interface BuildSpot {
  x: number;
  z: number;
  /** 비계 위면 발판의 월드 높이 */
  y?: number;
  /** 바라보는 점 */
  fx: number;
  fz: number;
  /** 어느 둘레 위의 자리인가 (동선), bench = 자재더미 옆 손질 자리 */
  ring: 'walk' | 'plank' | 'bench';
}

/** 걷는 다리: path = 길찾기 걷기, line = 곧장, climb = 사다리 (y0 → y1) */
interface Leg { k: 'path' | 'line' | 'climb'; x: number; z: number; y0?: number; y1?: number }

interface Site {
  key: string;
  stage: StageId;
  spots: BuildSpot[];
  /** 자리 번호 → 예약한 사람 */
  taken: Map<number, number>;
  walk: P2[];
  plank: P2[] | null;
  plankY: number;
  ladderFoot: P2;
  ladderTop: P2;
  pile: P2;
}

/** 비계가 서 있는 단계 */
const SCAFFOLD_STAGES: StageId[] = ['pillars', 'frame', 'rafters', 'walls', 'roof'];

/**
 * 건설 현장 일꾼 (role 'build', home = 현장 uid). 배정은 LaborSystem.
 * - 지금 단계를 할 자격이 있으면 단계 작업, 없으면 그 단계 동안 자재를 나른다 (단계가 바뀌면 다시 판단)
 * - 작업: 다음 부재 가까운 빈 자리(BuildSpots 규칙)를 예약 → 건물 둘레를 돌아 걸어감 (몸체를 뚫지 않는다,
 *   비계 자리는 사다리로 오른다) → 동작 몇 초 → 가끔 쉬기·자리 옮기기·자재 가지러 가기
 * - 부재가 나타나면 옆 일꾼이 마무리 동작 (기둥은 밀어 세우기)
 * - 자재: 창고에서 (자동 공급이면 현장 앞 길가에서) 지고 와 현장 자재더미에 내려 반입
 * 노동량은 작업 자리에서 일하는 사람 수 × 자격 효율 × workRate, 자재가 없으면 ConstructionSystem이 멈춘다.
 */
export class BuildCrewSystem implements System {
  readonly name = 'buildCrew';
  private sites = new Map<number, Site>();
  private legs = new Map<number, Leg[]>();
  /** 나르러 가는 중인 자재 (사람 → 자원·양) */
  private claims = new Map<number, { res: ResourceId; amt: number; from?: number }>();
  private rand = Math.random;
  /** 처마 높이 (렌더 모델) — 없으면 레이아웃 대략값 */
  eaveOf: (b: BuildingState) => number | undefined = () => undefined;
  /** 지금 단계의 다음 부재 위치 (월드 x, y, z) */
  upcoming: (b: BuildingState, n: number) => [number, number, number][] = () => [];
  /** 땅 높이 */
  heightAt: (x: number, z: number) => number = () => 0;
  /** 카메라에서 먼가 (멀면 동작을 단순화하고 판단을 덜 자주) */
  isFar: (x: number, z: number) => boolean = () => false;

  constructor(
    private state: GameState,
    private construction: ConstructionSystem,
    private labor: LaborSystem,
    private stock: Stockpile,
    private crew: DebugCrewSystem,
  ) {}

  // ── 자리 ─────────────────────────────

  /** 현장 자리 (단계가 바뀌면 다시 만든다) */
  site(b: BuildingState): Site | null {
    const st = this.construction.stage(b);
    if (!st) return null;
    // 렌더 모델이 생기면 (처마 높이가 정해지면) 다시 만든다 — 그림의 비계 발판과 같은 높이
    const eave = this.eaveOf(b);
    const key = `${b.stageIndex}|${b.x}|${b.z}|${b.rot}|${eave ?? '-'}`;
    const old = this.sites.get(b.uid);
    if (old && old.key === key) return old;
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const g = siteGeom(L, eave);
    const W = (p: readonly P2[]) => polyToWorld(p, b.x, b.z, b.rot);
    const P = (p: P2) => localToWorld(p[0], p[1], b.x, b.z, b.rot);
    const scaff = SCAFFOLD_STAGES.includes(st.id);
    const walkL = scaff ? g.walkScaffold : g.walk;
    const M = BUILD_MOTION;
    const spots: BuildSpot[] = [];
    const inward = (p: P2, n: P2): [number, number] => [p[0] - n[0], p[1] - n[1]];
    const pushL = (p: P2, face: P2, ring: BuildSpot['ring'], y?: number) => {
      const [x, z] = P(p), [fx, fz] = P(face);
      spots.push({ x, z, y, fx, fz, ring });
    };
    const rule = STAGE_INFO[st.id].spot;
    // 바깥 기둥 (외곽선 위) — 기둥 옆·주춧돌 옆 자리
    const edgePillars = L.pillars.filter((p) => ringProject(L.outline, p[0], p[1]).d < 0.15);
    const groundRing = (gap: number) => { for (const s of ringSamples(walkL, gap)) pushL(s.p, inward(s.p, s.n), 'walk'); };
    const besidePillars = () => {
      for (const p of edgePillars) {
        const r = ringProject(walkL, p[0], p[1]);
        const q = ringPath(walkL, r.s, r.s)[0];
        pushL(q, p, 'walk');
      }
    };
    if (rule === 'perimeter' || rule === 'wallOut') groundRing(M.spotGap);
    else if (rule === 'footing') { groundRing(M.spotGap * 1.3); if (st.id === 'plinth') besidePillars(); }
    else if (rule === 'pillar') { besidePillars(); groundRing(M.spotGap * 2.2); }
    else {
      // 비계 위 (뼈대·서까래·지붕): 발판 둘레 + 땅 자리 조금
      for (const s of ringSamples(g.plank, M.spotGap)) pushL(s.p, inward(s.p, s.n), 'plank', b.baseY + g.plankY);
      groundRing(M.spotGap * 2.5);
    }
    // 자리끼리 너무 붙은 것, 기둥과 겹치는 것은 뺀다
    const pillarsW = L.pillars.map(P);
    const kept: BuildSpot[] = [];
    for (const s of spots) {
      if (pillarsW.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < 0.35)) continue;
      if (kept.some((k) => k.ring === s.ring && Math.hypot(k.x - s.x, k.z - s.z) < M.minApart)) continue;
      kept.push(s);
    }
    // 손질 자리: 자재더미 둘레
    const [px, pz] = P(g.pile);
    for (let i = 0; i < M.benchSpots; i++) {
      const a = b.rot + (i / M.benchSpots) * Math.PI * 2 + 0.4;
      kept.push({ x: px + Math.cos(a) * 1.3, z: pz + Math.sin(a) * 1.3, fx: px, fz: pz, ring: 'bench' });
    }
    const site: Site = {
      key, stage: st.id, spots: kept, taken: new Map(),
      walk: W(walkL), plank: scaff ? W(g.plank) : null, plankY: b.baseY + g.plankY,
      ladderFoot: P(g.ladder.foot), ladderTop: P(g.ladder.top), pile: [px, pz],
    };
    this.sites.set(b.uid, site);
    // 단계가 바뀌면 예약은 모두 풀고 다시 고른다
    for (const u of this.state.units) {
      if (u.role !== 'build' || u.home !== b.uid) continue;
      u.spot = undefined;
      if (u.state === 'work' || u.state === 'toSpot' || u.state === 'wait') this.toIdle(u);
    }
    return site;
  }

  /** 디버그: 현장 작업 자리 */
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
          const a = u.action ? BUILD_ACTIONS[u.action] : undefined;
          if (u.state === 'work' && a?.work) work += this.labor.efficiency(u, kind!) * LABOR.build.workRate;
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

  // ── 작업 ─────────────────────────────

  private stepWork(u: UnitStateData, b: BuildingState, site: Site, dt: number) {
    switch (u.state) {
      case 'toSpot':
      case 'climb':
        if (this.follow(u, dt)) {
          const s = u.spot !== undefined ? site.spots[u.spot] : undefined;
          if (s) { u.fx = s.fx; u.fz = s.fz; }
          u.state = 'work';
          u.timer = 0;
        }
        return;
      case 'work': {
        u.timer += dt;
        if (u.timer < (u.dur ?? 3)) return;
        this.after(u, b, site);
        return;
      }
      default:
        this.choose(u, b, site);
    }
  }

  /** 동작 하나가 끝난 뒤: 쉬기 / 자리 옮기기 / 자재 가지러 / 같은 자리에서 다른 동작 */
  private after(u: UnitStateData, b: BuildingState, site: Site) {
    const M = BUILD_MOTION;
    const a = u.action ? BUILD_ACTIONS[u.action] : undefined;
    const r = this.rand();
    if (a?.work && r < M.restChance) { this.start(u, pickWeighted(REST_ACTIONS, this.rand())!, false); return; }
    if (r < M.restChance + M.moveChance || u.spot === undefined) { this.freeSpot(u, site); this.toIdle(u); this.choose(u, b, site); return; }
    const s = site.spots[u.spot];
    const next = this.pickAction(site, s.ring, this.isFar(u.x, u.z));
    if (next) this.start(u, next, false);
    else { this.freeSpot(u, site); this.toIdle(u); }
  }

  /** 이 자리에서 할 수 있는 지금 단계 동작 하나 */
  private pickAction(site: Site, ring: BuildSpot['ring'] | null, far: boolean): string | undefined {
    const M = BUILD_MOTION;
    if (far) return ring === 'bench' ? undefined : M.farAction;
    return pickWeighted(STAGE_ACTIONS[site.stage], this.rand(), (id) => {
      const a = BUILD_ACTIONS[id];
      if (ring === null) return a.at !== 'bench' ? (a.scaffold !== 'only' || !!site.plank) : true;
      if (ring === 'bench') return a.at === 'bench';
      if (a.at === 'bench') return false;
      if (ring === 'plank') return !!a.scaffold;
      return a.scaffold !== 'only';
    });
  }

  private start(u: UnitStateData, action: string, travel: boolean) {
    const a = BUILD_ACTIONS[action];
    u.action = action;
    const slow = this.isFar(u.x, u.z) ? BUILD_MOTION.farSlow : 1;
    u.dur = (a.time[0] + this.rand() * (a.time[1] - a.time[0])) * slow;
    u.timer = 0;
    if (!travel) u.state = 'work';
  }

  /** 새 동작과 자리 고르기 */
  private choose(u: UnitStateData, b: BuildingState, site: Site) {
    // 가끔 일꾼도 직접 자재를 가지러 간다 (운반 일꾼이 없을 때는 더 자주)
    const haulers = this.state.units.some((x) => x.role === 'build' && x.home === b.uid && x.task === 'haul');
    const fetch = haulers ? LABOR.build.workerFetch : LABOR.build.workerFetch * 3;
    if (this.rand() < fetch && this.planHaul(u, b, site)) return;
    const far = this.isFar(u.x, u.z);
    // 동작부터 정하고 그 동작에 맞는 자리 (손질 동작 = 자재더미 옆)
    let action = this.pickAction(site, null, far);
    if (!action) return;
    let want: BuildSpot['ring'][] = BUILD_ACTIONS[action].at === 'bench' ? ['bench'] : BUILD_ACTIONS[action].scaffold === 'only' ? ['plank'] : BUILD_ACTIONS[action].scaffold ? ['plank', 'walk'] : ['walk'];
    let idx = this.pickSpot(u, b, site, want);
    if (idx < 0 && want[0] === 'bench') {
      // 손질 자리가 다 찼으면 둘레 자리 동작으로
      action = this.pickAction(site, 'walk', far);
      want = ['walk'];
      idx = action ? this.pickSpot(u, b, site, want) : -1;
    }
    if (idx < 0 || !action) { this.waitNear(u, site); return; }
    site.taken.set(idx, u.id);
    u.spot = idx;
    this.start(u, action, true);
    this.route(u, site, site.spots[idx]);
    u.state = 'toSpot';
  }

  /** 다음 부재와 가까운 빈 자리 (사람마다 조금씩 흔들어 같은 자리에 몰리지 않게) */
  private pickSpot(u: UnitStateData, b: BuildingState, site: Site, rings: BuildSpot['ring'][]): number {
    const next = this.upcoming(b, 6);
    let best = -1, bs = Infinity;
    site.spots.forEach((s, i) => {
      if (!rings.includes(s.ring)) return;
      const who = site.taken.get(i);
      if (who !== undefined && who !== u.id) return;
      let d = 0;
      if (next.length && s.ring !== 'bench') {
        d = Infinity;
        for (const [x, , z] of next) d = Math.min(d, Math.hypot(x - s.x, z - s.z));
      }
      const score = d + this.rand() * 2.5 + Math.hypot(s.x - u.x, s.z - u.z) * 0.12 + (s.ring === 'plank' && rings.length > 1 ? -0.8 : 0);
      if (score < bs) { bs = score; best = i; }
    });
    return best;
  }

  /** 자리가 없으면 자재더미 옆에서 기다린다 (가끔 둘러보기) */
  private waitNear(u: UnitStateData, site: Site) {
    const a = (u.id * 2.3) % (Math.PI * 2);
    const [px, pz] = site.pile;
    u.spot = undefined;
    this.start(u, pickWeighted(REST_ACTIONS, this.rand())!, true);
    this.route(u, site, { x: px + Math.cos(a) * 2, z: pz + Math.sin(a) * 2, fx: px, fz: pz, ring: 'bench' });
    u.state = 'toSpot';
  }

  /** 부재가 나타남: 가까운 작업 일꾼 한 명이 마무리 (기둥 단계는 밀어 세우기 — 기둥이 일어서는 시간에 맞춘다) */
  partShown(uid: number, x: number, z: number, stage: StageId, dur: number) {
    const R = BUILD_MOTION.finishRadius;
    let best: UnitStateData | undefined, bd = R;
    for (const u of this.state.units) {
      if (u.role !== 'build' || u.home !== uid || u.task !== 'work' || u.state !== 'work') continue;
      const a = u.action ? BUILD_ACTIONS[u.action] : undefined;
      if (!a?.work || u.action === 'finish_tap' || u.action === 'finish_push' || u.action === 'push_pillar') continue;
      const d = Math.hypot(u.x - x, u.z - z);
      if (d < bd) { bd = d; best = u; }
    }
    if (!best || this.isFar(best.x, best.z)) return;
    const id = stage === 'pillars' && best.lift === undefined ? 'push_pillar' : pickWeighted(FINISH_ACTIONS, this.rand())!;
    this.start(best, id, false);
    if (id === 'push_pillar') best.dur = Math.max(1.2, dur + 0.4);
    best.fx = x; best.fz = z;
  }

  // ── 동선: 둘레를 돌아 걷고, 비계 자리는 사다리로 ─────

  private route(u: UnitStateData, site: Site, to: BuildSpot) {
    const legs: Leg[] = [];
    const onPlank = u.lift !== undefined;
    const ground = (fx: number, fz: number, tx: number, tz: number) => {
      const ring = site.walk;
      const a = ringProject(ring, fx, fz), b = ringProject(ring, tx, tz);
      // 둘레에서 멀면 길찾기로 둘레까지
      const pts = ringPath(ring, a.s, b.s);
      if (a.d > 1.2) legs.push({ k: 'path', x: pts[0][0], z: pts[0][1] });
      for (const p of pts.slice(a.d > 1.2 ? 1 : 0)) legs.push({ k: 'line', x: p[0], z: p[1] });
      legs.push({ k: 'line', x: tx, z: tz });
    };
    const plank = (fx: number, fz: number, tx: number, tz: number) => {
      const ring = site.plank!;
      const a = ringProject(ring, fx, fz), b = ringProject(ring, tx, tz);
      for (const p of ringPath(ring, a.s, b.s)) legs.push({ k: 'line', x: p[0], z: p[1] });
      legs.push({ k: 'line', x: tx, z: tz });
    };
    const [lfx, lfz] = site.ladderFoot, [ltx, ltz] = site.ladderTop;
    const gy = this.heightAt(lfx, lfz);
    if (to.ring === 'plank' && site.plank) {
      if (onPlank) plank(u.x, u.z, to.x, to.z);
      else {
        ground(u.x, u.z, lfx, lfz);
        legs.push({ k: 'climb', x: ltx, z: ltz, y0: gy, y1: site.plankY });
        plank(ltx, ltz, to.x, to.z);
      }
    } else {
      if (onPlank) {
        if (site.plank) plank(u.x, u.z, ltx, ltz);
        else legs.push({ k: 'line', x: ltx, z: ltz });
        legs.push({ k: 'climb', x: lfx, z: lfz, y0: u.lift, y1: gy });
        if (to.ring === 'bench') { legs.push({ k: 'path', x: to.x, z: to.z }); }
        else ground(lfx, lfz, to.x, to.z);
      } else if (to.ring === 'bench') legs.push({ k: 'path', x: to.x, z: to.z });
      else ground(u.x, u.z, to.x, to.z);
    }
    this.legs.set(u.id, legs);
  }

  /** 다리 따라가기. 다 왔으면 true */
  private follow(u: UnitStateData, dt: number): boolean {
    const legs = this.legs.get(u.id);
    if (!legs || !legs.length) return true;
    const L = legs[0];
    if (L.k === 'climb') {
      u.state = 'climb';
      const y0 = L.y0 ?? 0, y1 = L.y1 ?? 0;
      u.lift ??= y0;
      const dy = BUILD_MOTION.climbSpeed * dt * Math.sign(y1 - y0);
      const total = Math.abs(y1 - y0) || 1;
      u.lift = y1 > y0 ? Math.min(y1, u.lift + dy) : Math.max(y1, u.lift + dy);
      const f = Math.min(1, Math.abs(u.lift - y0) / total);
      // 사다리 기울기를 따라 앞으로
      u.x += (L.x - u.x) * Math.min(1, f > 0.98 ? 1 : dt * 1.5);
      u.z += (L.z - u.z) * Math.min(1, f > 0.98 ? 1 : dt * 1.5);
      u.fx = L.x; u.fz = L.z;
      if (Math.abs(u.lift - y1) < 1e-3) {
        u.x = L.x; u.z = L.z;
        // 땅에 내려오면 발 높이를 지운다
        if (y1 <= y0) u.lift = undefined;
        else u.lift = y1;
        legs.shift();
        u.state = 'toSpot';
      }
      return false;
    }
    const arrived = L.k === 'path' ? walk(u, L.x, L.z, dt) : line(u, L.x, L.z, ECONOMY.walkSpeed * 0.8 * dt);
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
    // 비계 위에 있으면 먼저 내려온다
    const [tx, tz] = this.sourcePoint(b, from);
    const legs: Leg[] = [];
    if (u.lift !== undefined) {
      const [lfx, lfz] = site.ladderFoot, [ltx, ltz] = site.ladderTop;
      if (site.plank) {
        const ring = site.plank, a = ringProject(ring, u.x, u.z), c = ringProject(ring, ltx, ltz);
        for (const p of ringPath(ring, a.s, c.s)) legs.push({ k: 'line', x: p[0], z: p[1] });
      }
      legs.push({ k: 'line', x: ltx, z: ltz });
      legs.push({ k: 'climb', x: lfx, z: lfz, y0: u.lift, y1: this.heightAt(lfx, lfz) });
    }
    legs.push({ k: 'path', x: tx, z: tz });
    this.legs.set(u.id, legs);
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
      case 'climb':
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
