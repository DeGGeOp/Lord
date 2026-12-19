import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { ROAD_ORDER, ROAD_RULES, roadGrade, type RoadGradeId, type Surface } from '../data/roads';
import { nearestOnPoly, pointAt, polyLengths, resample, segIntersect, spline, type RoadEdge, type RoadNode, type RoadSeg } from '../entities/Road';
import type { Terrain } from '../world/Terrain';
import type { Occupancy } from './Occupancy';

/** 길 끝점이 붙을 자리 */
export interface Snap { x: number; z: number; node?: number; edge?: number; s?: number }

/** 놓기 미리보기 */
export interface RoadPlan {
  pts: [number, number][];
  /** 점마다 놓을 수 없는가 */
  bad: boolean[];
  ok: boolean;
  reason: string;
  length: number;
}

const SURF: Surface[] = ['ground', 'small', 'medium', 'large'];
const RANK: Record<Surface, number> = { ground: 0, small: 1, medium: 2, large: 3 };

/**
 * 길 그래프 관리. 상태는 GameState.roads (순수 JSON), 여기는 규칙·색인.
 * - 놓기: 클릭한 점 → 스플라인 → 끝점 스냅(노드·길 중간) → 기존 길과 교차하면 양쪽을 잘라 노드
 * - 철거·등급 올리기 (끝난 공통 단계는 유지)
 * - 2m 격자 색인: 칸마다 '완성된' 길 등급(속도용)과 '계획 포함' 길(건물 겹침·연결용)
 * - 길 아래 지형을 살짝 평탄화
 */
export class RoadNetwork {
  /** 모양이나 완성 구간이 바뀔 때마다 증가 (길찾기 캐시 무효화) */
  version = 1;
  readonly n: number;
  private half: number;
  private cell: number;
  /** 칸별 완성된 길 등급 (0 = 맨땅) */
  private surf: Uint8Array;
  /** 칸별 계획 포함 길 등급 */
  private planned: Uint8Array;
  private acc = new Map<number, number[]>();

  constructor(private state: GameState, private terrain: Terrain, private occ: Occupancy, private bus: EventBus) {
    this.n = occ.n;
    this.half = terrain.half;
    this.cell = occ.cell;
    this.surf = new Uint8Array(this.n * this.n);
    this.planned = new Uint8Array(this.n * this.n);
    occ.roadAt = (c) => c >= 0 && this.planned[c] > 0;
  }

  get roads() { return this.state.roads; }
  node(id: number) { return this.roads.nodes.find((n) => n.id === id); }
  edge(id: number) { return this.roads.edges.find((e) => e.id === id); }

  /** 간선 누적 길이 (캐시) */
  lengths(e: RoadEdge): number[] {
    let a = this.acc.get(e.id);
    if (!a || a.length !== e.pts.length) this.acc.set(e.id, (a = polyLengths(e.pts)));
    return a;
  }
  length(e: RoadEdge) { const a = this.lengths(e); return a[a.length - 1]; }

  /** 구간 i의 [시작, 끝] 거리 */
  segRange(e: RoadEdge, i: number): [number, number] {
    const L = this.length(e), n = e.segs.length;
    return [(L * i) / n, (L * (i + 1)) / n];
  }
  segComplete(e: RoadEdge, i: number) { return e.segs[i].stage >= roadGrade(e.grade).stages.length; }
  edgeComplete(e: RoadEdge) { return e.segs.every((_, i) => this.segComplete(e, i)); }

  // ── 질의 ──────────────────────────

  cellOf(x: number, z: number) { return this.occ.cellOf(x, z); }
  /** 완성된 길 등급 (속도) */
  surfaceAt(x: number, z: number): Surface { const c = this.cellOf(x, z); return c < 0 ? 'ground' : SURF[this.surf[c]]; }
  surfaceOfCell(c: number): Surface { return SURF[this.surf[c]]; }
  /** 계획 포함 길이 있는가 */
  plannedAt(x: number, z: number) { const c = this.cellOf(x, z); return c >= 0 && this.planned[c] > 0; }

  /** 가장 가까운 길 (가장자리까지의 거리 d) */
  nearest(x: number, z: number, maxD = Infinity): { edge: RoadEdge; d: number; x: number; z: number; s: number } | null {
    let best: { edge: RoadEdge; d: number; x: number; z: number; s: number } | null = null;
    for (const e of this.roads.edges) {
      const p = nearestOnPoly(e.pts, x, z);
      const d = Math.max(0, p.d - roadGrade(e.grade).width / 2);
      if (d <= maxD && (!best || d < best.d)) best = { edge: e, d, x: p.x, z: p.z, s: p.s };
    }
    return best;
  }

  /** 클릭한 곳의 길 */
  pick(x: number, z: number): RoadEdge | null {
    const r = this.nearest(x, z, 1.2);
    return r?.edge ?? null;
  }

  /** 끝점 스냅: 가까운 노드 → 길 중간 */
  snap(x: number, z: number): Snap | null {
    const D = ROAD_RULES.snapDist;
    let bn: RoadNode | null = null, bd = D;
    for (const n of this.roads.nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; bn = n; }
    }
    if (bn) return { x: bn.x, z: bn.z, node: bn.id };
    const r = this.nearest(x, z, D);
    if (r) return { x: r.x, z: r.z, edge: r.edge.id, s: r.s };
    return null;
  }

  // ── 놓기 ──────────────────────────

  /** 미리보기: 급경사·물·건물·맵 밖인 점은 빨강 */
  plan(ctrl: [number, number][], grade: RoadGradeId): RoadPlan {
    const pts = ctrl.length >= 2 ? spline(ctrl, ROAD_RULES.sampleStep) : ctrl.slice();
    const w = roadGrade(grade).width / 2;
    const t = this.terrain;
    let reason = '';
    const bad = pts.map(([x, z], i) => {
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0], dz = next[1] - prev[1];
      const L = Math.hypot(dx, dz) || 1;
      dx /= L; dz /= L;
      for (const k of [-1, 0, 1]) {
        const px = x - dz * w * k, pz = z + dx * w * k;
        if (!t.inBounds(px, pz, 3)) { reason ||= '맵 밖'; return true; }
        if (t.isWater(px, pz)) { reason ||= '물을 건널 수 없음 (다리는 나중에)'; return true; }
        const o = this.occ.ownerOf(this.occ.cellOf(px, pz));
        if (o) { reason ||= '건물과 겹침'; return true; }
      }
      // 길 방향 경사
      const h0 = t.heightAt(prev[0], prev[1]), h1 = t.heightAt(next[0], next[1]);
      const along = Math.abs(h1 - h0) / Math.max(L, 0.5);
      if (along > ROAD_RULES.maxSlope || t.slopeAt(x, z) > ROAD_RULES.maxSlope * 1.6) { reason ||= '경사가 너무 급함'; return true; }
      return false;
    });
    const acc = polyLengths(pts);
    const length = acc[acc.length - 1] ?? 0;
    const ok = pts.length >= 2 && length >= 1.5 && !bad.some(Boolean);
    if (length < 1.5) reason ||= '너무 짧음';
    return { pts, bad, ok, reason, length };
  }

  /** 길을 놓는다. 만든 간선 id들 */
  commit(ctrl: [number, number][], grade: RoadGradeId): number[] {
    const plan = this.plan(ctrl, grade);
    if (!plan.ok) return [];
    const pts = plan.pts;
    const accNew = polyLengths(pts);
    const Lnew = accNew[accNew.length - 1];
    const D = ROAD_RULES.snapDist;

    // 끝점 노드 (스냅이면 기존 노드·길을 자른 노드)
    const endNode = (x: number, z: number): RoadNode => {
      const s = this.snap(x, z);
      if (s?.node !== undefined) return this.node(s.node)!;
      if (s?.edge !== undefined) return this.split(this.edge(s.edge)!, s.s!);
      return this.addNode(x, z);
    };
    const start = endNode(pts[0][0], pts[0][1]);
    const end = endNode(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    pts[0] = [start.x, start.z];
    pts[pts.length - 1] = [end.x, end.z];

    // 기존 길과 교차 → 양쪽을 자른다
    const cross: { sNew: number; edge: number; sOld: number }[] = [];
    for (const e of this.roads.edges) {
      const ae = this.lengths(e);
      for (let i = 1; i < pts.length; i++) {
        for (let j = 1; j < e.pts.length; j++) {
          const hit = segIntersect(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], e.pts[j - 1][0], e.pts[j - 1][1], e.pts[j][0], e.pts[j][1]);
          if (!hit) continue;
          const sNew = accNew[i - 1] + (accNew[i] - accNew[i - 1]) * hit[0];
          if (sNew < D || sNew > Lnew - D) continue;
          const sOld = ae[j - 1] + (ae[j] - ae[j - 1]) * hit[1];
          if (cross.some((c) => Math.abs(c.sNew - sNew) < D)) continue;
          cross.push({ sNew, edge: e.id, sOld });
        }
      }
    }
    const stops: { s: number; node: RoadNode }[] = [{ s: 0, node: start }];
    // 같은 간선은 뒤쪽부터 잘라야 앞쪽 거리가 그대로다
    const byEdge = new Map<number, typeof cross>();
    for (const c of cross) byEdge.set(c.edge, [...(byEdge.get(c.edge) ?? []), c]);
    for (const [eid, list] of byEdge) {
      list.sort((p, q) => q.sOld - p.sOld);
      for (const c of list) {
        const e = this.edge(eid)!;
        stops.push({ s: c.sNew, node: this.split(e, c.sOld) });
      }
    }
    stops.push({ s: Lnew, node: end });
    stops.sort((p, q) => p.s - q.s);

    const made: number[] = [];
    for (let k = 1; k < stops.length; k++) {
      const a = stops[k - 1], b = stops[k];
      if (a.node.id === b.node.id || b.s - a.s < 0.8) continue;
      const sub = subPoly(pts, accNew, a.s, b.s);
      sub[0] = [a.node.x, a.node.z];
      sub[sub.length - 1] = [b.node.x, b.node.z];
      const e: RoadEdge = { id: this.roads.nextId++, a: a.node.id, b: b.node.id, grade, pts: resample(sub, ROAD_RULES.sampleStep), segs: [] };
      e.segs = newSegs(this.segCount(e));
      this.roads.edges.push(e);
      made.push(e.id);
      this.flatten(e);
    }
    this.changed(made);
    return made;
  }

  /** 길 철거 (남는 노드 정리) */
  remove(edgeId: number) {
    const R = this.roads;
    const e = this.edge(edgeId);
    if (!e) return;
    R.edges = R.edges.filter((x) => x.id !== edgeId);
    this.acc.delete(edgeId);
    R.nodes = R.nodes.filter((n) => R.edges.some((x) => x.a === n.id || x.b === n.id));
    this.changed([edgeId]);
  }

  /** 등급 올리기: 소로 → 중로 → 대로. 끝난 앞 단계는 그대로 */
  upgrade(edgeId: number): boolean {
    const e = this.edge(edgeId);
    if (!e) return false;
    const i = ROAD_ORDER.indexOf(e.grade);
    if (i >= ROAD_ORDER.length - 1) return false;
    const next = ROAD_ORDER[i + 1];
    // 넓어진 폭이 건물과 겹치면 안 된다
    const wide = this.plan(e.pts, next);
    if (wide.bad.some(Boolean)) return false;
    e.grade = next;
    for (const s of e.segs) { s.work = 0; s.delivered = {}; }
    this.flatten(e);
    this.changed([edgeId]);
    return true;
  }

  /** 구간 공정이 진행됨 → 완성 여부가 바뀌면 격자·버전 갱신 */
  progressed(e: RoadEdge, seg: number, completedNow: boolean) {
    if (completedNow) { this.rebuild(); this.version++; }
    this.bus.emit('roads:progress', { edge: e.id, seg });
  }

  /** 불러온 뒤: 격자 다시, 평탄화 다시 (지형은 시드로 새로 만들어지므로) */
  reapply() {
    for (const e of this.roads.edges) this.flatten(e);
    this.changed(this.roads.edges.map((e) => e.id));
  }

  /** 모든 길 지우기 (디버그 초기화) */
  clear() {
    const ids = this.roads.edges.map((e) => e.id);
    this.state.roads.nodes = [];
    this.state.roads.edges = [];
    this.acc.clear();
    this.changed(ids);
  }

  /** 모든 길 즉시 완성 (디버그) */
  completeAll(edgeIds?: number[]) {
    for (const e of this.roads.edges) {
      if (edgeIds && !edgeIds.includes(e.id)) continue;
      const n = roadGrade(e.grade).stages.length;
      for (const s of e.segs) { s.stage = n; s.work = 0; s.delivered = {}; }
    }
    this.changed(edgeIds ?? this.roads.edges.map((e) => e.id));
  }

  // ── 내부 ──────────────────────────

  private addNode(x: number, z: number): RoadNode {
    const n = { id: this.roads.nextId++, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
    this.roads.nodes.push(n);
    return n;
  }

  private segCount(e: RoadEdge) {
    return Math.max(1, Math.round(this.length(e) / ROAD_RULES.segmentLen));
  }

  /** 간선을 거리 s에서 잘라 노드를 만든다 (구간 진행은 가운데가 속한 옛 구간을 따른다) */
  private split(e: RoadEdge, s: number): RoadNode {
    const acc = this.lengths(e);
    const L = acc[acc.length - 1];
    const D = 0.6;
    if (s < D) return this.node(e.a)!;
    if (s > L - D) return this.node(e.b)!;
    const p = pointAt(e.pts, acc, s);
    const mid = this.addNode(p.x, p.z);
    const oldSegs = e.segs, oldN = oldSegs.length;
    const stageAt = (sx: number) => oldSegs[Math.min(oldN - 1, Math.floor((sx / L) * oldN))].stage;
    const first = subPoly(e.pts, acc, 0, s), second = subPoly(e.pts, acc, s, L);
    first[first.length - 1] = [mid.x, mid.z];
    second[0] = [mid.x, mid.z];
    const e2: RoadEdge = { id: this.roads.nextId++, a: mid.id, b: e.b, grade: e.grade, pts: resample(second, ROAD_RULES.sampleStep), segs: [] };
    e.b = mid.id;
    e.pts = resample(first, ROAD_RULES.sampleStep);
    this.acc.delete(e.id);
    const remap = (edge: RoadEdge, s0: number, s1: number) => {
      const n = this.segCount(edge);
      edge.segs = Array.from({ length: n }, (_, i) => ({ stage: stageAt(s0 + ((s1 - s0) * (i + 0.5)) / n), work: 0, delivered: {} }));
    };
    remap(e, 0, s);
    remap(e2, s, L);
    this.roads.edges.push(e2);
    return mid;
  }

  /** 길 아래 지형을 길 가운데 높이(앞뒤로 고른 값) 쪽으로 당긴다 */
  private flatten(e: RoadEdge) {
    const t = this.terrain;
    const w = roadGrade(e.grade).width / 2, m = ROAD_RULES.flattenMargin;
    const acc = this.lengths(e);
    const raw = e.pts.map(([x, z]) => t.heightAt(x, z));
    const K = 3;
    const smooth = raw.map((_, i) => {
      let s = 0, c = 0;
      for (let k = -K; k <= K; k++) { const j = i + k; if (j >= 0 && j < raw.length) { s += raw[j]; c++; } }
      return s / c;
    });
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of e.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const R = w + m;
    const i0 = Math.max(0, Math.floor((x0 - R + this.half) / t.cell)), i1 = Math.min(t.res - 1, Math.ceil((x1 + R + this.half) / t.cell));
    const j0 = Math.max(0, Math.floor((z0 - R + this.half) / t.cell)), j1 = Math.min(t.res - 1, Math.ceil((z1 + R + this.half) / t.cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const vx = i * t.cell - this.half, vz = j * t.cell - this.half;
        const p = nearestOnPoly(e.pts, vx, vz);
        if (p.d > R) continue;
        // 건물 밑은 건드리지 않는다
        if (this.occ.ownerOf(this.occ.cellOf(vx, vz))) continue;
        const k = Math.min(acc.length - 1, Math.max(0, Math.round(p.s / ROAD_RULES.sampleStep)));
        const target = smooth[Math.min(k, smooth.length - 1)];
        const old = t.heights[j * t.res + i];
        if (old < 0.3) continue;
        const wgt = ROAD_RULES.flatten * (p.d <= w ? 1 : 1 - (p.d - w) / m);
        t.heights[j * t.res + i] = old + (target - old) * wgt;
      }
    }
    this.bus.emit('terrain:changed', { x0: x0 - R, z0: z0 - R, x1: x1 + R, z1: z1 + R });
  }

  /** 격자 색인 다시: 계획 포함 / 완성 */
  rebuild() {
    this.surf.fill(0);
    this.planned.fill(0);
    for (const e of this.roads.edges) {
      const g = RANK[e.grade];
      const w = roadGrade(e.grade).width / 2;
      const acc = this.lengths(e);
      const L = acc[acc.length - 1], n = e.segs.length;
      for (let i = 0; i < e.pts.length; i++) {
        const [x, z] = e.pts[i];
        const done = this.segComplete(e, Math.min(n - 1, Math.floor((acc[i] / (L || 1)) * n)));
        const mark = (c: number) => {
          if (c < 0) return;
          if (this.planned[c] < g) this.planned[c] = g;
          if (done && this.surf[c] < g) this.surf[c] = g;
        };
        mark(this.cellOf(x, z));
        // 폭 안에 중심이 드는 칸
        const r = Math.ceil(w / this.cell);
        const ci = Math.floor((x + this.half) / this.cell), cj = Math.floor((z + this.half) / this.cell);
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          const gi = ci + di, gj = cj + dj;
          if (gi < 0 || gj < 0 || gi >= this.n || gj >= this.n) continue;
          const cx = -this.half + (gi + 0.5) * this.cell, cz = -this.half + (gj + 0.5) * this.cell;
          if (Math.hypot(cx - x, cz - z) <= w) mark(gj * this.n + gi);
        }
      }
    }
  }

  private changed(edges: number[]) {
    this.rebuild();
    this.version++;
    this.bus.emit('roads:changed', { edges });
  }
}

function newSegs(n: number): RoadSeg[] {
  return Array.from({ length: n }, () => ({ stage: 0, work: 0, delivered: {} }));
}

/** 꺾은선의 [s0, s1] 부분 */
function subPoly(pts: [number, number][], acc: number[], s0: number, s1: number): [number, number][] {
  const a = pointAt(pts, acc, s0), b = pointAt(pts, acc, s1);
  const out: [number, number][] = [[a.x, a.z]];
  for (let i = 0; i < pts.length; i++) if (acc[i] > s0 + 1e-6 && acc[i] < s1 - 1e-6) out.push(pts[i]);
  out.push([b.x, b.z]);
  return out;
}
