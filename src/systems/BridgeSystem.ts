import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { BRIDGE_STAGES, BRIDGE_TASKS, BRIDGE_WORK as K, type BridgeStage } from '../data/bridgeStages';
import { BRIDGE_WAR } from '../data/bridgeWar';
import { BRIDGE_WEAR as W } from '../data/bridgeWear';
import { DAY } from '../data/daynight';
import { BRIDGES, BRIDGE_RULES as R, bridgeDef, type BridgeDef, type BridgeId } from '../data/bridges';
import { FORT_OWNER, FORT_RULES } from '../data/walls';
import type { ResourceId } from '../data/resources';
import { ROAD_ORDER, ROAD_RULES, roadGrade, type RoadGradeId } from '../data/roads';
import { bridgeParts, pierSpots, shapeOf, wearLevel, type BridgeDown, type BridgeShape, type BridgeState, type P2, type Part } from '../entities/BridgeGeom';
import { nearestOnPoly, polyLengths, spline } from '../entities/Road';
import type { Deck, Terrain } from '../world/Terrain';
import type { BridgeOrder } from './FactionController';
import type { Occupancy } from './Occupancy';
import type { Materials, RoadNetwork, RoadPlan } from './RoadNetwork';

type Rect = { x0: number; z0: number; x1: number; z1: number };
/** 물을 가로지르는 줄 하나: 양쪽 마른 물가 a, b (다리머리는 종류마다 더 물러난다) */
export interface Crossing { a: P2; b: P2; dir: P2; mid: P2; /** 물 폭·가장 깊은 곳 (m) */ wet: number; depth: number; /** 놓을 수 없는 까닭 (종류와 상관없이) */ why: string }
/** 이 자리에 종류 하나를 놓으면 */
export interface BridgeOption { kind: BridgeId; ok: boolean; why: string; a: P2; b: P2; len: number; piers: number; mats: Materials; /** 품 (인일) · 지금 인부로 걸리는 날수 */ work: number; days: number; /** 지금 가진 자재로는 모자란다 (공사가 기다린다) */ short: boolean }
/** 공정 하나의 품(인일)과 자재 */
export interface StagePlan { st: BridgeStage; labor: number; mats: Materials; skip: boolean }
/** 부재 조각 하나: 어느 단계의 몇 번째 · 가운데 자리 (다리 좌표) */
export interface Piece { g: number; n: number; s: number; y: number; v: number }
/** 다리에 걸린 일: 짓기(다시 놓기) · 걷어 두기 · 헐기 · 고치기 */
export type BridgeJob = 'build' | 'stow' | 'cut' | 'fix';
/** 지금 일하는 공사 (인부·장치 그림이 본다) */
export interface BridgeSite { id: number; job: BridgeJob; st: BridgeStage; shape: BridgeShape; piece: Piece | null; deep: boolean; /** 부대가 맡은 일 */ by?: number }
export type BridgeStop = 'flood' | 'mats' | 'night' | 'wait';
export interface RoadCross { cross: Crossing; options: BridgeOption[]; pick: BridgeOption | null }
export interface CrossPlan {
  /** 물에 닿은 곳마다 하나 */
  crosses: RoadCross[];
  /** 다리 사이사이의 길 (놓을 점들과 미리보기) */
  segs: { ctrl: P2[]; plan: RoadPlan }[];
  ok: boolean; reason: string; length: number;
}

const sum = (m: Materials, k = 1, round: (v: number) => number = Math.floor): Materials => {
  const out: Materials = {};
  for (const [r, v] of Object.entries(m) as [ResourceId, number][]) { const q = round(v * k + 1e-6); if (q > 0) out[r] = q; }
  return out;
};

/**
 * 다리 놓기 (data/bridges). 상태는 GameState.bridges — 종류와 양쪽 다리머리만 적고 모양은 땅에서 다시 셈한다.
 * - 다리 바닥은 terrain.setDecks로 알린다 → 걷기·길찾기·클릭이 땅처럼 본다
 * - 길 그래프에는 다리 간선 하나로 들어간다 (RoadNetwork.addBridge) → 길을 따라 강 너머까지 이어진다
 * - 무너지거나 걷은 다리(down)는 자리와 길 간선이 남아 그 자리에 다시 놓을 수 있다. 낡고 다치는 때는 systems/BridgeWear
 */
export class BridgeSystem implements System {
  readonly name = 'bridges';
  /** 직각 맞춤 (끄면 그은 줄 그대로) */
  snap = true;
  private shapes = new Map<number, BridgeShape>();
  /** main이 잇는다: 연구 · 남은 자재 · 쓰기 · 되찾기 */
  unlocked: (tech?: string) => boolean = () => true;
  techName: (id: string) => string = (id) => id;
  canPay: (m: Materials) => boolean = () => true;
  refund: (m: Materials, x: number, z: number) => void = () => {};
  /** 자재를 쓴다 (모자라면 거짓) · 인부 수 · 일 빠르기 · 일하는 때 · 큰물 · 겨울 */
  take: (m: Materials, b: BridgeState) => boolean = () => true;
  crewCount: () => number = () => R.crew;
  speed: () => number = () => 1;
  working: () => boolean = () => true;
  flooded: () => boolean = () => false;
  winter: () => boolean = () => false;
  onDone: (b: BridgeState) => void = () => {};
  /** 수정자 (발전표·지역) · 이 다리에 사람이 있는가 (걷거나 헐기 전에 다 내려올 때까지 기다린다) */
  apply: (key: string, base: number) => number = (_k, v) => v;
  busy: (S: BridgeShape) => boolean = () => false;
  /** 여울까지의 거리 (m) · 물 위에 다른 것이 있는가 (부두) */
  fordDist: (x: number, z: number) => number = () => Infinity;
  blockWater: (x: number, z: number) => string | null = () => null;
  /** 바닥이 바뀜 → 길찾기 (rects = 바뀐 범위) */
  onDecks: (list: Deck[], rects: Rect[]) => void = () => {};

  constructor(private state: GameState, private terrain: Terrain, private roads: RoadNetwork, private occ: Occupancy, private bus: EventBus) {
    // 다리머리 둘레의 땅이 바뀌면 바닥 높이를 다시 맞춘다
    bus.on('terrain:changed', ({ x0, z0, x1, z1, look }) => {
      if (look) return;
      const near = this.list.filter((b) => [b.a, b.b].some(([x, z]) => x > x0 - 6 && x < x1 + 6 && z > z0 - 6 && z < z1 + 6));
      if (!near.length) return;
      for (const b of near) { this.shapes.set(b.id, this.reshape(b)); this.piecesOf.delete(b.id); }
      terrain.setDecks(this.decks());
      bus.emit('bridges:changed', { ids: near.map((b) => b.id) });
    });
  }

  get list(): BridgeState[] { return this.state.bridges; }
  get(id: number) { return this.list.find((b) => b.id === id); }
  shape(id: number) { return this.shapes.get(id); }
  /** 다 지어 서 있는가 (무너지거나 걷은 다리는 아니다) */
  done(b: BridgeState) { return b.stage === undefined && !b.down; }
  /** 지금 건널 수 있는가 (걷거나 헐기 시작하면 새로 오르지 못한다) */
  open(b: BridgeState) { return this.done(b) && !b.take && !this.blazing(b); }
  /** 불이 번져 오를 수 없는가 */
  blazing(b: BridgeState) { return !!b.burn && b.burn.p >= BRIDGE_WAR.burn.shut; }
  private reshape(b: BridgeState): BridgeShape {
    const mx = (b.a[0] + b.b[0]) / 2, mz = (b.a[1] + b.b[1]) / 2, S = shapeOf(this.terrain, b.kind, b.a, b.b, () => (this.terrain.swell ? this.terrain.waterRise(mx, mz) : 0));
    this.flags(b, S);
    return S;
  }
  /** 낡은 다리는 수레가 못 건너고, 걷거나 헐면 닫힌다 */
  private flags(b: BridgeState, S: BridgeShape) { S.cart = bridgeDef(b.kind).cart && this.ratio(b) >= W.cart; S.shut = !!b.take || this.blazing(b); }
  /** 디딜 바닥 (짓는 중이거나 무너진 다리는 빠진다) */
  private decks(): BridgeShape[] { return this.list.filter((b) => this.done(b)).map((b) => this.shapes.get(b.id)!).filter(Boolean); }
  /** 이 자리의 다리 */
  at(x: number, z: number, pad = 1): BridgeState | null {
    let best: BridgeState | null = null, bd = Infinity;
    for (const b of this.list) { const d = nearestOnPoly([b.a, b.b], x, z).d - bridgeDef(b.kind).width / 2; if (d < pad && d < bd) { bd = d; best = b; } }
    return best;
  }

  // ── 자리 보기 ──────────────────────

  private wet(x: number, z: number) { return this.terrain.isWater(x, z, true); }
  /** (x, z)에서 dir 쪽으로 물이 끝나는 거리 (좁은 모래톱은 지난다). 못 찾으면 -1 */
  private toBank(x: number, z: number, dx: number, dz: number, max: number, step = R.step): number {
    let dry = -1;
    for (let s = 0; s <= max + R.islet; s += step) {
      if (this.wet(x + dx * s, z + dz * s)) dry = -1;
      else { if (dry < 0) dry = s; if (s - dry >= R.islet) return dry; }
    }
    return dry >= 0 && dry <= max ? dry : -1;
  }

  /** 물속의 점 mid를 지나 dir 쪽으로 건너는 줄. half = 길(다리) 반폭 */
  crossing(mid: P2, dir: P2, half: number): Crossing {
    let [dx, dz] = dir, [mx, mz] = mid;
    const span = (ax: number, az: number, step = R.step) => {
      const p = this.toBank(mx, mz, -ax, -az, R.reach, step); if (p < 0) return null;
      const q = this.toBank(mx, mz, ax, az, R.reach, step); return q < 0 ? null : [p, q] as const;
    };
    if (this.snap) {
      const base = Math.atan2(dz, dx), step = Math.max(R.step, (span(dx, dz, 1)?.reduce((a, b) => a + b) ?? 20) / 40);
      let bl = Infinity, best = base;
      for (let k = 0; k <= R.snapMax; k += R.snapStep) for (const g of k ? [1, -1] : [1]) {
        const a = base + (g * k * Math.PI) / 180, l = span(Math.cos(a), Math.sin(a), step);
        if (l && l[0] + l[1] < bl - step * 0.6) { bl = l[0] + l[1]; best = a; }
      }
      dx = Math.cos(best); dz = Math.sin(best);
    }
    const none: Crossing = { a: mid, b: mid, dir: [dx, dz], mid, wet: 0, depth: 0, why: '건너편 물가를 찾지 못함' };
    const l = span(dx, dz);
    if (!l) return none;
    const wet = l[0] + l[1];
    // 가운데로 옮기고 물가에서 바깥으로: 다리 폭만큼 마른 땅이 나올 때까지
    mx += (dx * (l[1] - l[0])) / 2; mz += (dz * (l[1] - l[0])) / 2;
    const c: Crossing = { a: mid, b: mid, dir: [dx, dz], mid: [mx, mz], wet, depth: 0, why: '' };
    for (const g of [-1, 1] as const) {
      let s = wet / 2;
      const dry = () => [-half, 0, half].every((v) => !this.wet(mx + g * dx * s - dz * v, mz + g * dz * s + dx * v));
      while (!dry()) { s += 0.25; if (s > wet / 2 + R.bankReach) { c.why = '물가가 고르지 않음'; break; } }
      const e: P2 = [mx + g * dx * s, mz + g * dz * s];
      if (g < 0) c.a = e; else c.b = e;
    }
    for (let s = -wet / 2; s <= wet / 2; s += R.step) {
      const x = mx + dx * s, z = mz + dz * s;
      if (this.wet(x, z)) c.depth = Math.max(c.depth, this.terrain.waterY(x, z) - this.terrain.groundAt(x, z));
      if (this.terrain.seaDepth(x, z) > 0) c.why ||= '바다에는 놓을 수 없음';
      c.why ||= this.blockWater(x, z) ?? '';
    }
    return c;
  }

  costOf(d: BridgeDef, len: number, piers: number): Materials {
    const out: Materials = {};
    for (const [m, k] of [[d.perM, len], [d.perPier, piers]] as const) for (const [r, v] of Object.entries(m) as [ResourceId, number][]) out[r] = (out[r] ?? 0) + v * k;
    for (const r of Object.keys(out) as ResourceId[]) out[r] = Math.ceil(out[r]!);
    return out;
  }

  /** 다리머리가 설 뭍이 비어 있는가 */
  private blocked([x, z]: P2, half: number): string {
    if (!this.terrain.inBounds(x, z, 3)) return '맵 밖';
    if (this.occ.coreNear(x, z, half)) return '건물과 겹침';
    const o = this.occ.ownerOf(this.occ.cellOf(x, z));
    if (o < 0) return o > -FORT_OWNER ? '담장과 겹침' : '성벽과 겹침';
    return this.roads.blockAt(x, z) ?? '';
  }

  /** 이 자리에 종류마다 놓을 수 있는가. grade = 이을 길 (다리만 놓으면 없음) */
  options(c: Crossing, grade?: RoadGradeId): BridgeOption[] { return BRIDGES.map((d) => this.option(c, d, grade)); }
  /** any = 연구를 보지 않는다 (군대의 임시 다리는 부르는 쪽이 본다) */
  option(c: Crossing, d: BridgeDef, grade?: RoadGradeId, any = false): BridgeOption {
    const [dx, dz] = c.dir, t = this.terrain, half = d.width / 2;
    // 다리머리: 물가에서 물러난 자리. 가까운 길(끝이나 옆)이 있으면 그 길에 맞춘다
    const head = (e: P2, g: number): P2 => {
      const p: P2 = [e[0] + g * dx * d.head, e[1] + g * dz * d.head], out = ([x, z]: P2) => (x - e[0]) * dx * g + (z - e[1]) * dz * g >= 0.1 && !this.wet(x, z);
      let best: P2 | null = null, bd = R.snapNode;
      for (const n of this.roads.roads.nodes) { const l = Math.hypot(n.x - p[0], n.z - p[1]); if (l < bd && out([n.x, n.z])) { bd = l; best = [n.x, n.z]; } }
      if (!best) { const r = this.roads.nearest(p[0], p[1], R.snapNode, (e2) => e2.bridge !== undefined); if (r && r.dc < R.snapNode && out([r.x, r.z])) best = [r.x, r.z]; }
      return best ?? p;
    };
    const a = head(c.a, -1), b = head(c.b, 1), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const arches = d.id === 'hongye' ? Math.max(1, Math.ceil(c.wet / d.span)) : 0, piers = arches ? arches - 1 : pierSpots(d.id, c.wet).length;
    const mats = this.costOf(d, len, arches || piers), work = Math.round(this.stagesFor(d, len, arches || piers, c.depth).reduce((t, q) => t + q.labor, 0) * 10) / 10;
    const ya = t.groundAt(...a), yb = t.groundAt(...b), water = t.waterY(...c.mid);
    const f = (v: number) => v.toFixed(v < 10 ? 1 : 0);
    const why = c.why
      || (!any && !this.unlocked(d.tech) ? `해금 안 됨 — '${this.techName(d.tech!)}' 연구` : '')
      || (c.wet > d.maxLen ? `너무 넓음 (${f(c.wet)}m, ${d.maxLen}m까지)` : '')
      || (c.depth > d.maxDepth ? `너무 깊음 (${f(c.depth)}m, ${d.maxDepth}m까지)` : '')
      || (d.minDepth && c.depth < d.minDepth ? `너무 얕음 (배 바닥이 닿음, ${d.minDepth}m부터)` : '')
      || (d.noFord && this.fordDist(...c.mid) < R.fordGap ? '여울이 가까워 배 바닥이 닿음' : '')
      || (grade && ROAD_ORDER.indexOf(grade) > ROAD_ORDER.indexOf(d.grade) ? `${roadGrade(d.grade).name}까지만 이어짐` : '')
      || (Math.abs(ya - yb) / len > R.maxTilt ? '양쪽 물가 높이가 너무 다름' : '')
      || (d.low && d.id !== 'jing' && Math.max(ya, yb) - water - d.clear > len * 0.12 ? '물가가 너무 높음' : '')
      || this.blocked(a, half) || this.blocked(b, half) || this.blocked(c.a, half) || this.blocked(c.b, half)
      || (this.overlaps(a, b, half) ? '다른 다리와 겹침' : '');
    return { kind: d.id, ok: !why, why, a, b, len, piers, mats, work, days: Math.max(1, Math.ceil(work / Math.max(1, this.crewCount()))), short: !this.canPay(mats) };
  }
  private overlaps(a: P2, b: P2, half: number) {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    return this.list.some((o) => { for (let k = 0; k <= n; k++) if (nearestOnPoly([o.a, o.b], a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n).d < half + bridgeDef(o.kind).width / 2 + R.gap) return true; return false; });
  }

  /** 두 점을 잇는 줄이 물을 건너는 곳 (다리 도구). 물이 없으면 글 */
  between(p: P2, q: P2): Crossing | string {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 1) return '건너편 물가를 클릭';
    const dir: P2 = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    const runs = this.runs(Array.from({ length: Math.ceil(L / R.step) + 1 }, (_, k) => [p[0] + dir[0] * Math.min(L, k * R.step), p[1] + dir[1] * Math.min(L, k * R.step)] as P2));
    if (!runs.length) return '사이에 물이 없음';
    if (runs.length > 1) return '물길이 둘 이상 — 하나씩 놓기';
    return this.crossing(runs[0].mid, dir, 1.5);
  }
  /** 점들 가운데 물에 든 구간 (좁은 모래톱은 이어서) */
  private runs(pts: P2[]): { i0: number; i1: number; mid: P2 }[] {
    const out: { i0: number; i1: number; mid: P2 }[] = [];
    let len = 0, lastWet = -Infinity;
    pts.forEach(([x, z], i) => {
      if (i) len += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      if (!this.wet(x, z)) return;
      if (len - lastWet <= R.islet && out.length) out[out.length - 1].i1 = i; else out.push({ i0: i, i1: i, mid: [x, z] });
      lastWet = len;
    });
    for (const r of out) { let m = (r.i0 + r.i1) >> 1; for (let k = 0; !this.wet(...pts[m]) && k <= r.i1 - r.i0; k++) m = r.i0 + ((m - r.i0 + 1) % (r.i1 - r.i0 + 1)); r.mid = pts[m]; }
    return out;
  }

  /**
   * 물을 건너는 길: 그은 줄이 물에 닿을 때마다 다리 하나로 끊는다. 물에 닿지 않으면 null.
   * picks = 건너는 곳마다 고른 종류 (없거나 못 놓으면 놓을 수 있는 첫 종류)
   */
  planRoad(ctrl: P2[], grade: RoadGradeId, picks: (BridgeId | undefined)[] = []): CrossPlan | null {
    if (ctrl.length < 2) return null;
    const half = Math.max(1.5, roadGrade(grade).width / 2), last = ctrl[ctrl.length - 1];
    const pts = spline(ctrl, ROAD_RULES.sampleStep), acc = polyLengths(pts), runs = this.runs(pts);
    if (!runs.length) return null;
    const out: CrossPlan = { crosses: [], segs: [], ok: true, reason: '', length: 0 };
    const fail = (why: string) => { out.ok = false; out.reason ||= why; };
    const cs = ctrl.map((p) => nearestOnPoly(pts, p[0], p[1]).s);
    cs[cs.length - 1] = acc[acc.length - 1];
    if (runs[0].i0 === 0) fail('물 위에서 시작할 수 없음');
    /** 지금까지 놓은 끝: 길 시작점 또는 지난 다리의 건너편 머리 */
    let from: { p: P2; s: number; dir: P2 | null } = { p: ctrl[0], s: 0, dir: null };
    const seg = (to: P2, toS: number, dir: P2 | null) => {
      const L = Math.hypot(to[0] - from.p[0], to[1] - from.p[1]);
      const back = dir && (to[0] - from.p[0]) * dir[0] + (to[1] - from.p[1]) * dir[1] < 0;
      // 다리머리 곁에 붙을 만큼 짧은 토막은 놓지 않는다 (가까운 길이 있으면 join이 잇는다)
      if (L < Math.max(half, 1.5) + ROAD_RULES.snapDist + 0.3 || (back && L < 6)) { if (dir && from.dir) fail('다리 사이가 너무 좁음'); return; }
      const c: P2[] = [from.p], gap = R.lead + 1.5;
      if (from.dir && L > gap * 2) c.push([from.p[0] + from.dir[0] * R.lead, from.p[1] + from.dir[1] * R.lead]);
      ctrl.forEach((p, i) => { if (cs[i] > from.s + (from.dir ? gap : 0.5) && cs[i] < toS - (dir ? gap : 0.5) && Math.hypot(p[0] - to[0], p[1] - to[1]) > gap && Math.hypot(p[0] - from.p[0], p[1] - from.p[1]) > (from.dir ? gap : 0.5)) c.push(p); });
      if (dir && L > gap * 2) c.push([to[0] - dir[0] * R.lead, to[1] - dir[1] * R.lead]);
      c.push(to);
      const plan = this.roads.plan(c, grade, { snapA: !from.dir, snapB: !dir });
      if (!plan.ok) fail(plan.reason);
      out.segs.push({ ctrl: c, plan }); out.length += plan.length;
    };
    runs.forEach((r, k) => {
      const p = pts[Math.max(0, r.i0 - 1)], q = pts[Math.min(pts.length - 1, r.i1 + 1)], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const cross = this.crossing(r.mid, [(q[0] - p[0]) / L, (q[1] - p[1]) / L], half), options = this.options(cross, grade);
      const pick = options.find((o) => o.ok && o.kind === picks[k]) ?? options.find((o) => o.ok) ?? null;
      out.crosses.push({ cross, options, pick });
      if (!pick) fail(cross.why || '이 물에 놓을 수 있는 다리가 없음');
      const at = pick ?? { a: cross.a, b: cross.b, len: cross.wet };
      seg(at.a, acc[r.i0], cross.dir);
      out.length += at.len;
      from = { p: at.b, s: acc[r.i1], dir: cross.dir };
      if (r.i1 === pts.length - 1) { from.s = Infinity; if (runs.length === k + 1) out.reason ||= '건너편 물가까지 그리기'; }
    });
    // 줄이 아직 물 위에서 끝난다: 다리만 미리 보인다
    if (from.s === Infinity) out.ok = false; else seg(last, acc[acc.length - 1] + 1, null);
    return out;
  }

  // ── 공사 ──────────────────────────

  /** 지금 일하는 공사 */
  sites: BridgeSite[] = [];
  /** 자재를 기다리는 공사 → 모자란 것과 다시 볼 때 */
  private stalled = new Map<number, { lack: Materials; at: number }>();
  private piecesOf = new Map<number, { parts: Part[]; list: Piece[][] }>();
  private clock = 0;

  /** 공정마다의 품과 자재. 기둥이 없는 다리는 기둥 단계를 건너뛰고 그 몫을 나머지에 나눈다 */
  private stagesFor(d: BridgeDef, len: number, piers: number, depth: number): StagePlan[] {
    const total = d.workM * len + d.workPier * piers, L = BRIDGE_STAGES[d.id], skip = L.map((q) => !!q.pier && !piers);
    const sum = L.reduce((t, q, i) => t + (skip[i] ? 0 : q.share), 0), cost = this.costOf(d, len, piers), out: StagePlan[] = [];
    const seen: Partial<Record<ResourceId, number>> = {}, used: Materials = {}, all: Partial<Record<ResourceId, number>> = {};
    L.forEach((q, i) => { if (!skip[i]) for (const [r, v] of Object.entries(q.mats ?? {}) as [ResourceId, number][]) all[r] = (all[r] ?? 0) + v; });
    L.forEach((st, i) => {
      const mats: Materials = {};
      if (!skip[i]) for (const [r, v] of Object.entries(st.mats ?? {}) as [ResourceId, number][]) {
        // 어림이 쌓이지 않게 지금까지의 몫으로 셈한다
        seen[r] = (seen[r] ?? 0) + v;
        const upTo = Math.round(((cost[r] ?? 0) * seen[r]!) / all[r]!), n = upTo - (used[r] ?? 0);
        used[r] = upTo; if (n > 0) mats[r] = n;
      }
      const wet = st.at === 'water' && !st.afloat ? (depth > K.wade ? K.deep : K.shallow) : 1;
      out.push({ st, labor: skip[i] ? 0 : ((total * st.share) / sum) * wet, mats, skip: skip[i] });
    });
    return out;
  }
  stages(b: BridgeState): StagePlan[] {
    const S = this.shapes.get(b.id);
    if (!S) return [];
    const L = this.stagesFor(bridgeDef(b.kind), S.len, S.arches || S.piers.length, S.depth);
    // 군대의 임시 다리: 자재는 시작할 때 부대가 다 내고, 묶어 놓기만 하므로 품이 적다
    if (b.temp) for (const q of L) { q.labor *= BRIDGE_WAR.temp.labor; q.mats = {}; }
    return L;
  }
  /** 짓는 데 드는 품 모두 (인일) */
  private laborOf(b: BridgeState) { return this.stages(b).reduce((t, q) => t + q.labor, 0); }
  /** 이 다리에 걸린 일과 그 품·자재 (없으면 null). 고치기의 품은 온 다리를 고칠 때의 것 */
  job(b: BridgeState): { job: BridgeJob; st: BridgeStage; labor: number; mats: Materials } | null {
    if (b.stage !== undefined) { const q = this.stages(b)[b.stage]; return { job: 'build', st: q.st, labor: q.labor, mats: q.mats }; }
    if (b.take) return { job: b.take.why, st: BRIDGE_TASKS[b.take.why], labor: this.laborOf(b) * (b.take.why === 'stow' ? W.stow.labor : bridgeDef(b.kind).cut), mats: {} };
    return b.fix ? { job: 'fix', st: BRIDGE_TASKS.fix, labor: this.laborOf(b) * W.repair.labor, mats: this.repairMats(b) } : null;
  }
  /** 부재와 단계별 조각 (짓는 동안만 쓰므로 물을 때 만든다) */
  pieces(id: number): { parts: Part[]; list: Piece[][] } | null {
    const was = this.piecesOf.get(id), S = this.shapes.get(id), b = this.get(id);
    if (was || !S || !b) return was ?? null;
    const parts = bridgeParts(S, id), list: Piece[][] = BRIDGE_STAGES[b.kind].map(() => []), cnt = new Map<Piece, number>();
    for (const p of parts) {
      const q = p.t === 'rock' ? p.p : p.q, c = [(p.p[0] + q[0]) / 2, (p.p[1] + q[1]) / 2, (p.p[2] + q[2]) / 2];
      const e = (list[p.g][p.n] ??= { g: p.g, n: p.n, s: 0, y: 0, v: 0 }), n = cnt.get(e) ?? 0;
      e.s = (e.s * n + c[0]) / (n + 1); e.y = (e.y * n + c[1]) / (n + 1); e.v = (e.v * n + c[2]) / (n + 1); cnt.set(e, n + 1);
    }
    // 틀 걷기: 틀을 짠 순서의 거꾸로
    BRIDGE_STAGES[b.kind].forEach((q, i) => { if (q.strike) { const g = parts.find((p) => p.tmp)?.g; list[i] = g === undefined ? [] : [...list[g]].reverse(); } });
    const out = { parts, list };
    this.piecesOf.set(id, out);
    return out;
  }
  /** 걷거나 헐 때 떼어 내는 차례: 지은 차례의 거꾸로 (다리머리와 임시 틀은 뺀다) */
  takeOrder(b: BridgeState): Piece[] {
    const L = BRIDGE_STAGES[b.kind], P = this.pieces(b.id);
    if (!P) return [];
    const tmp = new Set(P.parts.filter((p) => p.tmp).map((p) => p.g));
    return P.list.flatMap((l, g) => (L[g].id === 'head' || L[g].strike || tmp.has(g) ? [] : l)).reverse();
  }
  /** 지금 단계에 들어온 조각 수 (걷거나 헐 때는 떼어 낸 조각 수) */
  placed(b: BridgeState): number {
    if (b.take) return Math.floor(b.take.work * this.takeOrder(b).length + 1e-6);
    return b.stage === undefined ? 0 : Math.floor((b.work ?? 0) * (this.pieces(b.id)?.list[b.stage].length ?? 0) + 1e-6);
  }
  /** 이 자리에 디딜 바닥이 깔렸는가 (s = 다리 좌표) */
  floored(b: BridgeState, s: number): boolean {
    const L = BRIDGE_STAGES[b.kind], at = L.findIndex((q) => q.deck);
    if (b.take && at >= 0) { const gone = this.takeOrder(b).slice(0, this.placed(b)).filter((p) => p.g >= at); return !gone.length || s < gone.reduce((m, p) => Math.min(m, p.s), Infinity) - 0.2; }
    if (this.done(b)) return true;
    if (at < 0 || b.stage === undefined || b.stage < at) return false;
    if (b.stage > at) return true;
    const list = this.pieces(b.id)!.list[at], k = this.placed(b);
    return k > 0 && s < list[k - 1].s - 0.2;
  }

  // ── 내구도 ─────────────────────────

  maxHp(b: BridgeState) { return this.apply('bridge.hp', bridgeDef(b.kind).hp); }
  /** 남은 내구도 0~1 (서 있지 않으면 0) */
  ratio(b: BridgeState) { return !this.done(b) ? 0 : b.hp === undefined ? 1 : Math.max(0, Math.min(1, b.hp / this.maxHp(b))); }
  private setRatio(b: BridgeState, r: number) {
    const was = this.ratio(b), S = this.shapes.get(b.id);
    if (r >= 0.9995) { delete b.hp; delete b.fix; delete b.fixPaid; this.piecesOf.delete(b.id); r = 1; } else b.hp = this.maxHp(b) * r;
    const cart = S?.cart;
    if (S) this.flags(b, S);
    if (S && S.cart !== cart) { this.sync([b]); if (!S.cart) this.bus.emit('bridge:worn', { id: b.id }); }
    else if (wearLevel(was) !== wearLevel(r)) this.bus.emit('bridges:changed', { ids: [b.id] });
  }
  /** 닳거나 다친다 (loss = 온전할 때의 몫). 다 닳으면 why로 무너진다. 서 있으면 참 */
  hurt(id: number, loss: number, why: BridgeDown = 'fall'): boolean {
    const b = this.get(id);
    if (!b || !this.done(b)) return false;
    const r = this.ratio(b) - loss;
    if (r < W.collapse) { this.fell(id, why); return false; }
    if (loss > 0) this.setRatio(b, r);
    return true;
  }
  /** 건널 수 없게 된다: 바닥이 사라지고 자리만 남는다 (떠내려감 · 무너짐 · 탐 · 걷음 · 끊음) */
  fell(id: number, why: BridgeDown) {
    const b = this.get(id);
    if (!b || !this.done(b)) return;
    const all: Materials = {}, r0 = this.ratio(b), n = b.take?.work ?? 0;
    for (const q of this.stages(b)) for (const [r, v] of Object.entries(q.mats) as [ResourceId, number][]) all[r] = (all[r] ?? 0) + v;
    // 되찾는 자재는 다리 곁에 쌓여 다시 놓을 때 먼저 쓴다
    const kept = sum(all, (W.keep[why] ?? 0) * r0);
    for (const r of Object.keys(kept) as ResourceId[]) if (!(W.keepOnly[why] ?? [r]).includes(r)) delete kept[r];
    delete b.hp; delete b.fix; delete b.fixPaid; delete b.take; delete b.burn; delete b.by;
    if (b.temp) { this.bus.emit('bridge:down', { id, why, gone: n }); this.remove(id); return; }
    b.down = { why, at: this.state.time };
    if (Object.keys(kept).length) b.kept = kept; else delete b.kept;
    this.stalled.delete(id);
    this.sync([b]);
    this.bus.emit('bridge:down', { id, why, gone: n });
  }
  /** 고치는 데 드는 자재 (이미 쓴 몫은 뺀다) */
  repairMats(b: BridgeState): Materials {
    const S = this.shapes.get(b.id), lost = 1 - this.ratio(b) - (b.fixPaid ?? 0);
    return S && lost > 1e-3 ? sum(this.costOf(bridgeDef(b.kind), S.len, S.arches || S.piers.length), W.repair.cost * lost, Math.round) : {};
  }
  /** 다시 놓는 데 드는 자재 (곁에 쌓아 둔 것은 뺀다) */
  relayMats(b: BridgeState): Materials {
    const out: Materials = {}, L = this.stages(b);
    for (const q of L.slice(this.relayFrom(b))) for (const [r, v] of Object.entries(q.mats) as [ResourceId, number][]) out[r] = (out[r] ?? 0) + v;
    for (const [r, v] of Object.entries(b.kept ?? {}) as [ResourceId, number][]) if (out[r]) { out[r] = Math.max(0, out[r]! - v); if (!out[r]) delete out[r]; }
    return out;
  }
  /** 다리머리가 남아 있으면 그다음 공정부터 */
  private relayFrom(b: BridgeState) { return BRIDGE_STAGES[b.kind][0].id === 'head' ? 1 : 0; }

  /** 할 일이 없는 단계를 넘긴다 */
  private skip(b: BridgeState) { const L = this.stages(b); while (b.stage! < L.length - 1 && L[b.stage!].skip) b.stage!++; }
  /** 공사 형편 (표시·시험) */
  status(b: BridgeState): { job: BridgeJob | null; name: string; total: number; placed: number; of: number; stop: BridgeStop | null; lack: Materials | null } {
    const j = this.job(b);
    if (!j) return { job: null, name: '', total: 1, placed: 0, of: 0, stop: null, lack: null };
    const L = this.stages(b), all = L.reduce((t, q) => t + q.labor, 0) || 1, lack = this.stalled.get(b.id)?.lack ?? null;
    const total = j.job === 'build' ? (L.slice(0, b.stage).reduce((t, x) => t + x.labor, 0) + j.labor * (b.work ?? 0)) / all : j.job === 'fix' ? this.ratio(b) : b.take!.work;
    const stop = this.floodStop(b) ? 'flood' : lack ? 'mats' : b.by === undefined && !this.working() ? 'night' : this.sites.some((s) => s.id === b.id) ? null : 'wait';
    return { job: j.job, name: j.st.name, total, placed: this.placed(b), of: j.job === 'build' ? this.pieces(b.id)?.list[b.stage!].length ?? 0 : j.job === 'fix' ? 0 : this.takeOrder(b).length, stop, lack };
  }
  /** 큰물로 물일이 멈췄는가 */
  floodStop(b: BridgeState) { const st = b.stage !== undefined ? BRIDGE_STAGES[b.kind][b.stage] : b.take ? BRIDGE_TASKS[b.take.why] : null; return !!st && st.at === 'water' && this.flooded(); }

  update(dt: number) {
    this.clock += dt;
    this.sites = [];
    this.blaze(dt);
    // 부대가 맡은 일과 다른 세력의 다리에는 인부가 손대지 않는다
    const on = this.list.filter((b) => (b.stage !== undefined || b.take || b.fix) && b.by === undefined && !b.faction && !b.burn);
    if (!on.length || !this.working()) return;
    // 걷고 헐기가 먼저, 고치기가 나중
    const rank = (b: BridgeState) => (b.take ? 0 : b.stage !== undefined ? 1 : 2), todo: BridgeState[] = [];
    for (const b of on.sort((p, q) => rank(p) - rank(q))) { if (todo.length >= K.sites) break; if (!this.floodStop(b) && this.supply(b)) todo.push(b); }
    if (!todo.length) return;
    // 인부를 공사마다 똑같이 나눈다. 품은 인일이고 하루 일은 성벽 공사와 같은 시간 동안 한다
    const power = (this.crewCount() * this.speed() * (this.winter() ? K.winter : 1) * dt) / BridgeSystem.day / todo.length;
    for (const b of todo) this.advance(b, power * this.apply(`bridge.speed.${bridgeDef(b.kind).fire ? 'wood' : 'stone'}`, 1));
  }
  /** 하루에 일하는 시간 (게임 초) — 1인일 */
  static readonly day = DAY.length * (FORT_RULES.workTo - FORT_RULES.workFrom);
  /** 부대가 다리 일을 한다 (men = 그동안 일한 사람 × 품 배수): 밤에도 하지만 큰물에는 멈춘다 */
  work(id: number, men: number, dt: number) {
    const b = this.get(id);
    if (b && (b.stage !== undefined || b.take) && !this.floodStop(b)) this.advance(b, (men * (this.winter() ? K.winter : 1) * dt) / BridgeSystem.day);
  }
  /** 이 일을 부대에 맡긴다 (undefined = 인부에게) */
  assign(id: number, squad: number | undefined) { const b = this.get(id); if (b) { if (squad === undefined) delete b.by; else b.by = squad; } }

  /** 불을 붙인다 (s = a에서 잰 거리). 타지 않는 다리면 거짓 */
  ignite(id: number, s: number): boolean {
    const b = this.get(id);
    if (!b || !this.done(b) || !bridgeDef(b.kind).fire) return false;
    if (b.burn) return true;
    b.burn = { p: 0, s };
    delete b.fix;
    this.bus.emit('bridge:fire', { id });
    return true;
  }
  /** 다 타는 데 걸리는 시간 (초) */
  burnTime(b: BridgeState) { const F = BRIDGE_WAR.burn; return (F.sec + F.perM * (this.shapes.get(b.id)?.len ?? 0)) / Math.max(0.05, bridgeDef(b.kind).fire); }
  private blaze(dt: number) {
    for (const b of [...this.list]) if (b.burn) {
      const was = this.blazing(b);
      b.burn.p += dt / this.burnTime(b);
      if (b.burn.p >= 1) this.fell(b.id, 'burn'); else if (!was && this.blazing(b)) this.sync([b]);
    }
  }
  private advance(b: BridgeState, power: number) {
    const j = this.job(b)!, S = this.shapes.get(b.id)!, add = power / Math.max(0.05, j.labor);
    const site = (list: Piece[], f: number) => { this.sites.push({ id: b.id, job: j.job, st: j.st, shape: S, piece: list[Math.max(0, Math.min(list.length - 1, Math.floor(f * list.length)))] ?? null, deep: S.depth > K.wade, by: b.by }); };
    if (j.job === 'fix') {
      const r = this.ratio(b), up = Math.min(add, 1 - r), deck = BRIDGE_STAGES[b.kind].findIndex((q) => q.deck);
      // 바닥을 오가며 고친다
      site(this.pieces(b.id)!.list[Math.max(0, deck)], (r * 6) % 1);
      b.fixPaid = Math.max(0, (b.fixPaid ?? 0) - up);
      this.setRatio(b, r + up);
      return;
    }
    if (j.job !== 'build') {
      const t = b.take!;
      // 다리 위의 사람이 다 내려온 뒤에 (오래 버티면 그냥 시작한다)
      if (!t.work && this.busy(S) && this.clock - (this.takeAt.get(b.id) ?? this.clock) < W.clear) return;
      t.work += add;
      site(this.takeOrder(b), t.work);
      if (t.work < 1) return;
      if (t.clear) this.remove(b.id); else this.fell(b.id, t.why);
      return;
    }
    const L = this.stages(b);
    b.work = (b.work ?? 0) + add;
    site(this.pieces(b.id)!.list[b.stage!], b.work);
    if (b.work < 1) return;
    b.stage!++; b.work = 0; delete b.paid;
    if (b.stage! < L.length) { this.skip(b); this.bus.emit('bridge:stage', { id: b.id }); return; }
    this.finish(b.id);
  }
  private takeAt = new Map<number, number>();
  /** 이 일의 자재를 쓴다 (짓기는 공정마다, 고치기는 잃은 만큼). 곁에 쌓아 둔 것을 먼저 */
  private supply(b: BridgeState): boolean {
    const j = this.job(b)!;
    if (j.job === 'build' ? b.paid : j.job !== 'fix' || 1 - this.ratio(b) - (b.fixPaid ?? 0) < 1e-3) return true;
    const w = this.stalled.get(b.id);
    if (w && this.clock < w.at) return false;
    const mats: Materials = {}, own: Materials = {};
    for (const [r, v] of Object.entries(j.mats) as [ResourceId, number][]) { const k = j.job === 'build' ? Math.min(v, b.kept?.[r] ?? 0) : 0; if (k) own[r] = k; if (v > k) mats[r] = v - k; }
    if (Object.keys(mats).length && !this.take(mats, b)) { this.stalled.set(b.id, { lack: mats, at: this.clock + K.retry }); return false; }
    this.stalled.delete(b.id);
    if (j.job === 'fix') { b.fixPaid = 1 - this.ratio(b); return true; }
    for (const [r, v] of Object.entries(own) as [ResourceId, number][]) { b.kept![r] = b.kept![r]! - v; if (b.kept![r]! <= 0) delete b.kept![r]; }
    if (b.kept && !Object.keys(b.kept).length) delete b.kept;
    b.paid = true;
    return true;
  }
  /** 다 지었다: 이제 건널 수 있다 (시험·디버그는 바로 부른다) */
  finish(id: number) {
    const b = this.get(id);
    if (!b || b.stage === undefined) return;
    delete b.stage; delete b.work; delete b.paid; delete b.hp; delete b.by;
    if (b.kept) { this.refund(b.kept, b.a[0], b.a[1]); delete b.kept; }
    this.stalled.delete(id);
    this.sync([b]);
    this.piecesOf.delete(id);
    this.onDone(b);
  }

  // ── 고치기·걷기·끊기·다시 놓기 (돌려주는 글 = 안 되는 까닭, 되면 null) ──────────

  /** 다리에 내리는 명령 (FactionController가 부른다) */
  order(id: number, o: Exclude<BridgeOrder, 'burn'>): string | null {
    const b = this.get(id);
    if (!b) return '다리 없음';
    if (b.faction) return '적이 놓은 다리 — 병사를 보내야 함';
    if (b.burn) return '불타는 중';
    switch (o) {
      case 'repair': return this.repair(id);
      case 'auto': case 'manual': this.setAuto(id, o === 'auto'); return null;
      case 'stow': case 'cut': return this.takeDown(id, o);
      case 'stop': return this.stopTake(id);
      case 'relay': return this.relay(id);
      // 서 있는 다리는 인부가 헐고, 짓다 만 것이나 무너진 것은 바로 치운다
      case 'clear': if (this.done(b)) return this.takeDown(id, 'cut', true); this.remove(id); return null;
    }
  }

  repair(id: number): string | null {
    const b = this.get(id);
    if (!b || !this.open(b)) return '고칠 수 있는 다리가 아님';
    if (this.ratio(b) >= 1) return '온전함';
    b.fix = true;
    return null;
  }
  /** 저절로 고치기 켜고 끄기 */
  setAuto(id: number, on: boolean) { const b = this.get(id); if (!b) return; if (on) delete b.noFix; else { b.noFix = true; delete b.fix; } }
  /** 걷어 두기 (큰물에 떠내려가는 다리만) · 헐기. clear = 다 헐면 자리까지 치운다 */
  takeDown(id: number, why: 'stow' | 'cut', clear = false): string | null {
    const b = this.get(id);
    if (!b) return '다리 없음';
    if (!this.done(b)) return '서 있는 다리가 아님';
    if (why === 'stow' && bridgeDef(b.kind).flood !== 'wash') return '걷어 두는 다리가 아님';
    if (b.take) { if (clear) b.take.clear = true; else delete b.take.clear; b.take.why = b.take.work ? b.take.why : why; return null; }
    b.take = { why, work: 0, ...(clear ? { clear: true } : {}) };
    delete b.fix;
    this.takeAt.set(id, this.clock);
    this.sync([b]);
    return null;
  }
  /** 걷거나 헐던 일을 그만둔다: 떼어 낸 만큼 내구도가 줄어 고쳐야 한다 */
  stopTake(id: number): string | null {
    const b = this.get(id);
    if (!b?.take) return '하던 일이 없음';
    const r = this.ratio(b) * (1 - b.take.work);
    if (r < W.collapse) return '너무 많이 헐었음';
    delete b.take;
    this.setRatio(b, r);
    if (r < 1) b.fix = true;
    this.sync([b]);
    return null;
  }
  /** 무너지거나 걷은 다리를 그 자리에 다시 놓는다 */
  relay(id: number): string | null {
    const b = this.get(id);
    if (!b?.down) return '다시 놓을 다리가 아님';
    const d = bridgeDef(b.kind);
    if (!this.unlocked(d.tech)) return `해금 안 됨 — '${this.techName(d.tech!)}' 연구`;
    b.stage = this.relayFrom(b); b.work = 0; delete b.down;
    this.skip(b);
    this.sync([b]);
    return null;
  }
  /** 닫힌 다리 위나 사라진 다리 자리의 깊은 물에 있는 사람이 나갈 곳 (아니면 null) */
  refuge(x: number, z: number, cart: boolean): P2 | null {
    for (const b of this.closed) {
      const S = this.shapes.get(b.id);
      if (!S || (!b.down && !S.shut && !(cart && !S.cart))) continue;
      const u = x - S.a[0], w = z - S.a[1], s = u * S.dir[0] + w * S.dir[1], v = -u * S.dir[1] + w * S.dir[0];
      if (s <= 0 || s >= S.len || Math.abs(v) > S.hw + (b.down ? 3 : 0.3) || (b.down && !this.wet(x, z))) continue;
      const g = s < S.len / 2 ? -1 : 1, e = g < 0 ? S.a : S.b;
      return [e[0] + S.dir[0] * g * W.stepOff, e[1] + S.dir[1] * g * W.stepOff];
    }
    return null;
  }
  private closed: BridgeState[] = [];

  // ── 놓기·허물기 (FactionController가 부른다) ──────────

  /** 다리 공사를 시작한다. 만든 번호 — 못 놓으면 -1 */
  build(kind: BridgeId, a: P2, b: P2, join = true, army?: { squad: number; faction?: string }): number {
    const d = bridgeDef(kind), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // 군대의 임시 다리는 연구를 부르는 쪽(systems/BridgeWar)이 본다
    if ((!army && !this.unlocked(d.tech)) || len < 1 || this.overlaps(a, b, d.width / 2)) return -1;
    const id = this.state.nextBridgeId++;
    const e = this.roads.addBridge(id, a, b, d.grade, d.width);
    const st: BridgeState = { id, kind, a: e.pts[0], b: e.pts[e.pts.length - 1], stage: 0, work: 0, ...(army ? { temp: true, by: army.squad, noFix: true, ...(army.faction ? { faction: army.faction } : {}) } : {}) };
    this.list.push(st);
    this.sync([st]);
    this.skip(st);
    if (join) this.join(id);
    return id;
  }
  /** 간추린 셈에서 옮겨 온 다리를 그 형편 그대로 (자재·품 없이, 알림 없이). st = 덮어쓸 상태 · p = 짓던 만큼. 못 놓으면 -1 */
  adopt(kind: BridgeId, a: P2, b: P2, st: Pick<BridgeState, 'down' | 'kept' | 'flood' | 'faction' | 'temp'>, hp: number, p?: number): number {
    const d = bridgeDef(kind);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1 || this.overlaps(a, b, d.width / 2)) return -1;
    const id = this.state.nextBridgeId++, e = this.roads.addBridge(id, a, b, d.grade, d.width), q: BridgeState = { id, kind, a: e.pts[0], b: e.pts[e.pts.length - 1], ...st };
    this.list.push(q);
    this.restate(id, st, hp, p);
    this.join(id);
    return id;
  }
  /** 떠나 있던 동안 바뀐 형편을 그대로 적는다 */
  restate(id: number, st: Pick<BridgeState, 'down' | 'kept' | 'flood' | 'faction' | 'temp'>, hp: number, p?: number) {
    const b = this.get(id);
    if (!b) return;
    for (const k of ['stage', 'work', 'paid', 'hp', 'fix', 'fixPaid', 'take', 'down', 'kept', 'burn', 'by', 'faction', 'temp'] as const) delete b[k];
    for (const [k, v] of Object.entries(st)) if (v !== undefined) (b as unknown as Record<string, unknown>)[k] = v;
    if (p !== undefined) { b.stage = Math.min(BRIDGE_STAGES[b.kind].length - 1, Math.floor(p * BRIDGE_STAGES[b.kind].length)); b.work = 0; }
    else if (!b.down && hp < 0.9995) b.hp = this.maxHp(b) * Math.max(W.collapse, hp);
    if (b.temp) b.noFix = true;
    this.piecesOf.delete(id); this.stalled.delete(id);
    this.sync([b]);
    if (p !== undefined) this.skip(b);
  }
  /** 길이 닿지 않은 다리머리를 가까운 길과 짧은 길로 잇는다 */
  join(id: number) {
    const b = this.get(id);
    if (!b) return;
    const g = bridgeDef(b.kind).grade;
    for (const p of [b.a, b.b]) {
      const n = this.roads.roads.nodes.find((q) => Math.hypot(q.x - p[0], q.z - p[1]) < 0.05);
      if (!n || this.roads.edgesAt(n.id).length > 1) continue;
      const r = this.roads.nearest(p[0], p[1], R.join, (e) => e.bridge !== undefined);
      if (r && r.dc >= 1.5) this.roads.commit([[p[0], p[1]], [r.x, r.z]], ROAD_ORDER.indexOf(g) < ROAD_ORDER.indexOf(r.edge.grade) ? g : r.edge.grade);
    }
  }
  /** 자리까지 없앤다 (자재 일부를 되찾는다) — 서 있는 다리는 takeDown으로 헐고 나서 여기로 온다 */
  remove(id: number): boolean {
    const b = this.get(id);
    if (!b) return false;
    // 짓다 만 다리는 지금까지 쓴 자재에서, 무너진 다리는 곁에 쌓아 둔 것만
    const mats: Materials = {}, r0 = this.done(b) ? this.ratio(b) : 1;
    if (!b.down) this.stages(b).forEach((q, i) => { if (this.done(b) || i < b.stage! || (i === b.stage && b.paid)) for (const [r, v] of Object.entries(q.mats) as [ResourceId, number][]) mats[r] = (mats[r] ?? 0) + v; });
    const back = sum(mats, R.refund * r0);
    for (const [r, v] of Object.entries(b.kept ?? {}) as [ResourceId, number][]) back[r] = (back[r] ?? 0) + v;
    this.refund(back, b.a[0], b.a[1]);
    this.state.bridges = this.list.filter((x) => x.id !== id);
    this.shapes.delete(id); this.stalled.delete(id); this.piecesOf.delete(id); this.takeAt.delete(id);
    this.roads.removeBridge(id);
    this.sync([b]);
    return true;
  }

  /** 모양과 바닥을 다시 (changed = 바뀐 다리) */
  private sync(changed: BridgeState[]) {
    for (const b of changed) if (this.get(b.id)) {
      const S = this.shapes.get(b.id);
      if (S) this.flags(b, S); else { this.shapes.set(b.id, this.reshape(b)); this.piecesOf.delete(b.id); }
    }
    this.closed = this.list.filter((b) => b.down || b.take || this.blazing(b) || (this.done(b) && bridgeDef(b.kind).cart && this.ratio(b) < W.cart));
    const decks = this.decks();
    this.terrain.setDecks(decks);
    this.onDecks(decks, changed.map(({ a, b }) => ({ x0: Math.min(a[0], b[0]) - 4, z0: Math.min(a[1], b[1]) - 4, x1: Math.max(a[0], b[0]) + 4, z1: Math.max(a[1], b[1]) + 4 })));
    this.bus.emit('bridges:changed', { ids: changed.map((b) => b.id) });
  }

  /** 새 세상 (길은 부르는 쪽이 지운다) */
  clear() { const was = this.list; this.state.bridges = []; this.shapes.clear(); this.stalled.clear(); this.piecesOf.clear(); this.takeAt.clear(); this.closed = []; this.sites = []; if (was.length) this.sync(was); }
  /** 불러온 뒤 (길을 먼저 불러온다): 길 그래프에 없는 다리, 다리가 없는 다리 간선은 버린다 */
  load(list: BridgeState[], nextId: number) {
    this.clear();
    this.state.bridges = list.filter((b) => this.roads.bridgeEdge(b.id)).map((b) => ({ ...b }));
    for (const e of this.roads.roads.edges.filter((q) => q.bridge !== undefined && !this.get(q.bridge))) this.roads.removeBridge(e.bridge!);
    this.state.nextBridgeId = Math.max(nextId, 1, ...this.list.map((b) => b.id + 1));
    if (this.list.length) this.sync(this.list);
  }
}
