import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { FIXED_PIECES, HAND_PIECES, HIT, MALLET_PIECES, MOVE, TOOL_RULE, TRAITS, WORK_HEIGHT, WORK_SPOTS, hash01, pickWeighted, span, type PieceDef, type PieceId, type Posture, type WorkLevel } from '../data/fidget';
import { ECONOMY } from '../data/economy';
import { LABOR } from '../data/labor';
import type { ResourceId } from '../data/resources';
import { STAGE_INFO, type StageId } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import { getLayout, localToWorld, polyToWorld, type Layout, type P2 } from '../entities/BuildingLayout';
import { ringPath, ringProject, ringSamples, siteGeom, standLocalY } from '../entities/SiteGeom';
import type { UnitStateData } from '../entities/Unit';
import { startAct, stepAct } from './Carry';
import type { ConstructionSystem } from './ConstructionSystem';
import type { DebugCrewSystem } from './DebugCrewSystem';
import type { LaborSystem } from './Labor';
import { freeTarget, walk } from './Movement';
import { doorPoint, storePoint, type Stockpile } from './Stockpile';

/** 작업 지점 (월드 좌표, 건물 몸체 바깥 둘레 땅) */
export interface BuildSpot {
  x: number;
  z: number;
  /** 바라보는 점 (건물 쪽) */
  fx: number;
  fz: number;
}

/** 부재 상자 (건물 로컬 축 정렬) */
export interface Box { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; aux?: boolean }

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
/** 일로 치는 동작 조각 */
const PIECE_IDS = new Set<string>(['settle', 'fiddle', 'tap', 'pause', 'tilt', 'look', 'step', 'turn', 'draw', 'holster']);

/**
 * 건설 현장 일꾼 (role 'build', home = 현장 uid). 배정은 LaborSystem.
 * - 지금 단계를 할 자격이 있으면 작업, 없으면 그 단계 동안 자재를 나른다 (단계가 바뀌면 다시 판단)
 * - 작업: 다음 부재 가까운 빈 지점을 예약 → 건물 둘레를 돌아 걸어감 (몸체를 가로지르지 않는다, 언제나 땅) →
 *   잠깐 멈춤(자세 잡기) → 작은 동작 조각들 (data/fidget: 꼼지락·뚝딱·멈춤·갸웃·두리번·반 발짝·몸 돌리기) →
 *   머물 시간이 지나면 다른 지점으로 (가끔 자재 가지러)
 * - 자세는 작업 높이(가장 가까운 다음 부재 높이)로: 낮음 쪼그림·무릎 / 중간 서기 / 높음 올려다보기
 * - 망치 단계(data/stages tool)는 허리춤의 손망치를 꺼내 들고(draw) 떠나기 전에 다시 꽂는다(holster)
 * - 자재: 창고에서 (자동 공급이면 현장 앞 길가에서) 지고 와 현장 자재더미에 내려 반입
 * 노동량은 지점에서 일하는 사람 수 × 자격 효율 × workRate, 자재가 없으면 ConstructionSystem이 멈춘다.
 */
export class BuildCrewSystem implements System {
  readonly name = 'buildCrew';
  private sites = new Map<number, Site>();
  private legs = new Map<number, Leg[]>();
  /** 나르러 가는 중인 자재 (사람 → 자원·양) */
  private claims = new Map<number, { res: ResourceId; amt: number; from?: number }>();
  private rand = simRandom;
  /** 망치질할 지점인데 칠 부재를 아직 못 찾은 사람 (조각마다 다시 찾는다 — 단계 초반엔 부재가 막 나타나는 중) */
  private wantHit = new Set<number>();
  /** 지금 단계의 다음 부재 위치 (월드 x, y, z) */
  upcoming: (b: BuildingState, n: number) => [number, number, number][] = () => [];
  /** 땅 높이 */
  heightAt: (x: number, z: number) => number = () => 0;
  /** 지금 보이는 부재 상자 (건물 로컬, y는 기단 바닥 기준) — 망치로 칠 면 */
  partBoxes: (b: BuildingState) => Box[] = () => [];

  /** 건설 속도 배율 (수정자 build.speed — main이 잇는다) */
  speed: (b: BuildingState) => number = () => 1;

  constructor(
    private state: GameState,
    private construction: ConstructionSystem,
    private labor: LaborSystem,
    private stock: Stockpile,
    private crew: DebugCrewSystem,
  ) {}

  /** 불러오기·초기화: 현장 기억을 모두 버린다 */
  reset() { this.sites.clear(); this.legs.clear(); this.claims.clear(); this.wantHit.clear(); }

  // ── 지점 ─────────────────────────────

  /** 현장 지점 (단계가 바뀌면 다시 만든다) */
  site(b: BuildingState): Site | null {
    const st = this.construction.stage(b);
    if (!st) return null;
    const key = `${b.repair ? 'r' : b.stageIndex}|${b.x}|${b.z}|${b.rot}`;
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
      // 망치를 든 채면 꽂고 나서 (holster가 끝나면 새 지점을 고른다)
      if (u.state === 'work' && u.hold && u.action !== 'holster') this.start(u, 'holster');
      else if (u.state === 'work' && u.action === 'holster') continue;
      else if (u.state === 'work' || u.state === 'toSpot' || u.state === 'wait') this.toIdle(u);
    }
    return site;
  }

  /** 디버그: 현장 작업 지점 */
  spotsOf(uid: number): BuildSpot[] {
    const b = this.state.building(uid);
    return b && (b.status !== 'complete' || b.repair) ? this.site(b)?.spots ?? [] : [];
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
      if (b.status === 'complete' && !b.repair) { this.sites.delete(b.uid); continue; }
      const ws = byHome.get(b.uid) ?? [];
      b.workers = ws.map((u) => u.id);
      const site = this.site(b);
      if (!site) continue;
      this.useSurplus(b);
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
          if (!u.carry && !this.claims.has(u.id)) {
            this.freeSpot(u, site);
            if (u.state === 'work' && u.hold) this.start(u, 'holster');
            else if (u.action !== 'holster') this.toIdle(u);
          }
        }
        u.hold ??= false;
        if ((u.task === 'work' || u.action === 'holster') && !this.claims.has(u.id) && !u.carry) {
          this.stepWork(u, b, site, dt);
          if (u.task === 'work' && u.state === 'work' && PIECE_IDS.has(u.action ?? '')) work += this.labor.efficiency(u, kind!) * LABOR.build.workRate;
        } else this.stepHaul(u, b, site, dt);
      }
      this.construction.applyWork(b, work * k * this.speed(b), dt);
    }
    // 없어진 현장
    for (const uid of this.sites.keys()) if (!this.state.building(uid)) this.sites.delete(uid);
    if (this.claims.size) for (const id of this.claims.keys()) if (!this.state.units.some((u) => u.id === id && u.role === 'build')) this.claims.delete(id);
    for (const id of this.legs.keys()) if (!this.state.units.some((u) => u.id === id)) this.legs.delete(id);
    for (const id of this.wantHit) if (!this.state.units.some((u) => u.id === id && u.role === 'build')) this.wantHit.delete(id);
  }

  private toIdle(u: UnitStateData) {
    u.state = 'idle';
    u.action = undefined;
    u.timer = 0;
    this.legs.delete(u.id);
  }

  private freeSpot(u: UnitStateData, site: Site) {
    u.hit = undefined;
    if (u.spot !== undefined && site.taken.get(u.spot) === u.id) site.taken.delete(u.spot);
    u.spot = undefined;
  }

  // ── 작업: 동작 조각 ───────────────────

  private stepWork(u: UnitStateData, b: BuildingState, site: Site, dt: number) {
    switch (u.state) {
      case 'toSpot':
        if (this.follow(u, dt)) {
          // 닿으면 잠깐 멈춰 자세를 잡는다 (앉기·일어서기는 렌더의 크로스페이드)
          u.state = 'work';
          u.stayT = 0;
          u.stayMax = span(MOVE.stay, this.rand());
          this.startRange(u, 'settle', FIXED_PIECES.settle);
        }
        return;
      case 'work':
        u.timer += dt;
        u.stayT = (u.stayT ?? 0) + dt;
        // 반 발짝 옆으로: 조각 동안 천천히 옮긴다
        if (u.action === 'step') this.follow(u, dt);
        if (u.timer < (u.dur ?? 2)) return;
        this.next(u, b, site);
        return;
      default:
        this.choose(u, b, site);
    }
  }

  private start(u: UnitStateData, id: PieceId) {
    const t = id === 'draw' ? FIXED_PIECES.draw : id === 'holster' ? FIXED_PIECES.holster : undefined;
    u.action = id;
    u.dur = t ?? 1;
    u.timer = 0;
  }

  private startRange(u: UnitStateData, id: PieceId, r: [number, number]) {
    u.action = id;
    u.dur = span(r, this.rand());
    u.timer = 0;
  }

  /** 조각 하나가 끝난 뒤 다음 조각 */
  private next(u: UnitStateData, b: BuildingState, site: Site) {
    const was = u.action;
    if (was === 'draw') u.hold = true;
    if (was === 'holster') {
      // 꽂았으면 떠난다
      u.hold = false;
      this.freeSpot(u, site);
      this.toIdle(u);
      if (u.task === 'work') this.choose(u, b, site);
      return;
    }
    // 칠 부재를 못 찾았던 망치 지점이면 다시 찾아 본다 (찾으면 그 자리로 걸어가 자세를 다시 잡는다)
    if (!u.hit && this.wantHit.has(u.id) && u.spot !== undefined && !u.hold) {
      const s0 = site.spots[u.spot];
      if (s0 && this.tryHit(u, b, site, s0, u.posture === 'reach')) {
        this.wantHit.delete(u.id);
        u.action = undefined;
        u.state = 'toSpot';
        return;
      }
    }
    // 망치질: 칠 곳(hit)이 잡힌 지점에서만 (서서 하는 큰 공사 — data/fidget TOOL_RULE)
    const mallet = !!u.hit;
    // 머물 시간이 지나면 다른 지점으로 (망치를 들었으면 먼저 꽂는다)
    if ((u.stayT ?? 0) >= (u.stayMax ?? 10) || u.spot === undefined) {
      if (u.hold) { this.start(u, 'holster'); return; }
      this.freeSpot(u, site);
      this.toIdle(u);
      this.choose(u, b, site);
      return;
    }
    if (mallet && !u.hold) { this.start(u, 'draw'); return; }
    if (!mallet && u.hold) { this.start(u, 'holster'); return; }
    const set = mallet ? MALLET_PIECES : HAND_PIECES;
    const pos = u.posture ?? 'stand';
    const seed = u.seed ?? u.id;
    const list: [PieceId, number][] = [];
    for (const [id, d] of Object.entries(set) as [PieceId, PieceDef][]) {
      let w = d.weight[pos] ?? 0;
      if (d.trait === 'look') w *= span(TRAITS.look, hash01(seed, 21));
      if (d.trait === 'rest') w *= span(TRAITS.rest, hash01(seed, 22));
      // 쉬는 조각은 연달아 고르지 않는다
      if (id === was && id !== 'fiddle' && id !== 'tap') w *= 0.2;
      list.push([id, w]);
    }
    const id = pickWeighted(list, this.rand()) ?? (mallet ? 'tap' : 'fiddle');
    this.startRange(u, id, set[id]!.time);
    const s = site.spots[u.spot];
    if (id === 'step') {
      // 반 발짝 옆 (둘레를 따라, 지점에서 너무 멀어지지 않게) + 방향 살짝
      const dx = s.fx - s.x, dz = s.fz - s.z, L = Math.hypot(dx, dz) || 1, tx = -dz / L, tz = dx / L;
      const d = span(WORK_SPOTS.step, this.rand()) * (this.rand() < 0.5 ? -1 : 1);
      let nx = u.x + tx * d, nz = u.z + tz * d;
      if (Math.hypot(nx - s.x, nz - s.z) > WORK_SPOTS.step[1] * 1.5) { nx = u.x - tx * d; nz = u.z - tz * d; }
      this.legs.set(u.id, [{ k: 'line', x: nx, z: nz, slow: true }]);
      this.face(u, s, nx - u.x, nz - u.z);
    } else if (id === 'turn') {
      this.face(u, s, 0, 0);
    }
  }

  /** 지점의 정면에서 ±turn 안으로 방향 바꾸기 (옮긴 만큼 바라볼 점도) */
  private face(u: UnitStateData, s: BuildSpot, ox: number, oz: number) {
    const turn = (this.rand() * 2 - 1) * WORK_SPOTS.turn;
    const dx = s.fx - s.x, dz = s.fz - s.z, c = Math.cos(turn), sn = Math.sin(turn);
    u.fx = u.x + ox + dx * c - dz * sn;
    u.fz = u.z + oz + dx * sn + dz * c;
  }

  /** 작업 높이 (가장 가까운 다음 부재 높이로, 단계 height에서 한 칸 아래 ~ 그 높이 안에서) */
  private levelAt(b: BuildingState, site: Site, s: BuildSpot): WorkLevel {
    const next = this.upcoming(b, 6);
    let h: WorkLevel = STAGE_INFO[site.stage].height;
    let bd = 4.5, by: number | undefined;
    for (const [x, y, z] of next) { const d = Math.hypot(x - s.x, z - s.z); if (d < bd) { bd = d; by = y; } }
    if (by !== undefined) {
      const dh = by - this.heightAt(s.x, s.z);
      const L = ['low', 'mid', 'high'] as const;
      const want = dh < WORK_HEIGHT.lowMax ? 0 : dh > WORK_HEIGHT.highMin ? 2 : 1;
      const top = L.indexOf(h);
      h = L[Math.max(top - 1, Math.min(top, want))];
    }
    return h;
  }

  /** 작업 높이 → 자세 (낮음: 사람·지점마다 쪼그리기 / 한쪽 무릎) */
  private postureOf(u: UnitStateData, h: WorkLevel, idx: number): Posture {
    if (h === 'mid') return 'stand';
    if (h === 'high') return 'reach';
    return hash01((u.seed ?? u.id) + idx * 7.3, 23) < WORK_HEIGHT.kneelChance * span([0.6, 1.4], hash01(u.seed ?? u.id, 24)) ? 'kneel' : 'squat';
  }

  /** 칠 곳을 잡아 그 자리로 가는 다리를 붙인다 (성공하면 true) */
  private tryHit(u: UnitStateData, b: BuildingState, site: Site, s: BuildSpot, high: boolean): boolean {
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const h = this.planHit(u, b, L, site.stage, s, high, 1); // 성인 외형 크기 1
    if (!h) return false;
    u.hit = h.plan;
    u.fx = h.plan.x; u.fz = h.plan.z;
    const legs = this.legs.get(u.id) ?? [];
    legs.push({ k: 'line', x: h.px, z: h.pz });
    this.legs.set(u.id, legs);
    return true;
  }

  /**
   * 망치로 칠 곳 잡기: 둘레 지점 s 가까이 지금 보이는 부재의 면에서 가장 가까운 점 →
   * 그 면 바깥으로 팔 거리만큼 떨어진 자리(기단 위일 수 있다)에 서서 정면으로 친다.
   * 타격 높이는 선 바닥에서 가슴~어깨(높음이면 머리 위)이고 부재가 그 높이를 덮어야 한다. 못 찾으면 null.
   */
  private planHit(u: UnitStateData, b: BuildingState, L: Layout, stage: StageId, s: BuildSpot, high: boolean, scale: number) {
    const c = Math.cos(b.rot), sn = Math.sin(b.rot);
    // 월드 → 로컬 (localToWorld의 거꾸로)
    const dx = s.x - b.x, dz = s.z - b.z;
    const sx = dx * c - dz * sn, sz = dx * sn + dz * c;
    const boxes = this.partBoxes(b);
    const D = (high ? HIT.standDistHigh : HIT.standDist) * scale;
    const range = (high ? HIT.high : HIT.mid).map((v) => v * scale);
    const others = this.state.units.filter((o) => o.id !== u.id && o.home === b.uid && o.hit);
    let best: { score: number; plan: NonNullable<UnitStateData['hit']>; px: number; pz: number } | null = null;
    for (const bx of boxes) {
      const w = bx.x1 - bx.x0, d = bx.z1 - bx.z0;
      if (w > 2.6 && d > 2.6) continue; // 바닥·지붕판 같은 넓은 판
      const mx = (bx.x0 + bx.x1) / 2, mz = (bx.z0 + bx.z1) / 2;
      if (Math.hypot(mx - sx, mz - sz) > HIT.searchDist + Math.max(w, d) / 2) continue;
      // 면 고르기: 지점이 어느 쪽에 있는가 (축 정렬 면)
      const ox = sx < bx.x0 ? sx - bx.x0 : sx > bx.x1 ? sx - bx.x1 : 0;
      const oz = sz < bx.z0 ? sz - bx.z0 : sz > bx.z1 ? sz - bx.z1 : 0;
      if (!ox && !oz) continue;
      const alongX = Math.abs(oz) >= Math.abs(ox); // 면이 x 방향으로 뻗음 (법선 ±z)
      const nx = alongX ? 0 : Math.sign(ox), nz = alongX ? Math.sign(oz) : 0;
      const fx = alongX ? 0 : nx > 0 ? bx.x1 : bx.x0, fz = alongX ? (nz > 0 ? bx.z1 : bx.z0) : 0;
      const lo = alongX ? bx.x0 : bx.z0, hi = alongX ? bx.x1 : bx.z1;
      const inset = Math.min(0.06, (hi - lo) / 2);
      const lat = Math.max(lo + inset, Math.min(hi - inset, alongX ? sx : sz));
      const hx = alongX ? lat : fx, hz = alongX ? fz : lat;
      // 선 자리와 그 바닥 높이
      const px = hx + nx * D, pz = hz + nz * D;
      const [wx, wz] = localToWorld(px, pz, b.x, b.z, b.rot);
      const floor = standLocalY(L, stage, px, pz, this.heightAt(wx, wz) - b.baseY);
      const y0 = Math.max(floor + range[0], bx.y0 + 0.1), y1 = Math.min(floor + range[1], bx.y1 - 0.08);
      if (y1 < y0) continue;
      // 선 자리가 다른 부재(몸 높이) 안이면 안 된다
      const R = HIT.bodyR * scale;
      let blocked = false;
      for (const o of boxes) {
        if (o.y1 < floor + 0.3 || o.y0 > floor + 1.6) continue;
        if (px > o.x0 - R && px < o.x1 + R && pz > o.z0 - R && pz < o.z1 + R) { blocked = true; break; }
      }
      if (blocked) continue;
      // 다른 일꾼의 자리와 너무 가까우면 안 된다
      if (others.some((o) => Math.hypot(o.x - wx, o.z - wz) < WORK_SPOTS.minApart || Math.hypot(o.hit!.x - wx, o.hit!.z - wz) < WORK_SPOTS.minApart)) continue;
      const hy = y0 + (y1 - y0) * this.rand();
      // 왼손 손바닥: 사람 왼쪽 = (-nz, nx) (면을 바라볼 때), 면 폭 안으로
      const lx = -nz, lz = nx;
      const plat = Math.max(lo + inset, Math.min(hi - inset, lat + (alongX ? lx : lz) * HIT.palmSide * scale));
      const ppx = alongX ? plat : fx, ppz = alongX ? fz : plat;
      const ppy = Math.max(bx.y0 + 0.05, hy - HIT.palmDrop * scale);
      const score = Math.hypot(px - sx, pz - sz) + this.rand() * 0.6 + (bx.aux ? HIT.auxPenalty : 0);
      if (best && score >= best.score) continue;
      const W = (x: number, z: number) => localToWorld(x, z, b.x, b.z, b.rot);
      const [Hx, Hz] = W(hx + nx * HIT.headGap * scale, hz + nz * HIT.headGap * scale);
      const [Px, Pz] = W(ppx + nx * HIT.palmGap * scale, ppz + nz * HIT.palmGap * scale);
      // 법선은 방향만 돌린다
      const [Nx, Nz] = [nx * c + nz * sn, -nx * sn + nz * c];
      best = {
        score, px: wx, pz: wz,
        plan: { x: Hx, y: hy + b.baseY, z: Hz, nx: Nx, nz: Nz, px: Px, py: ppy + b.baseY, pz: Pz, high, aux: !!bx.aux },
      };
    }
    return best;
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
    const level = this.levelAt(b, site, s);
    u.posture = this.postureOf(u, level, idx);
    u.action = undefined;
    u.hit = undefined;
    u.fx = s.fx; u.fz = s.fz;
    this.route(u, site, s);
    // 서서 하는 큰 공사면 부재 면을 칠 자리로 (없으면 서서 맨손)
    const kind = this.labor.stageKind(b);
    this.wantHit.delete(u.id);
    if (kind && TOOL_RULE[kind]?.[level] === 'mallet') {
      if (!this.tryHit(u, b, site, s, level === 'high')) this.wantHit.add(u.id);
    }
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
    u.posture = 'stand';
    u.action = 'rest';
    u.dur = 2 + this.rand() * 2;
    u.timer = 0;
    this.legs.set(u.id, [{ k: 'path', x: px + Math.cos(a) * 2, z: pz + Math.sin(a) * 2 }]);
    u.fx = px; u.fz = pz;
    u.state = 'toSpot';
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
    let arrived: boolean;
    if (L.k === 'path') arrived = walk(u, L.x, L.z, dt);
    else {
      // 충돌체(기둥·벽·자재 더미) 안 목표는 옆 빈 자리로
      const [fx, fz] = freeTarget(u, L.x, L.z);
      arrived = line(u, fx, fz, v * dt);
    }
    if (arrived) legs.shift();
    return !legs.length;
  }

  // ── 나르기 ───────────────────────────

  /** 가장 모자란 자재 (이미 나르러 간 몫 = 이 현장에 넣기로 예약된 양은 뺀다 — 창고 운반 일꾼 몫 포함) */
  private needed(b: BuildingState): { res: ResourceId; amt: number } | null {
    const miss = this.construction.missing(b);
    let best: { res: ResourceId; amt: number } | null = null;
    for (const [res, m] of Object.entries(miss) as [ResourceId, number][]) {
      const left = m - this.stock.resv.incoming(b.uid, res) - (b.surplus?.[res] ?? 0);
      if (left > 1e-3 && (!best || left > best.amt)) best = { res, amt: left };
    }
    return best;
  }

  /** 자재 가지러 갈 계획 (없으면 false) — 창고 자원과 현장 자리를 함께 예약한다 */
  private planHaul(u: UnitStateData, b: BuildingState, site: Site): boolean {
    const need = this.needed(b);
    if (!need) return false;
    let amt = Math.min(need.amt, LABOR.build.carryAmt);
    let from: number | undefined;
    if (!this.crew.autoSupply) {
      // 그 자재가 (예약 빼고) 남은 가장 가까운 창고
      const s = this.stock.nearestWith(u.x, u.z, need.res);
      if (!s) return false;
      from = s.uid;
      amt = Math.min(amt, this.stock.available(s, need.res));
      this.stock.resv.take(u, s.uid, need.res, amt);
    }
    this.stock.resv.put(u, b.uid, need.res, amt);
    this.freeSpot(u, site);
    this.claims.set(u.id, { res: need.res, amt, from });
    u.action = undefined;
    const [tx, tz] = this.sourcePoint(b, from, need.res);
    this.legs.set(u.id, [{ k: 'path', x: tx, z: tz }]);
    u.state = 'toPile';
    return true;
  }

  /** 현장 남은 자재(surplus)를 지금 단계에 먼저 쓴다 */
  private useSurplus(b: BuildingState) {
    if (!b.surplus) return;
    for (const [res, v] of Object.entries(b.surplus) as [ResourceId, number][]) {
      if (!(v > 1e-9)) continue;
      const got = this.construction.deliver(b, res, v);
      if (got > 0) { b.surplus[res] = v - got; this.stock.ledger.consume(res, got, b.uid, '건설'); }
    }
  }

  /** 현장에 자재를 내려놓는다: 받는 만큼 쓰고(장부 −), 남으면 현장 남은 자재로 */
  deliverSite(b: BuildingState, res: ResourceId, amt: number): number {
    const got = this.construction.deliver(b, res, amt);
    if (got > 0) this.stock.ledger.consume(res, got, b.uid, '건설');
    const left = amt - got;
    if (left > 1e-9) b.surplus = { ...b.surplus, [res]: (b.surplus?.[res] ?? 0) + left };
    return amt;
  }

  /** 자재를 받는 곳: 창고의 그 자원 칸 앞(또는 문 앞) / 자동 공급이면 현장 앞 길가 */
  private sourcePoint(b: BuildingState, from?: number, res?: ResourceId): [number, number] {
    const s = from !== undefined ? this.state.building(from) : undefined;
    if (s) return storePoint(s, res, 2.3);
    return doorPoint(b, LABOR.build.supplyDist);
  }

  private stepHaul(u: UnitStateData, b: BuildingState, site: Site, dt: number) {
    switch (u.state) {
      case 'toPile': {
        if (!this.follow(u, dt)) return;
        const c = this.claims.get(u.id);
        if (!c) { this.toIdle(u); return; }
        let got: number;
        if (c.from === undefined) {
          // 자재 자동 공급 (개발자 도구): 경제 밖에서 들어온다
          got = c.amt;
          this.stock.ledger.produce(c.res, got, b.uid, '자동 공급');
        } else {
          const s = this.state.building(c.from);
          got = s ? this.stock.takeFrom(s, c.res, c.amt, u) : 0;
        }
        if (got <= 1e-3) { this.claims.delete(u.id); this.stock.resv.release(u); this.toIdle(u); return; }
        this.stock.resv.put(u, b.uid, c.res, got);
        u.carry = { res: c.res, amt: got };
        u.dest = b.uid;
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
        // 단계가 바뀌어 받지 않는 자재는 현장 남은 자재로 (다음 단계에 쓴다)
        if (u.carry) this.deliverSite(b, u.carry.res, u.carry.amt);
        this.stock.resv.donePut(u);
        u.carry = undefined;
        u.dest = undefined;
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

}

function line(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}
