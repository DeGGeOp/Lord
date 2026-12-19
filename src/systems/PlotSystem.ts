import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { PLOT_RULES, plotType, wallRank, type PlotTypeId } from '../data/plots';
import { roadGrade } from '../data/roads';
import type { BuildingState } from '../entities/Building';
import { localToWorld } from '../entities/BuildingLayout';
import { bboxOf, narrowest, offsetPoly, pointInPoly, polyInside, polysOverlap, samplesIn, selfIntersects, type Box } from '../core/geom';
import { buildPoly, emptyWall, migratePlots, polyArea, type P2, type PlotEdge, type PlotState } from '../entities/Plot';
import { nearestOnPoly, pointAt } from '../entities/Road';
import type { Footprint, Occupancy } from './Occupancy';
import type { RoadNetwork } from './RoadNetwork';
import type { Terrain } from '../world/Terrain';

export interface PlotEval { ok: boolean; reason: string; area: number }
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
}

/** 편집 핸들: 꼭짓점(v) / 변 가운데(m, 끌면 곡선) */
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
export class PlotSystem {
  private boxes = new WeakMap<P2[], Box>();
  private linkCache = new Map<number, { ver: number; poly: P2[]; on: boolean }>();

  constructor(private state: GameState, private terrain: Terrain, private occ: Occupancy, private net: RoadNetwork, private bus: EventBus) {}

  get plots() { return this.state.plots; }
  plot(id: number | undefined) { return id ? this.state.plots.find((p) => p.id === id) : undefined; }
  buildingsIn(id: number): BuildingState[] { return this.state.buildings.filter((b) => b.plot === id); }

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

  /** 부지 자리 검사 (다각형) */
  evaluate(poly: P2[], type: PlotTypeId, opts: { ignore?: number; allow?: Set<number> } = {}): PlotEval {
    const area = polyArea(poly);
    const t = this.terrain;
    const why = (): string => {
      if (poly.length < 3 || area < 1) return '너무 작음';
      if (selfIntersects(poly)) return '변이 서로 꼬임';
      const W = PLOT_RULES.minWidth;
      if (narrowest(poly, 1, W * 2) < W) return `너무 좁은 곳이 있음 (${W}m 이상)`;
      for (const [x, z] of poly) if (!t.inBounds(x, z, 2)) return '맵 밖';
      for (const [x, z] of samplesIn(poly, PLOT_RULES.sampleStep * 2)) {
        if (!t.inBounds(x, z, 2)) return '맵 밖';
        if (t.isWater(x, z)) return '물이 있음';
      }
      // 이웃 부지와 변을 맞댄 것은 겹침이 아니다 → 살짝 줄여서 본다
      const bb = bboxOf(poly), shrunk = offsetPoly(poly, -PLOT_RULES.touchTol);
      for (const q of this.plots) if (q.id !== opts.ignore && polysOverlap(shrunk, q.poly, bb, this.box(q.poly))) return '다른 부지와 겹침';
      for (const s of this.occ.index.query(bb, ['core'])) {
        if (opts.allow?.has(s.owner)) continue;
        if (polysOverlap(poly, s.pts, bb, s.box)) return '건물과 겹침';
      }
      if (this.occ.firstHit(poly, ['road'])) return '길과 겹침';
      const min = plotType(type).minArea;
      if (area < min) return `넓이 부족 (${min}㎡ 이상)`;
      return '';
    };
    const reason = why();
    return { ok: !reason, reason, area };
  }

  create(type: PlotTypeId, shape: PlotShape, auto = false): PlotState {
    const p: PlotState = {
      id: this.state.nextPlotId++, type, verts: shape.verts, edges: shape.edges, poly: shape.poly, frontN: shape.frontN,
      area: polyArea(shape.poly), wall: emptyWall(), auto: auto || undefined,
    };
    this.plots.push(p);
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
    if (p.area < t.minArea) return `넓이 부족 (${t.minArea}㎡ 이상)`;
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
  connected(p: PlotState): boolean {
    const c = this.linkCache.get(p.id);
    if (c && c.ver === this.net.version && c.poly === p.poly) return c.on;
    const on = this.touchesRoad(p.poly);
    this.linkCache.set(p.id, { ver: this.net.version, poly: p.poly, on });
    return on;
  }

  /** 꺾은선(닫힘)의 어느 점이 길 가장자리에 닿는가 */
  private touchesRoad(poly: P2[], from = 0, to = poly.length): boolean {
    const reach = PLOT_RULES.frontGap + PLOT_RULES.touchRoad;
    for (let i = from; i < to; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let j = 0; j <= k; j++) {
        if (this.net.nearest(a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k, reach)) return true;
      }
    }
    return false;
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

  /** 편집 핸들: 모든 꼭짓점 + 길 변이 아닌 변의 가운데 */
  handles(p: { verts: P2[]; edges: PlotEdge[] }): PlotHandle[] {
    const out: PlotHandle[] = p.verts.map(([x, z], i) => ({ kind: 'v' as const, i, x, z }));
    p.edges.forEach((e, i) => {
      if (e.k === 'road') return;
      const a = p.verts[i], b = p.verts[(i + 1) % p.verts.length];
      const m: P2 = e.k === 'curve'
        ? [0.25 * a[0] + 0.5 * e.c[0] + 0.25 * b[0], 0.25 * a[1] + 0.5 * e.c[1] + 0.25 * b[1]]
        : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      out.push({ kind: 'm', i, x: m[0], z: m[1] });
    });
    return out;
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
  dragged(p: PlotState, h: PlotHandle, x: number, z: number): PlotShape {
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
    if (!p.auto && !this.touchesRoad(sh.poly)) return { ...ev, ok: false, reason: '길에 닿아야 함' };
    for (const b of bs) {
      const fp = this.occ.footprintOf(b.uid);
      if (fp && !(fp.core.every((c) => polyInside(c, sh.poly, PLOT_RULES.buildMargin)) && polyInside(fp.eave, sh.poly))) return { ...ev, ok: false, reason: '안의 건물이 경계 밖으로 나감' };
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

  /**
   * 자유 그리기: 찍은 점들 → 부지 모양. 길에 가장 가까운 변을 정면(0번째 변)으로 돌린다.
   * 어느 변도 길에 닿지 않으면 shape = null + 까닭
   */
  freeShape(pts: P2[]): { shape: PlotShape | null; reason: string } {
    if (pts.length < 3) return { shape: null, reason: '점을 3개 이상 찍으세요' };
    const n = pts.length;
    let best = -1, bd = Infinity;
    for (let i = 0; i < n; i++) {
      if (!this.touchesRoad(pts, i, i + 1)) continue;
      const a = pts[i], b = pts[(i + 1) % n];
      const r = this.net.nearest((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 60);
      const d = r ? r.d : 60;
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return { shape: null, reason: '한 변은 길에 닿아야 함' };
    const verts = [...pts.slice(best), ...pts.slice(0, best)];
    return { shape: shapeOf(verts, lines(n)), reason: '' };
  }

  // ── 건물 ────────────────────────────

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
      if (this.plots.some((q) => q !== p && polysOverlap(fp.clear, q.poly))) return { ok: false, reason: '출입구가 다른 부지로 막힘' };
      // 출입구 앞은 담장 자리(clearMargin)를 비워야 문에서 집까지 다닐 수 있다
      if (!polyInside(fp.clear, p.poly, PLOT_RULES.clearMargin)) return { ok: false, reason: '출입구 앞이 부지 경계(담장 자리)에 막힘' };
      return { ok: true, reason: '', plot: p };
    }
    if (touch.length > 1) return { ok: false, reason: '부지 경계를 넘음' };
    // 부지 밖
    if (!allowed.includes('work')) return { ok: false, reason: `${names} 안에만 지을 수 있음` };
    const auto = this.autoShape(fp);
    const ev = this.evaluate(auto.poly, 'work', { allow: new Set([ignoreUid]) });
    if (!ev.ok) return { ok: false, reason: `자동 생산 부지: ${ev.reason}` };
    return { ok: true, reason: '', auto };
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
    const sgn = front.endsWith('1') ? 1 : -1;
    const base = coreB[front as keyof typeof coreB];
    const w = (x: number, z: number) => localToWorld(x, z, fp.x, fp.z, fp.rot);
    const [ox, oz] = w(0, 0), [dx, dz] = w(nx, nz);
    const ux = dx - ox, uz = dz - oz;
    const [mx, mz] = front[0] === 'z' ? w(L.entrance.p[0], base) : w(base, L.entrance.p[1]);
    // 건물 끝에서 길 쪽으로: 길 가장자리 frontGap 앞까지 — 길이 없으면 출입로 + 여유까지
    let edge = bb[front as keyof typeof bb];
    for (let d = 0; d <= m + PLOT_RULES.autoReach; d += 0.25) {
      if (this.net.nearest(mx + ux * d, mz + uz * d, 0)) { edge = base + sgn * Math.max(0, d - PLOT_RULES.frontGap); break; }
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
