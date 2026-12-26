import { PagedGrid } from '../core/PagedGrid';
import type { BuildingDef } from '../data/buildings/types';
import { OCCUPY_RULES, PATH_GRID } from '../data/occupancy';
import {
  bboxOf, boxUnion, distToEdges, pointInPoly, pointSegDist, polyCapsules, polyCircle, polysOverlap, samplesIn,
  type Box, type P2,
} from '../core/geom';
import { getLayout, localToWorld, polyToWorld, type Layout, type Rect } from '../entities/BuildingLayout';
import { MINE } from '../data/mine';
import { MILITARY } from '../data/military';
/** 넓은 마당(연무장)은 터 닦기에서 고르게 깎고 메운다 → 높이 차이를 더 받는다 */
const YARD_MAX_DIFF = Math.min(MILITARY.yardGrade.maxCut, MILITARY.yardGrade.maxFill + 0.5);
import { mineDims } from '../entities/MineGeom';
import { PODIUM } from '../data/earthworks';
import { podiumEdges, podiumStair, type Podium } from '../entities/PodiumGeom';
import type { ResourceNode } from '../entities/ResourceNode';
import type { Terrain } from '../world/Terrain';
import { ShapeIndex, type IndexedShape, type ShapeKind } from './ShapeIndex';

export interface Footprint {
  def: BuildingDef;
  layout: Layout;
  x: number;
  z: number;
  /** 라디안 */
  rot: number;
  /** 월드 몸채 다각형들 (겹침 불가) */
  core: P2[][];
  /** 월드 처마 다각형 (겹침 허용) */
  eave: P2[];
  /** 월드 출입로 다각형 */
  clear: P2[];
  /** 전체 외접 상자 */
  box: Box;
  /** 몸채 다각형들의 외접 사각형 (자연물 치우기 등) */
  rects: Rect[];
}

export interface Evaluation {
  ok: boolean;
  baseY: number;
  reason: string;
  /** 어느 부분이 막혔는가 (고스트 색) */
  bad: { core: boolean[]; eave: boolean; clear: boolean };
  /** (광산) 깎인 벽 높이 — 마당 바닥에서 벽 바로 뒤 원래 땅까지 (m) */
  wall?: number;
  /** 높은 기단으로 지을 수 있는 가파른 자리 */
  podium?: Podium;
}

const STEEP = '경사가 급함';
const BLOCK_REASON: Record<ShapeKind, string> = {
  core: '다른 건물과 겹침', eave: '다른 건물 처마와 겹침', clear: '다른 건물의 출입로', wall: '담장과 겹침',
  road: '길과 겹침', node: '나무·바위와 겹침', plot: '부지와 겹침',
};

/**
 * 점유: 건물은 다각형(몸채·처마·출입로)으로 공간 해시에 들어가고, 배치 검사는 다각형 교차로 한다.
 * ㄱ자집은 ㄱ자 다각형 그대로라 안쪽 빈 곳에 다른 것을 놓을 수 있다.
 * 길찾기용으로 0.5m 래스터(owner: 건물 uid, 담장은 -부지 id)를 함께 유지한다 — 바뀐 범위만 다시 칠한다.
 */
export class Occupancy {
  readonly cell = PATH_GRID.cell;
  readonly n: number;
  private half: number;
  private owner: PagedGrid<Int32Array>;
  private reserve: PagedGrid<Int32Array>;
  readonly index = new ShapeIndex(OCCUPY_RULES.bucket);
  private byUid = new Map<number, { fp: Footprint; ids: number[]; box: Box }>();
  private walls = new Map<number, { ids: number[]; box: Box }>();
  private polys = new Map<number, number>();
  /** 래스터가 바뀐 범위 (길찾기가 가져간다) */
  onDirty: (b: Box) => void = () => {};

  /** 길이 놓인 칸인가 — RoadNetwork가 채운다 */
  roadAt: (cell: number) => boolean = () => false;

  constructor(private terrain: Terrain, private nodes: ResourceNode[] = []) {
    this.half = terrain.half;
    this.n = Math.ceil((this.half * 2) / this.cell);
    this.owner = new PagedGrid(this.n, Int32Array);
    this.reserve = new PagedGrid(this.n, Int32Array);
    if (OCCUPY_RULES.nodeBlocks) for (const nd of nodes) if (nd.amount > 0) this.index.add('node', nd.id, [[nd.x, nd.z]], { r: OCCUPY_RULES.nodeRadius[nd.kind] ?? 0.8 });
  }

  // ── 래스터 ─────────────────────────

  cellOf(x: number, z: number): number {
    const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return j * this.n + i;
  }

  /** 칸 주인 (건물 uid > 0, 담장 < 0, 빈 칸 0) */
  ownerOf(cell: number): number { return cell < 0 ? 0 : this.owner.get(cell); }
  reserveOf(cell: number): number { return cell < 0 ? 0 : this.reserve.get(cell); }

  center(i: number): [number, number] {
    const gx = i % this.n, gz = Math.floor(i / this.n);
    return [-this.half + (gx + 0.5) * this.cell, -this.half + (gz + 0.5) * this.cell];
  }

  /** 상자 안 칸 범위 */
  private cellRange(b: Box): [number, number, number, number] {
    const c = this.cell, h = this.half;
    return [
      Math.max(0, Math.floor((b.x0 + h) / c)), Math.max(0, Math.floor((b.z0 + h) / c)),
      Math.min(this.n - 1, Math.floor((b.x1 + h) / c)), Math.min(this.n - 1, Math.floor((b.z1 + h) / c)),
    ];
  }

  /** 다각형(+부풀림 r) 안에 중심이 드는 칸들에 fn */
  private rasterPoly(p: readonly P2[], r: number, fn: (c: number) => void) {
    const [i0, j0, i1, j1] = this.cellRange(bboxOf(p, r));
    for (let j = j0; j <= j1; j++) {
      const z = -this.half + (j + 0.5) * this.cell;
      for (let i = i0; i <= i1; i++) {
        const x = -this.half + (i + 0.5) * this.cell;
        if (pointInPoly(x, z, p) || (r > 0 && distToEdges(x, z, p) < r)) fn(j * this.n + i);
      }
    }
  }

  /** 굵은 꺾은선 (반폭 hw) 칸들에 fn */
  private rasterLine(pts: readonly P2[], hw: number, fn: (c: number) => void) {
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1];
      const [i0, j0, i1, j1] = this.cellRange(bboxOf([a, b], hw));
      for (let j = j0; j <= j1; j++) {
        const z = -this.half + (j + 0.5) * this.cell;
        for (let i = i0; i <= i1; i++) {
          const x = -this.half + (i + 0.5) * this.cell;
          if (pointSegDist([x, z], a, b) <= hw) fn(j * this.n + i);
        }
      }
    }
  }

  /** 래스터 칸 목록 (예전 칸 판정을 쓰는 곳 — 부지 등) */
  cellsOfPolys(polys: readonly (readonly P2[])[], r = 0): number[] {
    const out = new Set<number>();
    for (const p of polys) this.rasterPoly(p, r, (c) => out.add(c));
    return [...out];
  }

  // ── 건물 ─────────────────────────

  footprint(def: BuildingDef, variantId: string | undefined, seed: number, x: number, z: number, rot: number): Footprint {
    const layout = getLayout(def, variantId, seed);
    const core = layout.core.map((p) => polyToWorld(p, x, z, rot));
    const eave = polyToWorld(layout.eave, x, z, rot);
    const clear = polyToWorld(layout.clearPoly, x, z, rot);
    let box = bboxOf(eave);
    for (const p of [...core, clear]) box = boxUnion(box, bboxOf(p));
    const rects = core.map((p) => { const b = bboxOf(p); return { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 }; });
    return { def, layout, x, z, rot, core, eave, clear, box, rects };
  }

  /** 모양 s와 다각형 p가 겹치는가 */
  private hit(s: IndexedShape, p: readonly P2[], pb: Box): boolean {
    if (s.kind === 'node') return polyCircle(p, s.pts[0][0], s.pts[0][1], s.r ?? 0);
    if (s.kind === 'wall' || s.kind === 'road') return polyCapsules(p, s.pts, s.r ?? 0, s.closed);
    return polysOverlap(p, s.pts, pb, s.box);
  }

  /** 점 둘레 정사각형(반변 r)이 이 종류들과 겹치는가 (skip: 무시할 모양) — 흙채취 제외 칸 */
  blockedNear(x: number, z: number, r: number, kinds: readonly ShapeKind[], skip: (s: IndexedShape) => boolean = () => false): boolean {
    const p: P2[] = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
    const pb = bboxOf(p);
    for (const s of this.index.query(pb, kinds)) if (!skip(s) && this.hit(s, p, pb)) return true;
    return false;
  }

  /** 다각형이 이 종류들과 겹치면 그 모양 (ignore: 무시할 주인 건물 uid) */
  firstHit(p: readonly P2[], kinds: readonly ShapeKind[], ignoreUid = -1): IndexedShape | null {
    const pb = bboxOf(p);
    for (const s of this.index.query(pb, kinds)) {
      if (ignoreUid >= 0 && (s.kind === 'core' || s.kind === 'eave' || s.kind === 'clear') && s.owner === ignoreUid) continue;
      if (this.hit(s, p, pb)) return s;
    }
    return null;
  }

  /** 놓을 수 있는가: 맵 밖·물·경사 (몸채 안 샘플 점) + 다각형 겹침 (공간 해시 후보 → 정밀) */
  evaluate(fp: Footprint, ignoreUid = -1, opts: { podium?: boolean } = {}): Evaluation {
    if (fp.layout.mine) return this.evaluateMine(fp, ignoreUid);
    const ev = this.evaluateFlat(fp, ignoreUid);
    if (ev.ok || ev.reason !== STEEP || !opts.podium) return ev;
    const p = this.podiumAt(fp);
    if (typeof p === 'string') return { ...ev, reason: p };
    const again = this.evaluateFlat(fp, ignoreUid, true);
    return { ...again, baseY: p.y, podium: again.ok ? p.podium : undefined };
  }

  /** 높은 기단: 뒤쪽 땅 높이에 터를 맞추고 낮은 쪽을 돌로 높인다 */
  private podiumAt(fp: Footprint): { y: number; podium: Podium } | string {
    const t = this.terrain, def = fp.def;
    if (fp.layout.yard || def.riverside || def.addon || fp.layout.gate || !def.stages.some((s) => s.id === 'foundation')) return STEEP;
    let lo = Infinity, hi = -Infinity, slope = 0;
    for (const c of fp.core) for (const [x, z] of [...samplesIn(c, 1), ...c]) { const h = t.heightAt(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); slope = Math.max(slope, t.slopeAt(x, z)); }
    if (slope > PODIUM.maxSlope) return '높은 기단으로도 너무 가파름 — 축대로 터를 만드세요';
    if (hi - lo > PODIUM.maxRise) return `높낮이가 ${(hi - lo).toFixed(1)}m — 높은 기단은 ${PODIUM.maxRise}m까지, 축대로 터를 만드세요`;
    const y = hi - PODIUM.bury;
    let face = 0;
    for (const e of podiumEdges(fp.layout)) {
      const [x, z] = localToWorld((e.a[0] + e.b[0]) / 2 + e.n[0] * 0.2, (e.a[1] + e.b[1]) / 2 + e.n[1] * 0.2, fp.x, fp.z, fp.rot);
      face += Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) * Math.max(0, y - t.heightAt(x, z));
    }
    // 입구 앞 돌계단
    const s = podiumStair(fp.layout), W = (d: number) => localToWorld(s.p[0] + s.n[0] * d, s.p[1] + s.n[1] * d, fp.x, fp.z, fp.rot);
    let run = 0, drop = Math.max(0, y - t.heightAt(...W(0.2)));
    if (drop > 0.3) {
      for (run = 0.4; run <= 6; run += 0.2) { drop = y - t.heightAt(...W(run)); if (drop <= run * 0.8) break; }
      if (run > 6) return '입구 앞이 너무 가파름 — 돌려 보세요 (R)';
      face += drop * run * 0.8;
    } else drop = 0;
    return { y, podium: { h: y - lo, run, drop, stone: Math.max(1, Math.round(face * PODIUM.stonePerM2)), work: Math.round(face * PODIUM.workPerM2) } };
  }

  /** 땅 주인 규칙: 지을 수 없으면 까닭 (국경 너머 · 남의 땅) — main이 잇는다 */
  landRule: ((x: number, z: number) => string) | null = null;
  private evaluateFlat(fp: Footprint, ignoreUid: number, steepOk = false): Evaluation {
    const t = this.terrain;
    const R = OCCUPY_RULES;
    const bad = { core: fp.core.map(() => false), eave: false, clear: false };
    let reason = '';
    const pts = samplesIn(fp.core[0], R.sampleStep);
    let sum = 0;
    for (const [x, z] of pts) sum += t.heightAt(x, z);
    const baseY = sum / pts.length;
    const fail = (why: string) => { reason ||= why; };
    const own = this.landRule?.(fp.x, fp.z);
    if (own) { bad.core[0] = true; fail(own); }
    // 지형 (몸채 전부)
    fp.core.forEach((p, i) => {
      for (const [x, z] of i === 0 ? pts : samplesIn(p, R.sampleStep)) {
        if (!t.inBounds(x, z, R.edgeMargin)) { bad.core[i] = true; fail('맵 밖'); return; }
        if (t.isWater(x, z) || t.heightAt(x, z) < R.waterHeight) { bad.core[i] = true; fail('물가'); return; }
        if (steepOk) continue;
        if (t.slopeAt(x, z) > R.maxSlope || Math.abs(t.heightAt(x, z) - baseY) > (fp.layout.yard ? YARD_MAX_DIFF : R.maxHeightDiff)) { bad.core[i] = true; fail(STEEP); return; }
      }
    });
    // 겹침
    fp.core.forEach((p, i) => {
      const s = this.firstHit(p, R.blocks.core, ignoreUid);
      if (s) { bad.core[i] = true; fail(BLOCK_REASON[s.kind]); }
    });
    const se = this.firstHit(fp.eave, R.blocks.eave, ignoreUid);
    if (se) { bad.eave = true; fail('처마가 ' + BLOCK_REASON[se.kind]); }
    // 대문 겸 사랑채: 대문간 앞은 담장 자리·길 — 다른 건물 몸채만 막는다
    const sc = this.firstHit(fp.clear, fp.layout.gate ? ['core'] : R.blocks.clear, ignoreUid);
    if (sc) { bad.clear = true; fail('출입구가 막힘'); }
    for (const [x, z] of fp.clear) if (!t.inBounds(x, z, 2) || t.isWater(x, z)) { bad.clear = true; fail('출입구가 막힘'); break; }
    return { ok: !reason, baseY, reason, bad };
  }

  /**
   * 광산: 경사 검사 대신 — 터 높이 = 마당 앞 가장자리 평균 (뒤쪽은 그 높이까지 깎는다).
   * 벽 뒤 원래 땅이 minWall보다 낮으면 산비탈이 아님, 마당 안 깎을 높이가 maxCut을 넘으면 못 짓는다, 앞이 maxFill보다 꺼져도.
   * (광맥 안인지는 PlacementTool.mineCheck — 광맥은 main이 안다)
   */
  private evaluateMine(fp: Footprint, ignoreUid: number): Evaluation {
    const t = this.terrain, R = OCCUPY_RULES;
    const bad = { core: fp.core.map(() => false), eave: false, clear: false };
    let reason = '';
    const fail = (why: string) => { reason ||= why; };
    const { hw, hd, wallZ } = mineDims();
    const W = (lx: number, lz: number) => localToWorld(lx, lz, fp.x, fp.z, fp.rot);
    let s = 0, n = 0;
    for (let x = -hw; x <= hw + 1e-6; x += 1) { const [wx, wz] = W(x, hd); s += t.heightAt(wx, wz); n++; }
    const baseY = s / n;
    let ws = 0, wn = 0;
    for (let x = -hw + 1; x <= hw - 1 + 1e-6; x += 1) { const [wx, wz] = W(x, wallZ - 1); ws += t.heightAt(wx, wz) - baseY; wn++; }
    const wall = ws / wn;
    let maxCut = 0, maxFill = 0;
    for (let lz = wallZ; lz <= hd + 1e-6; lz += 1) for (let lx = -hw; lx <= hw + 1e-6; lx += 1) {
      const [x, z] = W(lx, lz);
      if (!t.inBounds(x, z, R.edgeMargin)) { bad.core[0] = true; fail('맵 밖'); continue; }
      if (t.isWater(x, z) || t.heightAt(x, z) < R.waterHeight) { bad.core[0] = true; fail('물가'); continue; }
      const h = t.heightAt(x, z);
      maxCut = Math.max(maxCut, h - baseY);
      maxFill = Math.max(maxFill, baseY - h);
    }
    if (wall < MINE.minWall) { bad.core[0] = true; fail('광맥 위 산비탈에 지어야 합니다'); }
    else if (maxCut > MINE.maxCut) { bad.core[0] = true; fail(`너무 가팔라 깎을 수 없음 (${maxCut.toFixed(1)}m > ${MINE.maxCut}m)`); }
    if (maxFill > MINE.maxFill) { bad.core[0] = true; fail('마당 앞 땅이 꺼져 있음'); }
    fp.core.forEach((p, i) => {
      const sh = this.firstHit(p, R.blocks.core, ignoreUid);
      if (sh) { bad.core[i] = true; fail(BLOCK_REASON[sh.kind]); }
    });
    const sc = this.firstHit(fp.clear, R.blocks.clear, ignoreUid);
    if (sc) { bad.clear = true; fail('출입구가 막힘'); }
    for (const [x, z] of fp.clear) if (!t.inBounds(x, z, 2) || t.isWater(x, z)) { bad.clear = true; fail('출입구가 막힘'); break; }
    return { ok: !reason, baseY, reason, bad, wall: Math.max(MINE.minWall, Math.min(MINE.maxCut, wall)) };
  }

  /** 이 원 안에 남은 노드들 (고스트 미리보기·채집 구역 검사) */
  nodesIn(kind: string, x: number, z: number, r: number): ResourceNode[] {
    return this.nodes.filter((n) => n.kind === kind && n.amount > 0 && Math.abs(n.x - x) <= r && Math.abs(n.z - z) <= r && Math.hypot(n.x - x, n.z - z) <= r);
  }

  /** 길 가운데 점 (x,z)에서 반폭 w 안에 건물 몸채가 있는가 */
  coreNear(x: number, z: number, w: number): boolean {
    const b = { x0: x - w, z0: z - w, x1: x + w, z1: z + w };
    for (const s of this.index.query(b, ['core'])) {
      if (pointInPoly(x, z, s.pts) || distToEdges(x, z, s.pts) < w) return true;
    }
    return false;
  }

  occupy(uid: number, fp: Footprint) {
    this.release(uid);
    const ids = [
      ...fp.core.map((p) => this.index.add('core', uid, p)),
      this.index.add('eave', uid, fp.eave),
      this.index.add('clear', uid, fp.clear),
    ];
    const r = PATH_GRID.agentRadius;
    for (const p of fp.core) this.rasterPoly(p, r, (c) => { this.owner.set(c, uid); });
    this.rasterPoly(fp.clear, 0, (c) => { if (!this.owner.get(c)) this.reserve.set(c, uid); });
    const box = bboxOf([...fp.core.flat(), ...fp.clear], r + this.cell);
    this.byUid.set(uid, { fp, ids, box });
    this.onDirty(box);
  }

  /** 건물이 아닌 막힘 (채석 구덩이): 겹침 검사에만 'core'로 넣는다 (길찾기 래스터는 충돌체가 맡는다) */
  occupyPoly(uid: number, poly: P2[]) {
    this.releasePoly(uid);
    this.polys.set(uid, this.index.add('core', uid, poly));
  }

  releasePoly(uid: number) {
    const id = this.polys.get(uid);
    if (id === undefined) return;
    this.index.remove(id);
    this.polys.delete(uid);
  }

  release(uid: number) {
    const e = this.byUid.get(uid);
    if (!e) return;
    for (const id of e.ids) this.index.remove(id);
    const [i0, j0, i1, j1] = this.cellRange(e.box);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * this.n + i;
      if (this.owner.get(c) === uid) this.owner.set(c, 0);
      if (this.reserve.get(c) === uid) this.reserve.set(c, 0);
    }
    this.byUid.delete(uid);
    this.onDirty(e.box);
  }

  footprintOf(uid: number): Footprint | undefined { return this.byUid.get(uid)?.fp; }

  // ── 담장 ─────────────────────────

  /** 부지 담장: 지어진 구간들(문 구간 제외)을 꺾은선으로 — 길찾기에서 막히고 겹침 검사 대상 */
  setWalls(plotId: number, lines: P2[][], hw: number) {
    this.clearWalls(plotId);
    if (!lines.length) return;
    const ids = lines.map((l) => this.index.add('wall', plotId, l, { r: hw }));
    const r = hw + PATH_GRID.agentRadius;
    for (const l of lines) this.rasterLine(l, r, (c) => { if (!this.owner.get(c)) this.owner.set(c, -plotId); });
    const box = bboxOf(lines.flat(), r + this.cell);
    this.walls.set(plotId, { ids, box });
    this.onDirty(box);
  }

  clearWalls(plotId: number) {
    const e = this.walls.get(plotId);
    if (!e) return;
    for (const id of e.ids) this.index.remove(id);
    const [i0, j0, i1, j1] = this.cellRange(e.box);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * this.n + i;
      if (this.owner.get(c) === -plotId) this.owner.set(c, 0);
    }
    this.walls.delete(plotId);
    this.onDirty(e.box);
  }

  /** 격자 메모리 (바이트) */
  get bytes() { return this.owner.bytes + this.reserve.bytes; }

  // ── 길 ───────────────────────────

  /** 길 간선들을 겹침 검사 대상으로 (길이 바뀔 때) */
  setRoads(edges: { id: number; pts: P2[]; hw: number }[]) {
    this.index.removeKind('road');
    for (const e of edges) this.index.add('road', e.id, e.pts, { r: e.hw });
  }

  clearAll() {
    this.owner.clear();
    this.reserve.clear();
    const roads = this.index.all('road');
    this.index.clear();
    for (const s of roads) this.index.add('road', s.owner, s.pts, { r: s.r });
    this.byUid.clear();
    this.walls.clear();
    this.polys.clear();
    this.onDirty({ x0: -this.half, z0: -this.half, x1: this.half, z1: this.half });
  }
}
