import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { PLOT_RULES, plotType, wallRank, type PlotTypeId } from '../data/plots';
import { roadGrade } from '../data/roads';
import type { BuildingState } from '../entities/Building';
import { localToWorld, type Rect } from '../entities/BuildingLayout';
import { distToEdges, emptyWall, inPoly, migratePlots, polyArea, type P2, type PlotState } from '../entities/Plot';
import { pointAt } from '../entities/Road';
import type { Footprint, Occupancy } from './Occupancy';
import type { RoadNetwork } from './RoadNetwork';
import type { Terrain } from '../world/Terrain';

export interface PlotEval { ok: boolean; reason: string; area: number; cells: number[] }
export interface PlotShape { poly: P2[]; frontN: number }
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

/**
 * 건축 부지.
 * - 2m 칸마다 어느 부지인지 (길 칸은 부지에서 뺀다)
 * - 길을 따라 부지 그리기: 길 가장자리에서 frontGap 띄운 정면 꺾은선 + 안쪽으로 깊이 → 다각형 (곡선 길도 따라간다)
 * - 검사: 맵 밖·물·다른 부지·부지 밖 건물, 최소 넓이
 * - 건물 규칙: allowedPlots 부지 안에만, 경계에서 buildMargin 안쪽. 생산 건물을 부지 없이 놓으면 자동 생산 부지
 */
export class PlotSystem {
  readonly n: number;
  private grid: Int32Array;
  private cellsById = new Map<number, number[]>();
  private linkCache = new Map<number, { ver: number; on: boolean }>();

  constructor(private state: GameState, private terrain: Terrain, private occ: Occupancy, private net: RoadNetwork, private bus: EventBus) {
    this.n = occ.n;
    this.grid = new Int32Array(this.n * this.n);
  }

  get plots() { return this.state.plots; }
  plot(id: number | undefined) { return id ? this.state.plots.find((p) => p.id === id) : undefined; }
  plotOfCell(c: number) { return c < 0 ? 0 : this.grid[c]; }
  plotAt(x: number, z: number) { return this.plot(this.plotOfCell(this.occ.cellOf(x, z))); }
  cellsOf(id: number) { return this.cellsById.get(id) ?? []; }
  buildingsIn(id: number): BuildingState[] { return this.state.buildings.filter((b) => b.plot === id); }

  /** 다각형 안(가운데가 든) 칸들, 길 칸은 뺀다 */
  polyCells(poly: P2[]): number[] {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const cs = this.occ.cell, half = this.terrain.half;
    const i0 = Math.max(0, Math.floor((x0 + half) / cs)), i1 = Math.min(this.n - 1, Math.floor((x1 + half) / cs));
    const j0 = Math.max(0, Math.floor((z0 + half) / cs)), j1 = Math.min(this.n - 1, Math.floor((z1 + half) / cs));
    const out: number[] = [];
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = j * this.n + i;
        const [x, z] = this.occ.center(c);
        if (inPoly(poly, x, z) && !this.occ.roadAt(c)) out.push(c);
      }
    return out;
  }

  rebuildGrid() {
    this.grid.fill(0);
    this.cellsById.clear();
    for (const p of this.plots) {
      const cells = this.polyCells(p.poly);
      for (const c of cells) if (!this.grid[c]) this.grid[c] = p.id;
      this.cellsById.set(p.id, cells);
    }
    this.linkCache.clear();
  }

  // ── 그리기 ──────────────────────────

  /** 길 간선 하나를 따라 s 구간, side 쪽(+1: 진행 방향 왼쪽)으로 depth만큼 */
  shape(edgeId: number, sA: number, sB: number, side: number, depth: number): PlotShape | null {
    const e = this.net.edge(edgeId);
    if (!e) return null;
    const acc = this.net.lengths(e), L = acc[acc.length - 1];
    const lo = Math.max(0, Math.min(sA, sB)), hi = Math.min(L, Math.max(sA, sB));
    if (hi - lo < 0.5) return null;
    const off = roadGrade(e.grade).width / 2 + PLOT_RULES.frontGap;
    const n = Math.max(1, Math.ceil((hi - lo) / PLOT_RULES.sampleStep));
    const front: P2[] = [], back: P2[] = [];
    let prevBack: P2 | null = null;
    for (let i = 0; i <= n; i++) {
      const s = lo + ((hi - lo) * i) / n;
      const p = pointAt(e.pts, acc, s);
      const a = pointAt(e.pts, acc, Math.max(0, s - 0.5)), b = pointAt(e.pts, acc, Math.min(L, s + 0.5));
      let tx = b.x - a.x, tz = b.z - a.z;
      const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const nx = -tz * side, nz = tx * side;
      front.push([p.x + nx * off, p.z + nz * off]);
      let bk: P2 = [p.x + nx * (off + depth), p.z + nz * (off + depth)];
      // 길이 안쪽으로 굽으면 뒷변이 뒤로 접힌다 → 앞 점에 붙잡는다
      if (prevBack && (bk[0] - prevBack[0]) * tx + (bk[1] - prevBack[1]) * tz < 0) bk = prevBack;
      back.push(bk);
      prevBack = bk;
    }
    // 정면이 0번째 변이 되도록: 정면 → 뒷면 거꾸로
    return { poly: [...front, ...back.reverse()], frontN: front.length };
  }

  /** 미리보기: (자동 분할이면 여러 개) 부지 후보와 판정 */
  drafts(edgeId: number, sA: number, sB: number, side: number, depth: number, type: PlotTypeId, split: number | null): PlotDraft[] {
    const lo = Math.min(sA, sB), hi = Math.max(sA, sB);
    const k = split ? Math.max(1, Math.round((hi - lo) / split)) : 1;
    const out: PlotDraft[] = [];
    for (let i = 0; i < k; i++) {
      const sh = this.shape(edgeId, lo + ((hi - lo) * i) / k, lo + ((hi - lo) * (i + 1)) / k, side, depth);
      if (!sh) continue;
      out.push({ ...sh, ...this.evaluate(sh.poly, type) });
    }
    return out;
  }

  /** 부지 자리 검사 */
  evaluate(poly: P2[], type: PlotTypeId, opts: { ignore?: number; allow?: Set<number> } = {}): PlotEval {
    const cells = this.polyCells(poly);
    const area = polyArea(poly);
    let reason = '';
    const t = this.terrain;
    for (const c of cells) {
      const [x, z] = this.occ.center(c);
      if (!t.inBounds(x, z, 2)) { reason = '맵 밖'; break; }
      if (t.isWater(x, z)) { reason = '물이 있음'; break; }
      const g = this.grid[c];
      if (g && g !== opts.ignore) { reason = '다른 부지와 겹침'; break; }
      const o = this.occ.ownerOf(c);
      if (o && !opts.allow?.has(o)) { reason = '건물과 겹침'; break; }
    }
    if (!cells.length) reason ||= '너무 작음';
    const min = plotType(type).minArea;
    if (!reason && area < min) reason = `넓이 부족 (${min}㎡ 이상)`;
    return { ok: !reason, reason, area, cells };
  }

  create(type: PlotTypeId, shape: PlotShape, auto = false): PlotState {
    const p: PlotState = { id: this.state.nextPlotId++, type, poly: shape.poly, frontN: shape.frontN, area: polyArea(shape.poly), wall: emptyWall(), auto: auto || undefined };
    this.plots.push(p);
    this.rebuildGrid();
    this.bus.emit('plots:changed', { id: p.id });
    return p;
  }

  /** 지우기 (건물이 있으면 못 지움) — 실패하면 이유 */
  remove(id: number): string | null {
    if (this.buildingsIn(id).length) return '건물을 먼저 허물어야 함';
    this.state.plots = this.plots.filter((p) => p.id !== id);
    this.rebuildGrid();
    this.bus.emit('plots:changed', { id });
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
    this.bus.emit('plots:changed', { id });
    return null;
  }

  /** 길에 닿았는가 (부지 칸 옆에 길 칸) */
  connected(p: PlotState): boolean {
    const c = this.linkCache.get(p.id);
    if (c && c.ver === this.net.version) return c.on;
    const n = this.n;
    let on = false;
    for (const cell of this.cellsOf(p.id)) {
      const i = cell % n;
      if ((i > 0 && this.occ.roadAt(cell - 1)) || (i < n - 1 && this.occ.roadAt(cell + 1)) || this.occ.roadAt(cell - n) || this.occ.roadAt(cell + n)) { on = true; break; }
    }
    this.linkCache.set(p.id, { ver: this.net.version, on });
    return on;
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

  // ── 건물 ────────────────────────────

  /** 이 자리에 이 건물을 놓을 수 있는가 (부지 규칙만 — 지형·겹침은 Occupancy) */
  fit(fp: Footprint, ignoreUid = -1): PlotFit {
    const allowed = fp.def.allowedPlots;
    const ids = new Set(fp.cells.map((c) => this.grid[c]));
    if (!allowed?.length) {
      if ([...ids].some((i) => i)) return { ok: false, reason: '부지 안에는 지을 수 없음' };
      return { ok: true, reason: '' };
    }
    const names = allowed.map((a) => plotType(a).name).join('·');
    if (ids.size === 1 && !ids.has(0)) {
      const p = this.plot([...ids][0])!;
      if (!allowed.includes(p.type)) return { ok: false, reason: `${plotType(p.type).name}에는 못 지음 (${names})` };
      const m = PLOT_RULES.buildMargin;
      for (const r of fp.rects) for (const [x, z] of samples(r)) if (!inPoly(p.poly, x, z) || distToEdges(p.poly, x, z) < m) return { ok: false, reason: '부지 경계를 넘음' };
      for (const c of fp.clear) if (this.grid[c] && this.grid[c] !== p.id) return { ok: false, reason: '출입구가 다른 부지로 막힘' };
      return { ok: true, reason: '', plot: p };
    }
    if (ids.size > 1) return { ok: false, reason: '부지 경계를 넘음' };
    // 부지 밖
    if (!allowed.includes('work')) return { ok: false, reason: `${names} 안에만 지을 수 있음` };
    const auto = this.autoShape(fp);
    const ev = this.evaluate(auto.poly, 'work', { allow: new Set([ignoreUid]) });
    if (!ev.ok) return { ok: false, reason: `자동 생산 부지: ${ev.reason}` };
    return { ok: true, reason: '', auto };
  }

  /**
   * 건물(마당·출입로 포함)을 감싸는 사각 부지. 입구 쪽 변은 길이 가까우면(autoReach) 길까지 늘인다.
   * 0번째 변 = 입구 쪽 (정면)
   */
  autoShape(fp: Footprint): PlotShape {
    const L = fp.layout, m = PLOT_RULES.autoMargin;
    const [nx, nz] = L.entrance.n;
    const front = nz > 0.5 ? 'z1' : nz < -0.5 ? 'z0' : nx > 0.5 ? 'x1' : 'x0';
    // 세 변은 건물+출입로+여유, 입구 쪽 변은 건물+여유에서 시작해 길 가장자리 앞까지 늘인다
    const bb = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    const core = { ...bb };
    for (const r of L.occupancy) { core.x0 = Math.min(core.x0, r.x0); core.x1 = Math.max(core.x1, r.x1); core.z0 = Math.min(core.z0, r.z0); core.z1 = Math.max(core.z1, r.z1); }
    for (const r of [...L.occupancy, ...L.clearance]) { bb.x0 = Math.min(bb.x0, r.x0); bb.x1 = Math.max(bb.x1, r.x1); bb.z0 = Math.min(bb.z0, r.z0); bb.z1 = Math.max(bb.z1, r.z1); }
    bb.x0 -= m; bb.z0 -= m; bb.x1 += m; bb.z1 += m;
    const sgn = front.endsWith('1') ? 1 : -1;
    const base = core[front as keyof typeof core];
    const w = (x: number, z: number) => localToWorld(x, z, fp.x, fp.z, fp.rot);
    const [ox, oz] = w(0, 0), [dx, dz] = w(nx, nz);
    const ux = dx - ox, uz = dz - oz;
    const [mx, mz] = front[0] === 'z' ? w(0, base) : w(base, 0);
    // 건물(마당) 끝에서 길 쪽으로: 길 가장자리 frontGap 앞까지 — 길이 없으면 출입로 + 여유까지
    let edge = bb[front as keyof typeof bb];
    for (let d = 0; d <= m + PLOT_RULES.autoReach; d += 0.25) {
      if (this.net.nearest(mx + ux * d, mz + uz * d, 0)) { edge = base + sgn * Math.max(0, d - PLOT_RULES.frontGap); break; }
    }
    bb[front as keyof typeof bb] = edge;
    const { x0, x1, z0, z1 } = bb;
    // 입구 쪽 변이 먼저 오도록 모서리 순서
    const c: Record<string, P2> = { a: [x0, z1], b: [x1, z1], c: [x1, z0], d: [x0, z0] };
    const order = front === 'z1' ? 'abcd' : front === 'z0' ? 'cdab' : front === 'x1' ? 'bcda' : 'dabc';
    return { poly: [...order].map((k) => w(c[k][0], c[k][1])), frontN: 2 };
  }

  /** 예전 세이브: 저장된 부지를 들이고 칸 다시 */
  load(raw: unknown) {
    this.state.plots = migratePlots(raw);
    this.state.nextPlotId = Math.max(this.state.nextPlotId, ...this.state.plots.map((p) => p.id + 1), 1);
    this.rebuildGrid();
    this.bus.emit('plots:changed', { id: 0 });
  }

  clear() {
    this.state.plots = [];
    this.rebuildGrid();
    this.bus.emit('plots:changed', { id: 0 });
  }
}

/** 사각형 검사 점: 모서리·변 가운데·중심 */
function samples(r: Rect): P2[] {
  const mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
  return [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1], [mx, r.z0], [mx, r.z1], [r.x0, mz], [r.x1, mz], [mx, mz]];
}
