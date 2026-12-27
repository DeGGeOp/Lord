import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { BRIDGE_STAGES, BRIDGE_WORK as K, type BridgeStage } from '../data/bridgeStages';
import { DAY } from '../data/daynight';
import { BRIDGES, BRIDGE_RULES as R, bridgeDef, type BridgeDef, type BridgeId } from '../data/bridges';
import { FORT_OWNER, FORT_RULES } from '../data/walls';
import type { ResourceId } from '../data/resources';
import { ROAD_ORDER, ROAD_RULES, roadGrade, type RoadGradeId } from '../data/roads';
import { bridgeParts, pierSpots, shapeOf, type BridgeShape, type BridgeState, type P2, type Part } from '../entities/BridgeGeom';
import { nearestOnPoly, polyLengths, spline } from '../entities/Road';
import type { Deck, Terrain } from '../world/Terrain';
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
/** 지금 일하는 공사 (인부·장치 그림이 본다) */
export interface BridgeSite { id: number; st: BridgeStage; shape: BridgeShape; piece: Piece | null; deep: boolean }
export type BridgeStop = 'flood' | 'mats' | 'night' | 'wait';
export interface RoadCross { cross: Crossing; options: BridgeOption[]; pick: BridgeOption | null }
export interface CrossPlan {
  /** 물에 닿은 곳마다 하나 */
  crosses: RoadCross[];
  /** 다리 사이사이의 길 (놓을 점들과 미리보기) */
  segs: { ctrl: P2[]; plan: RoadPlan }[];
  ok: boolean; reason: string; length: number;
}

/**
 * 다리 놓기 (data/bridges). 상태는 GameState.bridges — 종류와 양쪽 다리머리만 적고 모양은 땅에서 다시 셈한다.
 * - 다리 바닥은 terrain.setDecks로 알린다 → 걷기·길찾기·클릭이 땅처럼 본다
 * - 길 그래프에는 다리 간선 하나로 들어간다 (RoadNetwork.addBridge) → 길을 따라 강 너머까지 이어진다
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
  /** 여울까지의 거리 (m) · 물 위에 다른 것이 있는가 (부두) */
  /** 자재를 쓴다 (모자라면 거짓) · 인부 수 · 일 빠르기 · 일하는 때 · 큰물 · 겨울 */
  take: (m: Materials) => boolean = () => true;
  crewCount: () => number = () => R.crew;
  speed: () => number = () => 1;
  working: () => boolean = () => true;
  flooded: () => boolean = () => false;
  winter: () => boolean = () => false;
  onDone: (b: BridgeState) => void = () => {};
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
      for (const b of near) this.shapes.set(b.id, shapeOf(terrain, b.kind, b.a, b.b));
      for (const b of near) this.piecesOf.delete(b.id);
      terrain.setDecks(this.decks());
      bus.emit('bridges:changed', { ids: near.map((b) => b.id) });
    });
  }

  get list(): BridgeState[] { return this.state.bridges; }
  get(id: number) { return this.list.find((b) => b.id === id); }
  shape(id: number) { return this.shapes.get(id); }
  /** 다 지었는가 */
  done(b: BridgeState) { return b.stage === undefined; }
  /** 건널 수 있는 바닥 (짓는 중인 다리는 빠진다) */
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
  option(c: Crossing, d: BridgeDef, grade?: RoadGradeId): BridgeOption {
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
      || (!this.unlocked(d.tech) ? `해금 안 됨 — '${this.techName(d.tech!)}' 연구` : '')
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
    return S ? this.stagesFor(bridgeDef(b.kind), S.len, S.arches || S.piers.length, S.depth) : [];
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
  /** 지금 단계에 들어온 조각 수 */
  placed(b: BridgeState): number { return this.done(b) ? 0 : Math.floor((b.work ?? 0) * (this.pieces(b.id)?.list[b.stage!].length ?? 0) + 1e-6); }
  /** 이 자리에 디딜 바닥이 깔렸는가 (s = 다리 좌표) */
  floored(b: BridgeState, s: number): boolean {
    if (this.done(b)) return true;
    const L = BRIDGE_STAGES[b.kind], at = L.findIndex((q) => q.deck);
    if (at < 0 || b.stage! < at) return false;
    if (b.stage! > at) return true;
    const list = this.pieces(b.id)!.list[at], k = this.placed(b);
    return k > 0 && s < list[k - 1].s - 0.2;
  }

  /** 할 일이 없는 단계를 넘긴다 */
  private skip(b: BridgeState) { const L = this.stages(b); while (b.stage! < L.length - 1 && L[b.stage!].skip) b.stage!++; }
  /** 공사 형편 (표시·시험) */
  status(b: BridgeState): { name: string; total: number; placed: number; of: number; stop: BridgeStop | null; lack: Materials | null } {
    const L = this.stages(b), all = L.reduce((t, q) => t + q.labor, 0) || 1;
    if (this.done(b)) return { name: '', total: 1, placed: 0, of: 0, stop: null, lack: null };
    const q = L[b.stage!], total = (L.slice(0, b.stage).reduce((t, x) => t + x.labor, 0) + q.labor * (b.work ?? 0)) / all, lack = this.stalled.get(b.id)?.lack ?? null;
    const stop = this.floodStop(b) ? 'flood' : lack ? 'mats' : !this.working() ? 'night' : this.sites.some((s) => s.id === b.id) ? null : 'wait';
    return { name: q.st.name, total, placed: this.placed(b), of: this.pieces(b.id)?.list[b.stage!].length ?? 0, stop, lack };
  }
  /** 큰물로 물일이 멈췄는가 */
  floodStop(b: BridgeState) { return !this.done(b) && BRIDGE_STAGES[b.kind][b.stage!].at === 'water' && this.flooded(); }

  update(dt: number) {
    this.clock += dt;
    this.sites = [];
    if (!this.working()) return;
    const todo = this.list.filter((b) => !this.done(b) && !this.floodStop(b) && this.supply(b)).slice(0, K.sites);
    if (!todo.length) return;
    // 인부를 공사마다 똑같이 나눈다. 품은 인일이고 하루 일은 성벽 공사와 같은 시간 동안 한다
    const day = DAY.length * (FORT_RULES.workTo - FORT_RULES.workFrom), power = (this.crewCount() * this.speed() * (this.winter() ? K.winter : 1) * dt) / day / todo.length;
    for (const b of todo) {
      const L = this.stages(b), q = L[b.stage!], S = this.shapes.get(b.id)!;
      b.work = (b.work ?? 0) + power / Math.max(0.05, q.labor);
      const list = this.pieces(b.id)!.list[b.stage!];
      this.sites.push({ id: b.id, st: q.st, shape: S, piece: list[Math.min(list.length - 1, Math.floor(b.work * list.length))] ?? null, deep: S.depth > K.wade });
      if (b.work < 1) continue;
      b.stage!++; b.work = 0; delete b.paid;
      if (b.stage! < L.length) { this.skip(b); this.bus.emit('bridge:stage', { id: b.id }); continue; }
      this.finish(b.id);
    }
  }
  /** 이 단계의 자재를 쓴다 */
  private supply(b: BridgeState): boolean {
    if (b.paid) return true;
    const w = this.stalled.get(b.id);
    if (w && this.clock < w.at) return false;
    const mats = this.stages(b)[b.stage!].mats;
    if (Object.keys(mats).length && !this.take(mats)) { this.stalled.set(b.id, { lack: mats, at: this.clock + K.retry }); return false; }
    this.stalled.delete(b.id);
    b.paid = true;
    return true;
  }
  /** 다 지었다: 이제 건널 수 있다 (시험·디버그는 바로 부른다) */
  finish(id: number) {
    const b = this.get(id);
    if (!b || this.done(b)) return;
    delete b.stage; delete b.work; delete b.paid;
    this.stalled.delete(id);
    this.sync([b]);
    this.piecesOf.delete(id);
    this.onDone(b);
  }

  // ── 놓기·허물기 (FactionController가 부른다) ──────────

  /** 다리 공사를 시작한다. 만든 번호 — 못 놓으면 -1 */
  build(kind: BridgeId, a: P2, b: P2, join = true): number {
    const d = bridgeDef(kind), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!this.unlocked(d.tech) || len < 1 || this.overlaps(a, b, d.width / 2)) return -1;
    const id = this.state.nextBridgeId++;
    const e = this.roads.addBridge(id, a, b, d.grade, d.width);
    const st: BridgeState = { id, kind, a: e.pts[0], b: e.pts[e.pts.length - 1], stage: 0, work: 0 };
    this.list.push(st);
    this.sync([st]);
    this.skip(st);
    if (join) this.join(id);
    return id;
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
  /** 허문다 (자재 일부를 되찾는다) */
  remove(id: number): boolean {
    const b = this.get(id);
    if (!b) return false;
    // 짓다 만 다리는 지금까지 쓴 자재에서
    const mats: Materials = {};
    this.stages(b).forEach((q, i) => { if (this.done(b) || i < b.stage! || (i === b.stage && b.paid)) for (const [r, v] of Object.entries(q.mats) as [ResourceId, number][]) mats[r] = (mats[r] ?? 0) + v; });
    for (const r of Object.keys(mats) as ResourceId[]) mats[r] = Math.floor(mats[r]! * R.refund);
    this.refund(mats, b.a[0], b.a[1]);
    this.state.bridges = this.list.filter((x) => x.id !== id);
    this.shapes.delete(id); this.stalled.delete(id); this.piecesOf.delete(id);
    this.roads.removeBridge(id);
    this.sync([b]);
    return true;
  }

  /** 모양과 바닥을 다시 (changed = 바뀐 다리) */
  private sync(changed: BridgeState[]) {
    for (const b of changed) if (this.get(b.id)) { this.shapes.set(b.id, shapeOf(this.terrain, b.kind, b.a, b.b)); this.piecesOf.delete(b.id); }
    const decks = this.decks();
    this.terrain.setDecks(decks);
    this.onDecks(decks, changed.map(({ a, b }) => ({ x0: Math.min(a[0], b[0]) - 4, z0: Math.min(a[1], b[1]) - 4, x1: Math.max(a[0], b[0]) + 4, z1: Math.max(a[1], b[1]) + 4 })));
    this.bus.emit('bridges:changed', { ids: changed.map((b) => b.id) });
  }

  /** 새 세상 (길은 부르는 쪽이 지운다) */
  clear() { const was = this.list; this.state.bridges = []; this.shapes.clear(); this.stalled.clear(); this.piecesOf.clear(); this.sites = []; if (was.length) this.sync(was); }
  /** 불러온 뒤 (길을 먼저 불러온다): 길 그래프에 없는 다리, 다리가 없는 다리 간선은 버린다 */
  load(list: BridgeState[], nextId: number) {
    this.clear();
    this.state.bridges = list.filter((b) => this.roads.bridgeEdge(b.id)).map((b) => ({ ...b }));
    for (const e of this.roads.roads.edges.filter((q) => q.bridge !== undefined && !this.get(q.bridge))) this.roads.removeBridge(e.bridge!);
    this.state.nextBridgeId = Math.max(nextId, 1, ...this.list.map((b) => b.id + 1));
    if (this.list.length) this.sync(this.list);
  }
}
