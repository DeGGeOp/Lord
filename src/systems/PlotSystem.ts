import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { PLOT_RULES, plotType, wallRank, type PlotTypeId } from '../data/plots';
import { roadGrade } from '../data/roads';
import type { BuildingState } from '../entities/Building';
import { localToWorld } from '../entities/BuildingLayout';
import { bboxOf, centroid, closestOnSeg, narrowestAt, offsetPoly, pointInPoly, polyInside, polysOverlap, samplesIn, segPoint, segsCross, selfCrossAt, type Box } from '../core/geom';
import { buildPoly, emptyWall, isLegacyShape, migratePlots, polyArea, quadConcave, type P2, type PlotEdge, type PlotState } from '../entities/Plot';
import { nearestOnPoly, pointAt, type RoadEdge } from '../entities/Road';
import type { Footprint, Occupancy } from './Occupancy';
import type { RoadNetwork } from './RoadNetwork';
import type { Terrain } from '../world/Terrain';

export interface PlotEval { ok: boolean; reason: string; area: number; /** 문제 위치 (빨간 표시) */ at?: P2   /** 덧붙임 (계단식 논밭: 단 수·돌) */
  note?: string;
}
/** 그리기 스냅: 붙은 대상 */
export type SnapKind = 'none' | 'start' | 'vertex' | 'edge' | 'road';
/** 길 가장자리 위의 점 (길 간선·거리·쪽) */
export interface RoadMark { edge: number; s: number; side: number }
export interface DrawSnap { x: number; z: number; kind: SnapKind; road?: RoadMark }
/** 부지 모양: 꼭짓점·변 + 풀어 낸 꺾은선 */
export interface PlotShape { verts: P2[]; edges: PlotEdge[]; poly: P2[]; frontN: number }
export interface PlotDraft extends PlotShape, PlotEval {}

/** 건물을 놓을 수 있는가 (부지 규칙) */
export interface PlotFit {
  ok: boolean;
  reason: string;
  /** 들어갈 부지 */
  plot?: PlotState;
  /** 부지 없이 놓은 생산 건물: 자동으로 만들 부지 */
  auto?: PlotShape;
  /** 자동 부지 종류 (기본 생산 부지, 서당·연무장은 공공 부지 — def.autoPlot) */
  autoType?: PlotTypeId;
}

/** 편집 핸들: 꼭짓점(v). (m = 변 가운데 — 지금은 쓰지 않음, dragged는 받아 준다) */
export interface PlotHandle { kind: 'v' | 'm'; i: number; x: number; z: number }

export const shapeOf = (verts: P2[], edges: PlotEdge[]): PlotShape => ({ verts, edges, ...buildPoly(verts, edges) });
const lines = (n: number) => Array.from({ length: n }, () => ({ k: 'line' }) as PlotEdge);

/**
 * 건축 부지 — 꼭짓점과 곧은·곡선·길 따르는 변으로 된 다각형.
 * - 길을 따라 그리기: 정면은 길 곡선 그대로, 옆 변은 길과 직각, 뒷변은 정면을 깊이만큼 띄운 완만한 곡선 → 길이 휘면 부채꼴·사다리꼴
 * - 자동 분할선도 길과 직각이라 곡선 길에서는 필지마다 모양이 조금씩 다르다
 * - 꼭짓점·변 가운데를 끌어 고치고, 점을 찍어 자유롭게 그릴 수도 있다 (한 변은 길에 닿아야 함)
 * - 판정은 모두 다각형: 자기 교차·최소 폭·넓이(신발끈)·다른 부지·건물·길·물
 */
const NONE: readonly BuildingState[] = [];

export class PlotSystem {
  private boxes = new WeakMap<P2[], Box>();
  private linkCache = new Map<number, { ver: number; poly: P2[]; on: boolean }>();

  constructor(private state: GameState, private terrain: Terrain, private occ: Occupancy, private net: RoadNetwork, private bus: EventBus) {}

  get plots() { return this.state.plots; }
  plot(id: number | undefined) { return this.state.plot(id); }
  /** 부지 안의 건물 (목록 순서). 표는 건물이 서거나 헐릴 때, 그리고 틱마다 한 번(tidy) 다시 만든다 — 돌려준 배열은 고치지 말 것 */
  buildingsIn(id: number): readonly BuildingState[] {
    const bs = this.state.buildings;
    if (this.inList !== bs || this.inLen !== bs.length) {
      this.inPlot.clear();
      for (const b of bs) { if (b.plot === undefined) continue; const l = this.inPlot.get(b.plot); if (l) l.push(b); else this.inPlot.set(b.plot, [b]); }
      this.inList = bs; this.inLen = bs.length;
    }
    return this.inPlot.get(id) ?? NONE;
  }
  private inPlot = new Map<number, BuildingState[]>();
  private inList: BuildingState[] | null = null;
  private inLen = 0;
  /** 건물의 부지가 바뀌었다 (b.plot을 고친 곳에서) → 표를 다시 */
  tidy() { this.inList = null; }

  box(p: P2[]) {
    let b = this.boxes.get(p);
    if (!b) this.boxes.set(p, (b = bboxOf(p)));
    return b;
  }

  /** 이 점이 든 부지 */
  plotAt(x: number, z: number): PlotState | undefined {
    for (const p of this.plots) {
      const b = this.box(p.poly);
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      if (pointInPoly(x, z, p.poly)) return p;
    }
    return undefined;
  }

  /** 상자와 겹치는 부지 (길 계획 검사) */
  plotsNear(b: Box): PlotState[] {
    return this.plots.filter((p) => { const q = this.box(p.poly); return q.x0 <= b.x1 && q.x1 >= b.x0 && q.z0 <= b.z1 && q.z1 >= b.z0; });
  }

  private changed(id: number) {
    this.linkCache.delete(id);
    this.bus.emit('plots:changed', { id });
  }

  // ── 그리기 ──────────────────────────

  /** 길 간선의 s 지점과 side 쪽 법선 */
  private normalAt(pts: P2[], acc: number[], s: number, side: number) {
    const L = acc[acc.length - 1];
    const p = pointAt(pts, acc, s);
    const a = pointAt(pts, acc, Math.max(0, s - 0.5)), b = pointAt(pts, acc, Math.min(L, s + 0.5));
    let tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    return { x: p.x, z: p.z, nx: -tz * side, nz: tx * side };
  }

  /** 길 간선 [s0, s1]을 side 쪽으로 길 폭/2 + frontGap 띄운 정면 꺾은선 */
  frontLine(edgeId: number, s0: number, s1: number, side: number): P2[] | null {
    const e = this.net.edge(edgeId);
    if (!e) return null;
    const acc = this.net.lengths(e);
    const off = roadGrade(e.grade).width / 2 + PLOT_RULES.frontGap;
    const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / PLOT_RULES.sampleStep));
    const out: P2[] = [];
    for (let i = 0; i <= n; i++) {
      const q = this.normalAt(e.pts, acc, s0 + ((s1 - s0) * i) / n, side);
      out.push([q.x + q.nx * off, q.z + q.nz * off]);
    }
    return out;
  }

  /** 길 간선 하나를 따라 s 구간, side 쪽(+1: 진행 방향 왼쪽)으로 depth만큼 */
  shape(edgeId: number, sA: number, sB: number, side: number, depth: number): PlotShape | null {
    const e = this.net.edge(edgeId);
    if (!e) return null;
    const acc = this.net.lengths(e), L = acc[acc.length - 1];
    const lo = Math.max(0, Math.min(sA, sB)), hi = Math.min(L, Math.max(sA, sB));
    if (hi - lo < 0.5) return null;
    const front = this.frontLine(edgeId, lo, hi, side)!;
    const off = roadGrade(e.grade).width / 2 + PLOT_RULES.frontGap;
    // 옆 변: 양 끝에서 길과 직각 / 뒷변: 가운데의 직각 점을 지나는 2차 곡선
    const back = (s: number): P2 => { const q = this.normalAt(e.pts, acc, s, side); return [q.x + q.nx * (off + depth), q.z + q.nz * (off + depth)]; };
    const bLo = back(lo), bHi = back(hi), bMid = back((lo + hi) / 2);
    const c: P2 = [2 * bMid[0] - (bLo[0] + bHi[0]) / 2, 2 * bMid[1] - (bLo[1] + bHi[1]) / 2];
    const straight = Math.hypot(c[0] - (bLo[0] + bHi[0]) / 2, c[1] - (bLo[1] + bHi[1]) / 2) < 0.2;
    const verts: P2[] = [front[0], front[front.length - 1], bHi, bLo];
    const edges: PlotEdge[] = [{ k: 'road', road: edgeId, s0: lo, s1: hi, side, pts: front }, { k: 'line' }, straight ? { k: 'line' } : { k: 'curve', c }, { k: 'line' }];
    return shapeOf(verts, edges);
  }

  /** 미리보기: (자동 분할이면 여러 개) 부지 후보와 판정 — 분할선은 길과 직각 */
  drafts(edgeId: number, sA: number, sB: number, side: number, depth: number, type: PlotTypeId, split: number | null): PlotDraft[] {
    const lo = Math.min(sA, sB), hi = Math.max(sA, sB);
    const k = split ? Math.max(1, Math.round((hi - lo) / split)) : 1;
    const out: PlotDraft[] = [];
    for (let i = 0; i < k; i++) {
      const sh = this.shape(edgeId, lo + ((hi - lo) * i) / k, lo + ((hi - lo) * (i + 1)) / k, side, depth);
      if (!sh) continue;
      const ev = this.evaluate(sh.poly, type);
      // 안쪽으로 굽은 길: 직각 옆 변끼리 만나면 이웃 필지와 겹친다
      const prev = out[out.length - 1];
      if (ev.ok && prev && polysOverlap(offsetPoly(sh.poly, -PLOT_RULES.touchTol), prev.poly)) { ev.ok = false; ev.reason = '이웃 필지와 겹침 (깊이를 줄이세요)'; }
      out.push({ ...sh, ...ev });
    }
    return out;
  }

  /** 부지 자리 검사 (다각형) — 실패하면 문제 위치(at)도 */
  /** 지역에 따른 최소 넓이 배율 (data/regionTraits — main) */
  minMul: (type: PlotTypeId) => number = () => 1;
  minArea(type: PlotTypeId) { return Math.round(plotType(type).minArea * this.minMul(type)); }

  /** 논·밭의 비탈 검사 (main: EarthworkSystem) — 안 되는 까닭 / 덧붙임 (계단 몇 단·돌) */
  slopeCheck: (poly: P2[], type: PlotTypeId) => { why?: string; note?: string } = () => ({});
  /** 계단식으로 만든 부지 (모양·종류를 못 바꾼다) */
  locked: (id: number) => boolean = () => false;
  /** 새 부지 (main: 가파른 논·밭이면 돌단 공사를 연다) */
  onCreate: (p: PlotState) => void = () => {};

  evaluate(poly: P2[], type: PlotTypeId, opts: { ignore?: number; allow?: Set<number> } = {}): PlotEval {
    const area = polyArea(poly);
    const t = this.terrain;
    let at: P2 | undefined;
    const why = (): string => {
      if (poly.length < 3 || area < 1) return '너무 작음';
      const x = selfCrossAt(poly);
      if (x) { at = x; return '변이 서로 꼬임'; }
      const W = PLOT_RULES.minWidth;
      const nw = narrowestAt(poly, 1, W * 2);
      if (nw.w < W) { at = [(nw.a[0] + nw.b[0]) / 2, (nw.a[1] + nw.b[1]) / 2]; return `너무 좁은 곳이 있음 (${W}m 이상)`; }
      for (const q of poly) if (!t.inBounds(q[0], q[1], 2)) { at = q; return '맵 밖'; }
      for (const q of samplesIn(poly, PLOT_RULES.sampleStep * 2)) {
        if (!t.inBounds(q[0], q[1], 2)) { at = q; return '맵 밖'; }
        if (t.isWater(q[0], q[1])) { at = q; return '물이 있음'; }
      }
      // 이웃 부지와 변을 맞댄 것은 겹침이 아니다 → 살짝 줄여서 본다
      const bb = bboxOf(poly), shrunk = offsetPoly(poly, -PLOT_RULES.touchTol);
      for (const q of this.plots) if (q.id !== opts.ignore && polysOverlap(shrunk, q.poly, bb, this.box(q.poly))) { at = overlapAt(shrunk, q.poly); return '다른 부지와 겹침'; }
      for (const sh of this.occ.index.query(bb, ['core'])) {
        if (opts.allow?.has(sh.owner)) continue;
        if (polysOverlap(poly, sh.pts, bb, sh.box)) { at = overlapAt(poly, sh.pts); return '건물과 겹침'; }
      }
      if (this.occ.firstHit(poly, ['road'])) {
        let bd = Infinity;
        for (const q of poly) { const r = this.net.nearest(q[0], q[1], 3); if (r && r.d < bd) { bd = r.d; at = q; } }
        return '길과 겹침';
      }
      const min = this.minArea(type);
      if (area < min) { at = centroid(poly); return `넓이 부족 (${min}㎡ 이상)`; }
      if (opts.ignore != null && this.locked(opts.ignore)) return '계단식 논밭은 모양을 고칠 수 없음';
      const sl = this.slopeCheck(poly, type);
      if (sl.why) { at = centroid(poly); return sl.why; }
      note = sl.note;
      return '';
    };
    let note: string | undefined;
    const reason = why();
    return { ok: !reason, reason, area, at: reason ? at : undefined, note };
  }

  create(type: PlotTypeId, shape: PlotShape, auto = false): PlotState {
    const p: PlotState = {
      id: this.state.nextPlotId++, type, verts: shape.verts, edges: shape.edges, poly: shape.poly, frontN: shape.frontN,
      area: polyArea(shape.poly), wall: emptyWall(), auto: auto || undefined,
    };
    this.plots.push(p);
    this.onCreate(p);
    this.changed(p.id);
    return p;
  }

  /** 지우기 (건물이 있으면 못 지움) — 실패하면 이유 */
  remove(id: number): string | null {
    if (this.buildingsIn(id).length) return '건물을 먼저 허물어야 함';
    this.state.plots = this.plots.filter((p) => p.id !== id);
    this.changed(id);
    return null;
  }

  /** 종류가 될 수 있는가 (넓이·담장·건물) */
  canBe(p: PlotState, type: PlotTypeId): string | null {
    const t = plotType(type);
    if (p.area < this.minArea(type)) return `넓이 부족 (${this.minArea(type)}㎡ 이상)`;
    if (this.locked(p.id)) { if (!t.field || type === 'hwajeon') return '계단식 논밭 — 논이나 밭으로만'; } else if (t.field && type !== p.type) { const w = this.slopeCheck(p.poly, type).why; if (w) return w; }
    if (wallRank(p.wall.type) < wallRank(t.minWall)) return '담장 등급이 모자람';
    for (const b of this.buildingsIn(p.id)) {
      if (!this.allowedOf(b.defId)?.includes(type)) return '지을 수 없는 건물이 있음';
    }
    return null;
  }
  /** main이 레지스트리에 잇는다 */
  allowedOf: (defId: string) => PlotTypeId[] | undefined = () => undefined;

  setType(id: number, type: PlotTypeId): string | null {
    const p = this.plot(id);
    if (!p) return '부지 없음';
    const why = this.canBe(p, type);
    if (why) return why;
    p.type = type;
    p.auto = undefined;
    this.changed(id);
    return null;
  }

  /** 길에 닿았는가: 경계(1m 간격) 어디든 길 가장자리에서 frontGap + touchRoad 안 */
  /** 닿은 길이 마을까지 이어졌는가 · 그 판 번호 (systems/RoadLink — main이 잇는다) */
  joined: (edge: number) => boolean = () => true;
  linkVer: () => number = () => this.net.version;
  /** 길에 닿기는 하는가 (이어졌는지는 보지 않는다) */
  touches(p: PlotState) { return !!this.touchesRoad(p.poly); }
  connected(p: PlotState): boolean {
    const c = this.linkCache.get(p.id);
    if (c && c.ver === this.linkVer() && c.poly === p.poly) return c.on;
    const e = this.touchesRoad(p.poly), on = !!e && this.joined(e.id);
    this.linkCache.set(p.id, { ver: this.linkVer(), poly: p.poly, on });
    return on;
  }

  /** 꺾은선(닫힘)의 어느 점이 길 가장자리에 닿는가 */
  private touchesRoad(poly: P2[], from = 0, to = poly.length): RoadEdge | null {
    const reach = PLOT_RULES.frontGap + PLOT_RULES.touchRoad;
    for (let i = from; i < to; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let j = 0; j <= k; j++) {
        const r = this.net.nearest(a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k, reach); if (r) return r.edge;
      }
    }
    return null;
  }

  /** 길 쪽(정면) 방향 — 건물 입구 기본 방향 */
  frontDir(p: PlotState): [number, number] {
    let fx = 0, fz = 0, cx = 0, cz = 0;
    for (let i = 0; i < p.frontN; i++) { fx += p.poly[i][0]; fz += p.poly[i][1]; }
    for (const [x, z] of p.poly) { cx += x; cz += z; }
    fx /= p.frontN; fz /= p.frontN; cx /= p.poly.length; cz /= p.poly.length;
    const l = Math.hypot(fx - cx, fz - cz) || 1;
    return [(fx - cx) / l, (fz - cz) / l];
  }

  // ── 고치기 ──────────────────────────

  /** 편집 핸들: 꼭짓점 4개 (구형 부지 — 꼭짓점 4개가 아니거나 오목 — 는 없음) */
  handles(p: { verts: P2[]; edges: PlotEdge[] }): PlotHandle[] {
    if (isLegacyShape(p)) return [];
    return p.verts.map(([x, z], i) => ({ kind: 'v' as const, i, x, z }));
  }

  /** (x, z)에서 가장 가까운 핸들 (handlePick 안) */
  handleAt(p: PlotState, x: number, z: number): PlotHandle | null {
    let best: PlotHandle | null = null, bd = PLOT_RULES.handlePick;
    for (const h of this.handles(p)) {
      const d = Math.hypot(h.x - x, h.z - z) - (h.kind === 'v' ? 0.2 : 0);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  /**
   * 핸들을 (x, z)로 끈 모양 (적용 전 후보).
   * - 꼭짓점: 길 변의 양 끝은 길을 따라 미끄러진다(정면을 다시 계산), 나머지는 자유
   * - 변 가운데: 그 점을 지나는 2차 곡선 (조절점 = 2m − (a+b)/2), 거의 곧으면 곧은 변
   */
  dragged(p: { verts: P2[]; edges: PlotEdge[] }, h: PlotHandle, x: number, z: number): PlotShape {
    const verts = p.verts.map((v) => [v[0], v[1]] as P2);
    const edges = p.edges.map((e) => ({ ...e })) as PlotEdge[];
    const n = verts.length;
    if (h.kind === 'v') {
      const i = h.i;
      const ip = (i + n - 1) % n;
      const ei = edges[i].k === 'road' ? i : edges[ip].k === 'road' ? ip : -1;
      const e = ei >= 0 ? edges[ei] : null;
      const re = e && e.k === 'road' ? this.net.edge(e.road) : undefined;
      if (e && e.k === 'road' && re) {
        // 길을 따라 미끄러짐: 끝점(i가 변의 시작이면 s0, 끝이면 s1)
        const s = nearestOnPoly(re.pts, x, z).s;
        const asc = e.s1 >= e.s0;
        if (ei === i) e.s0 = s; else e.s1 = s;
        if ((e.s1 - e.s0) * (asc ? 1 : -1) < PLOT_RULES.minFront) return shapeOf(p.verts, p.edges);
        e.pts = this.frontLine(e.road, e.s0, e.s1, e.side)!;
        verts[ei] = e.pts[0];
        verts[(ei + 1) % n] = e.pts[e.pts.length - 1];
      } else {
        // 길이 없어진(고정) 길 변은 끌면 곧은 변이 된다
        if (edges[ip].k === 'road') edges[ip] = { k: 'line' };
        if (edges[i].k === 'road') edges[i] = { k: 'line' };
        verts[i] = [x, z];
      }
    } else {
      const a = verts[h.i], b = verts[(h.i + 1) % n];
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      edges[h.i] = Math.hypot(x - mx, z - mz) < 0.3 ? { k: 'line' } : { k: 'curve', c: [2 * x - mx, 2 * z - mz] };
    }
    return shapeOf(verts, edges);
  }

  /** 고친 모양 검사: 자리 + 길에 닿음 + 안의 건물이 그대로 들어가는가 + 담장 등급 넓이 */
  evaluateEdit(p: PlotState, sh: PlotShape): PlotEval {
    const bs = this.buildingsIn(p.id);
    const ev = this.evaluate(sh.poly, p.type, { ignore: p.id, allow: new Set(bs.map((b) => b.uid)) });
    if (!ev.ok) return ev;
    if (!p.auto && p.type !== 'hwajeon' && !this.touchesRoad(sh.poly)) return { ...ev, ok: false, reason: '길에 닿아야 함' };
    // 사각 부지는 볼록해야 (변을 곧게 본 기준)
    if (sh.verts.length === 4) {
      const k = quadConcave(sh.verts);
      if (k !== -1) return { ...ev, ok: false, reason: k >= 0 ? '오목한 사각형은 안 됨' : '변이 서로 꼬임', at: k >= 0 ? sh.verts[k] : centroid(sh.verts) };
    }
    for (const b of bs) {
      const fp = this.occ.footprintOf(b.uid);
      if (fp && !(fp.core.every((c) => polyInside(c, sh.poly, PLOT_RULES.buildMargin)) && polyInside(fp.eave, sh.poly))) return { ...ev, ok: false, reason: '안의 건물이 경계 밖으로 나감', at: centroid(fp.core[0]) };
    }
    return ev;
  }

  /** 모양 바꾸기 (검사는 부르는 쪽) */
  setShape(id: number, sh: PlotShape) {
    const p = this.plot(id);
    if (!p) return;
    p.verts = sh.verts; p.edges = sh.edges; p.poly = sh.poly; p.frontN = sh.frontN;
    p.area = polyArea(sh.poly);
    this.changed(id);
  }

  // ── 클릭 꼭짓점 그리기 ──────────────

  /** 길 간선 s 지점의 side 쪽 가장자리(길 폭/2 + frontGap) 점 */
  roadPoint(edgeId: number, s: number, side: number): P2 | null {
    const e = this.net.edge(edgeId);
    if (!e) return null;
    const q = this.normalAt(e.pts, this.net.lengths(e), s, side);
    const off = roadGrade(e.grade).width / 2 + PLOT_RULES.frontGap;
    return [q.x + q.nx * off, q.z + q.nz * off];
  }

  /** 길 간선 s 지점의 진행 방향 (단위) */
  roadDir(edgeId: number, s: number): P2 | null {
    const e = this.net.edge(edgeId);
    if (!e) return null;
    const q = this.normalAt(e.pts, this.net.lengths(e), s, 1);
    return [q.nz, -q.nx];
  }

  /**
   * 그리기 스냅 (반경 r, m). 우선순위: 이웃 부지 꼭짓점 → 이웃 부지 변 → 길 가장자리. (시작점은 도구가 먼저 본다)
   * ignore: 고치는 중인 부지 (자기 자신에는 붙지 않는다)
   */
  snap(x: number, z: number, r: number, ignore?: number): DrawSnap {
    const near = this.plotsNear({ x0: x - r, z0: z - r, x1: x + r, z1: z + r }).filter((p) => p.id !== ignore);
    let best: DrawSnap | null = null, bd = r;
    for (const p of near) for (const v of p.poly) {
      // 꼭짓점: 사용자 꼭짓점 + 곡선·길 변의 끝 (poly 점 전부를 쓰되 꼭짓점을 조금 우대)
      const d = Math.hypot(v[0] - x, v[1] - z) - (p.verts.includes(v) ? 0.05 : 0);
      if (d < bd) { bd = d; best = { x: v[0], z: v[1], kind: 'vertex' }; }
    }
    if (best) return best;
    bd = r;
    for (const p of near) {
      const n = p.poly.length;
      for (let i = 0; i < n; i++) {
        const c = closestOnSeg([x, z], p.poly[i], p.poly[(i + 1) % n]);
        if (c.d < bd) { bd = c.d; best = { x: c.pt[0], z: c.pt[1], kind: 'edge' }; }
      }
    }
    if (best) return best;
    const rn = this.net.nearest(x, z, PLOT_RULES.frontGap + r);
    if (rn) {
      const e = rn.edge, acc = this.net.lengths(e);
      const q = this.normalAt(e.pts, acc, rn.s, 1);
      const side = (x - q.x) * q.nx + (z - q.z) * q.nz >= 0 ? 1 : -1;
      const pt = this.roadPoint(e.id, rn.s, side)!;
      if (Math.hypot(pt[0] - x, pt[1] - z) < r) return { x: pt[0], z: pt[1], kind: 'road', road: { edge: e.id, s: rn.s, side } };
    }
    return { x, z, kind: 'none' };
  }

  /** 두 길 표시를 길 곡선으로 이을 수 있는가 (같은 간선·같은 쪽) → 길 변 */
  followEdge(a: RoadMark | null | undefined, b: RoadMark | null | undefined): PlotEdge | null {
    if (!a || !b || a.edge !== b.edge || a.side !== b.side) return null;
    if (Math.abs(b.s - a.s) < PLOT_RULES.draw.followMin) return null;
    const pts = this.frontLine(a.edge, a.s, b.s, a.side);
    return pts ? { k: 'road', road: a.edge, s0: a.s, s1: b.s, side: a.side, pts } : null;
  }

  /** 미리보기 꺾은선: 점 i → i+1 (길 맞춤이면 길 곡선) */
  segPts(a: P2, b: P2, e: PlotEdge | null): P2[] {
    return e && e.k === 'road' ? [a, ...e.pts.slice(1, -1), b] : [a, b];
  }

  /**
   * 찍은 점들 (+ 길 표시, 길 맞춤) → 부지 모양. 길에 닿은 변을 정면(0번째 변)으로 돌린다 (길 변이 있으면 가장 긴 길 변).
   * 어느 변도 길에 닿지 않으면 shape = null + 까닭
   */
  drawShape(pts: P2[], marks: (RoadMark | null)[] = [], follow = false, free = false): { shape: PlotShape | null; reason: string } {
    if (pts.length < 3) return { shape: null, reason: '점을 3개 이상 찍으세요' };
    const n = pts.length;
    const edges: PlotEdge[] = pts.map((_, i) => (follow ? this.followEdge(marks[i], marks[(i + 1) % n]) : null) ?? { k: 'line' });
    const sh = this.orient(pts.map((q) => [q[0], q[1]] as P2), edges, free);
    return sh ? { shape: sh, reason: '' } : { shape: null, reason: '한 변은 길에 닿아야 함' };
  }

  /**
   * 꼭짓점 4개 → 사각 부지. 찍은 순서가 꼬였으면(X자) 꼬이지 않는 순서로 다시 정렬한다 (찍은 순서가 괜찮으면 그대로).
   * 정렬한 뒤 이웃한 두 점이 같은 길 가장자리면 곡선 길 맞춤 변. 오목하면(변을 곧게 본 기준) shape는 있되 까닭·자리.
   */
  quadShape(pts: P2[], marks: (RoadMark | null)[] = [], follow = false, free = false): { shape: PlotShape | null; reason: string; at?: P2 } {
    if (pts.length !== PLOT_RULES.draw.quadVerts) return { shape: null, reason: `점을 ${PLOT_RULES.draw.quadVerts}개 찍으세요` };
    const orders = [[0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3]];
    const crossed = (o: number[]) => segsCross(pts[o[0]], pts[o[1]], pts[o[2]], pts[o[3]]) || segsCross(pts[o[1]], pts[o[2]], pts[o[3]], pts[o[0]]);
    const o = orders.find((x) => !crossed(x)) ?? orders[0];
    const r = this.drawShape(o.map((i) => pts[i]), o.map((i) => marks[i] ?? null), follow, free);
    if (!r.shape) return r;
    const k = quadConcave(r.shape.verts);
    if (k >= 0) return { shape: r.shape, reason: '오목한 사각형은 안 됨', at: r.shape.verts[k] };
    if (k === -2) return { shape: r.shape, reason: '변이 서로 꼬임', at: centroid(r.shape.verts) };
    return r;
  }

  /** 정면 고르기: 가장 긴 길 변, 없으면 길에 닿은 변 중 길에 가장 가까운 변을 0번째로 */
  private orient(verts: P2[], edges: PlotEdge[], free = false): PlotShape | null {
    const n = verts.length;
    let best = -1, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const e = edges[i];
      if (e.k === 'road' && e.road >= 0) { const d = -Math.abs(e.s1 - e.s0) - 1e3; if (d < bd) { bd = d; best = i; } }
    }
    if (best < 0) {
      for (let i = 0; i < n; i++) {
        const seg = buildPoly([verts[i], verts[(i + 1) % n]], [edges[i], { k: 'line' }]).poly;
        if (!this.touchesRoad([...seg, verts[(i + 1) % n]], 0, seg.length)) continue;
        const a = verts[i], b = verts[(i + 1) % n];
        const r = this.net.nearest((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 60);
        const d = r ? r.d : 60;
        if (d < bd) { bd = d; best = i; }
      }
    }
    if (best < 0) { if (!free) return null; best = 0; } // 산속 화전은 길에 닿지 않아도 된다
    return shapeOf([...verts.slice(best), ...verts.slice(0, best)], [...edges.slice(best), ...edges.slice(0, best)]);
  }

  /**
   * 길이 바뀜 (새 길·잘림·철거): 길을 따르는 변은 양 끝을 새 길에 다시 붙여 모양을 갱신한다.
   * 붙일 길이 없거나(길이 사라짐·다른 간선으로 갈라짐) 갱신한 모양이 판정에 걸리면 그 시점 모양으로 고정(road = -1).
   * 모양이 바뀐 부지 id를 돌려준다 (담장 다시 깔기).
   */
  roadsChanged(): number[] {
    const out: number[] = [];
    for (const p of this.plots) {
      const n = p.verts.length;
      let next: { verts: P2[]; edges: PlotEdge[] } | null = null;
      const freeze: number[] = [];
      p.edges.forEach((e, i) => {
        if (e.k !== 'road' || e.road < 0) return;
        const A = p.verts[i], B = p.verts[(i + 1) % n];
        const f = this.refit(e, A, B);
        if (!f) { freeze.push(i); return; }
        const same = f.pts.length === e.pts.length && f.pts.every((q, k) => Math.hypot(q[0] - e.pts[k][0], q[1] - e.pts[k][1]) < 0.01);
        if (same) { e.road = f.road; e.s0 = f.s0; e.s1 = f.s1; e.side = f.side; e.pts = f.pts; return; }
        next ??= { verts: p.verts.map((v) => [v[0], v[1]] as P2), edges: p.edges.map((x) => ({ ...x })) as PlotEdge[] };
        next.edges[i] = f;
        next.verts[i] = f.pts[0];
        next.verts[(i + 1) % n] = f.pts[f.pts.length - 1];
      });
      const fix = (k: number) => { const e = p.edges[k]; if (e.k === 'road') e.road = -1; };
      freeze.forEach(fix);
      const nx = next as { verts: P2[]; edges: PlotEdge[] } | null;
      if (nx) {
        const sh = shapeOf(nx.verts, nx.edges);
        if (this.evaluateEdit(p, sh).ok) { this.setShape(p.id, sh); out.push(p.id); continue; }
        // 갱신하면 안 맞음 → 길 변 모두 그 시점 모양으로 고정
        p.edges.forEach((_, k) => fix(k));
      }
      if (freeze.length || next) this.linkCache.delete(p.id);
    }
    return out;
  }

  /** 길 변 양 끝 A, B를 지금 길에 다시 붙인다 (원래 간선 우선, 같은 간선의 가장자리 refit 안) */
  private refit(e: Extract<PlotEdge, { k: 'road' }>, A: P2, B: P2): Extract<PlotEdge, { k: 'road' }> | null {
    const tol = PLOT_RULES.draw.refit;
    const cand = [...this.net.roads.edges].sort((x, y) => (x.id === e.road ? -1 : y.id === e.road ? 1 : 0));
    for (const R of cand) {
      const off = roadGrade(R.grade).width / 2 + PLOT_RULES.frontGap;
      const nA = nearestOnPoly(R.pts, A[0], A[1]), nB = nearestOnPoly(R.pts, B[0], B[1]);
      if (Math.abs(nA.d - off) > tol || Math.abs(nB.d - off) > tol) continue;
      if (Math.abs(nB.s - nA.s) < PLOT_RULES.draw.followMin) continue;
      for (const side of [e.side, -e.side]) {
        const pa = this.roadPoint(R.id, nA.s, side)!, pb = this.roadPoint(R.id, nB.s, side)!;
        if (Math.hypot(pa[0] - A[0], pa[1] - A[1]) > tol || Math.hypot(pb[0] - B[0], pb[1] - B[1]) > tol) continue;
        const pts = this.frontLine(R.id, nA.s, nB.s, side);
        if (pts) return { k: 'road', road: R.id, s0: nA.s, s1: nB.s, side, pts };
      }
    }
    return null;
  }

  // ── 건물 ────────────────────────────

  /** 대문 겸 사랑채 자리 검사 (main이 WallSystem.gateSpot으로 잇는다) — 안 되면 까닭 */
  gateCheck: ((p: PlotState, fp: Footprint) => string | null) | null = null;

  /** 이 자리에 이 건물을 놓을 수 있는가 (부지 규칙만 — 지형·겹침은 Occupancy). 다각형 판정 */
  fit(fp: Footprint, ignoreUid = -1): PlotFit {
    const allowed = fp.def.allowedPlots;
    const touch = this.plots.filter((p) => { const b = this.box(p.poly); return polysOverlap(fp.eave, p.poly, undefined, b) || fp.core.some((c) => polysOverlap(c, p.poly, undefined, b)); });
    if (!allowed?.length) {
      if (touch.length) return { ok: false, reason: '부지 안에는 지을 수 없음' };
      return { ok: true, reason: '' };
    }
    const names = allowed.map((a) => plotType(a).name).join('·');
    if (touch.length === 1) {
      const p = touch[0];
      if (!allowed.includes(p.type)) return { ok: false, reason: `${plotType(p.type).name}에는 못 지음 (${names})` };
      if (plotType(p.type).field) return { ok: false, reason: `${plotType(p.type).name}에는 건물을 못 지음` };
      // 몸채는 담장 두께만큼 안쪽, 처마는 부지 안
      const m = PLOT_RULES.buildMargin;
      if (!fp.core.every((c) => polyInside(c, p.poly, m)) || !polyInside(fp.eave, p.poly)) return { ok: false, reason: '부지 경계를 넘음' };
      // 대문 겸 사랑채: 대문간이 부지 문 — 앞면이 길에 닿은 부지 가장자리(담장 자리)에 붙어야 한다
      if (fp.layout.gate) {
        const why = this.gateCheck?.(p, fp) ?? null;
        return why ? { ok: false, reason: why } : { ok: true, reason: '', plot: p };
      }
      if (this.plots.some((q) => q !== p && polysOverlap(fp.clear, q.poly))) return { ok: false, reason: '출입구가 다른 부지로 막힘' };
      // 출입구 앞은 담장 자리(clearMargin)를 비워야 문에서 집까지 다닐 수 있다
      if (!polyInside(fp.clear, p.poly, PLOT_RULES.clearMargin)) return { ok: false, reason: '출입구 앞이 부지 경계(담장 자리)에 막힘' };
      return { ok: true, reason: '', plot: p };
    }
    if (touch.length > 1) return { ok: false, reason: '부지 경계를 넘음' };
    // 부지 밖: 공용 공간 건물(우물)은 그대로, 생산 건물은 자동 생산 부지
    if (fp.def.publicSpace) return { ok: true, reason: '' };
    const autoType: PlotTypeId | undefined = fp.def.autoPlot ?? (allowed.includes('work') ? 'work' : undefined);
    if (!autoType || !allowed.includes(autoType)) return { ok: false, reason: `${names} 안에만 지을 수 있음` };
    const auto = this.autoShape(fp);
    const ev = this.evaluate(auto.poly, autoType, { allow: new Set([ignoreUid]) });
    if (!ev.ok) return { ok: false, reason: `자동 ${plotType(autoType).name}: ${ev.reason}` };
    return { ok: true, reason: '', auto, autoType };
  }

  /**
   * 건물(몸채·처마·출입로)을 감싸는, 건물과 같은 각도로 돌린 사각 부지. 입구 쪽 변은 길이 가까우면(autoReach) 길까지 늘인다.
   * 0번째 변 = 입구 쪽 (정면)
   */
  autoShape(fp: Footprint): PlotShape {
    const L = fp.layout, m = PLOT_RULES.autoMargin;
    const [nx, nz] = L.entrance.n;
    const front = nz > 0.5 ? 'z1' : nz < -0.5 ? 'z0' : nx > 0.5 ? 'x1' : 'x0';
    // 로컬 좌표(건물 축)에서 범위를 잡는다
    const coreB = bboxOf([...L.core.flat(), ...L.eave]);
    const all = bboxOf([...L.core.flat(), ...L.eave, ...L.clearPoly]);
    const bb = { x0: all.x0 - m, z0: all.z0 - m, x1: all.x1 + m, z1: all.z1 + m };
    // 마당 여유 (def.plotYard — 서당 앞마당 등): 정면·옆·뒤로 더 넓힌다
    const Y = fp.def.plotYard;
    if (Y) {
      const fr = Y.front ?? 0, sd = Y.side ?? 0, bk = Y.back ?? 0;
      const ext: Record<string, number> = { x0: sd, x1: sd, z0: sd, z1: sd };
      const back = front[0] + (front.endsWith('1') ? '0' : '1');
      ext[front] = fr; ext[back] = bk;
      if (front[0] === 'x') { ext.z0 = sd; ext.z1 = sd; } else { ext.x0 = sd; ext.x1 = sd; }
      bb.x0 -= ext.x0; bb.z0 -= ext.z0; bb.x1 += ext.x1; bb.z1 += ext.z1;
    }
    const sgn = front.endsWith('1') ? 1 : -1;
    const base = coreB[front as keyof typeof coreB];
    const w = (x: number, z: number) => localToWorld(x, z, fp.x, fp.z, fp.rot);
    const [ox, oz] = w(0, 0), [dx, dz] = w(nx, nz);
    const ux = dx - ox, uz = dz - oz;
    const [mx, mz] = front[0] === 'z' ? w(L.entrance.p[0], base) : w(base, L.entrance.p[1]);
    // 건물 끝에서 길 쪽으로: 길 가장자리 frontGap 앞까지 — 길이 없으면 출입로 + 여유까지
    let edge = bb[front as keyof typeof bb];
    for (let d = 0; d <= m + PLOT_RULES.autoReach; d += 0.25) {
      if (this.net.nearest(mx + ux * d, mz + uz * d, 0)) { edge = base + sgn * Math.max(Y?.front ?? 0, d - PLOT_RULES.frontGap); break; }
    }
    bb[front as keyof typeof bb] = edge;
    const { x0, x1, z0, z1 } = bb;
    const c: Record<string, P2> = { a: [x0, z1], b: [x1, z1], c: [x1, z0], d: [x0, z0] };
    const order = front === 'z1' ? 'abcd' : front === 'z0' ? 'cdab' : front === 'x1' ? 'bcda' : 'dabc';
    const verts = [...order].map((k) => w(c[k][0], c[k][1]));
    return shapeOf(verts, lines(4));
  }

  /** 세이브의 부지를 들인다 (예전 꺾은선만 있던 부지 → 꼭짓점·변) */
  load(raw: unknown) {
    this.state.plots = migratePlots(raw);
    this.state.nextPlotId = Math.max(this.state.nextPlotId, ...this.state.plots.map((p) => p.id + 1), 1);
    this.linkCache.clear();
    this.bus.emit('plots:changed', { id: 0 });
  }

  clear() {
    this.state.plots = [];
    this.linkCache.clear();
    this.bus.emit('plots:changed', { id: 0 });
  }
}

/** 두 다각형이 겹치는 한 점 (변 교차점, 없으면 안에 든 꼭짓점) */
function overlapAt(a: readonly P2[], b: readonly P2[]): P2 {
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) if (segsCross(p, q, b[j], b[(j + 1) % b.length])) return segPoint(p, q, b[j], b[(j + 1) % b.length]);
  }
  return b.find((v) => pointInPoly(v[0], v[1], a)) ?? a.find((v) => pointInPoly(v[0], v[1], b)) ?? centroid(b);
}
