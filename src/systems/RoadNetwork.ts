import { PagedGrid } from '../core/PagedGrid';
import { FORT_OWNER } from '../data/walls';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { ResourceId } from '../data/resources';
import { ROAD_ORDER, ROAD_RULES, roadGrade, type RoadGradeId, type Surface } from '../data/roads';
import { edgeWidth, migrateRoads, nearestOnPoly, pointAt, polyLengths, resample, segIntersect, spline, type RoadEdge, type RoadNode, type RoadState } from '../entities/Road';
import type { Terrain } from '../world/Terrain';
import type { Occupancy } from './Occupancy';

export type Materials = Partial<Record<ResourceId, number>>;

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
  /** 설치 비용 (없으면 빈 객체) */
  cost: Materials;
  /** 끝점이 붙은 자리 */
  snapA: Snap | null;
  snapB: Snap | null;
}

const isBridge = (e: RoadEdge) => e.bridge !== undefined;
const SURF: Surface[] = ['ground', 'small', 'medium', 'large'];
const RANK: Record<Surface, number> = { ground: 0, small: 1, medium: 2, large: 3 };
const DEG = Math.PI / 180;

/**
 * 길 그래프 관리. 상태는 GameState.roads (순수 JSON), 여기는 규칙·색인.
 * - 길은 놓는 순간 완성된다 (공사 없음). 비용(data cost)이 있으면 놓을 때 창고에서 뺀다
 * - 놓기: 클릭한 점 → 스플라인 → 끝점 스냅(노드 / 길 중간·가장자리 → 그 자리를 잘라 노드) → 지나가는 길과 교차하면 양쪽을 잘라 노드
 * - 철거: 클릭한 지점 둘레 cutLength만 잘라 내기, 교차점~교차점 한 구간 지우기
 * - 2m 격자 색인: 칸마다 길 등급 (속도·길찾기·건물 겹침)
 * - 길 아래 지형을 살짝 평탄화
 */
export class RoadNetwork {
  /** 모양이 바뀔 때마다 증가 (길찾기·연결 캐시 무효화) */
  version = 1;
  readonly n: number;
  private half: number;
  private cell: number;
  /** 칸별 길 등급 (0 = 맨땅) */
  private grid: PagedGrid<Uint8Array>;
  private acc = new Map<number, number[]>();

  /** 비용 처리 (main이 창고에 잇는다): 낼 수 있는가 / 내기 / 돌려받기 */
  canPay: (m: Materials) => boolean = () => true;
  pay: (m: Materials) => void = () => {};
  refund: (m: Materials) => void = () => {};
  /** 이 자리에 길을 놓을 수 없는 이유 (부지 등, main이 잇는다) */
  blockAt: (x: number, z: number) => string | null = () => null;

  constructor(private state: GameState, private terrain: Terrain, private occ: Occupancy, private bus: EventBus) {
    this.n = occ.n;
    this.half = terrain.half;
    this.cell = occ.cell;
    this.grid = new PagedGrid(this.n, Uint8Array);
    occ.roadAt = (c) => c >= 0 && this.grid.get(c) > 0;
  }

  /** 격자 메모리 (바이트) */
  get bytes() { return this.grid.bytes; }
  get roads() { return this.state.roads; }
  node(id: number) { return this.roads.nodes.find((n) => n.id === id); }
  edge(id: number) { return this.roads.edges.find((e) => e.id === id); }
  /** 노드에 붙은 간선 */
  edgesAt(id: number) { return this.roads.edges.filter((e) => e.a === id || e.b === id); }

  /** 간선 누적 길이 (캐시) */
  lengths(e: RoadEdge): number[] {
    let a = this.acc.get(e.id);
    if (!a || a.length !== e.pts.length) this.acc.set(e.id, (a = polyLengths(e.pts)));
    return a;
  }
  length(e: RoadEdge) { const a = this.lengths(e); return a[a.length - 1]; }

  // ── 질의 ──────────────────────────

  cellOf(x: number, z: number) { return this.occ.cellOf(x, z); }
  surfaceAt(x: number, z: number): Surface { const c = this.cellOf(x, z); return c < 0 ? 'ground' : SURF[this.grid.get(c)]; }
  surfaceOfCell(c: number): Surface { return SURF[this.grid.get(c)]; }
  roadAt(x: number, z: number) { const c = this.cellOf(x, z); return c >= 0 && this.grid.get(c) > 0; }

  private boxes = new Map<number, { pts: RoadEdge['pts']; n: number; ver: number; b: [number, number, number, number] }>();
  private boxOf(e: RoadEdge) {
    const c = this.boxes.get(e.id);
    if (c && c.pts === e.pts && c.n === e.pts.length && c.ver === this.version) return c.b;
    const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of e.pts) { if (x < b[0]) b[0] = x; if (z < b[1]) b[1] = z; if (x > b[2]) b[2] = x; if (z > b[3]) b[3] = z; }
    if (this.boxes.size > this.roads.edges.length * 2 + 64) this.boxes.clear();
    this.boxes.set(e.id, { pts: e.pts, n: e.pts.length, ver: this.version, b });
    return b;
  }

  /** 가장 가까운 길 (가장자리까지의 거리 d, 가운데선까지 dc) */
  nearest(x: number, z: number, maxD = Infinity, skip?: (e: RoadEdge) => boolean): { edge: RoadEdge; d: number; dc: number; x: number; z: number; s: number } | null {
    let best: { edge: RoadEdge; d: number; dc: number; x: number; z: number; s: number } | null = null;
    for (const e of this.roads.edges) {
      if (skip?.(e)) continue;
      // 테두리 상자까지도 지금 찾은 것보다 멀면 꺾은선을 훑지 않는다
      const b = this.boxOf(e), w = edgeWidth(e) / 2;
      const bx = Math.max(b[0] - x, x - b[2], 0), bz = Math.max(b[1] - z, z - b[3], 0);
      if (Math.sqrt(bx * bx + bz * bz) - w > Math.min(maxD, best ? best.d : Infinity)) continue;
      const p = nearestOnPoly(e.pts, x, z);
      const d = Math.max(0, p.d - w);
      if (d <= maxD && (!best || d < best.d || (d === best.d && p.d < best.dc))) best = { edge: e, d, dc: p.d, x: p.x, z: p.z, s: p.s };
    }
    return best;
  }

  /** 클릭한 곳의 길 */
  pick(x: number, z: number): RoadEdge | null {
    return this.nearest(x, z, 0.6)?.edge ?? null;
  }

  /** 끝점 스냅: 가까운 노드 → 길 중간 (길 위·가장자리 근처 포함) */
  snap(x: number, z: number): Snap | null {
    const D = ROAD_RULES.snapDist;
    let bn: RoadNode | null = null, bd = Infinity;
    for (const n of this.roads.nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d > D + 4) continue;
      const w = Math.max(...this.edgesAt(n.id).map((e) => edgeWidth(e) / 2), 0);
      if (d < D + w && d < bd) { bd = d; bn = n; }
    }
    // 다리는 양 끝(다리머리)에만 붙는다
    const r = this.nearest(x, z, D, isBridge);
    // 노드보다 길 중간이 확실히 더 가까우면 길 중간
    if (bn && (!r || bd <= r.dc + 1.2)) return { x: bn.x, z: bn.z, node: bn.id };
    if (r) return { x: r.x, z: r.z, edge: r.edge.id, s: r.s };
    return null;
  }

  // ── 놓기 ──────────────────────────

  /** 설치 비용 (길이 × 1m당) */
  costOf(grade: RoadGradeId, length: number): Materials {
    const out: Materials = {};
    for (const [k, v] of Object.entries(roadGrade(grade).cost) as [ResourceId, number][]) if (v > 0) out[k] = Math.ceil(v * length);
    return out;
  }

  /** 미리보기: 급경사·물·건물·맵 밖·너무 비스듬한 교차는 빨강 */
  plan(ctrl: [number, number][], grade: RoadGradeId, opts: { snapEnds?: boolean; snapA?: boolean; snapB?: boolean } = {}): RoadPlan {
    let pts = ctrl.length >= 2 ? spline(ctrl, ROAD_RULES.sampleStep) : ctrl.slice();
    const snapEnds = opts.snapEnds ?? true;
    const sA = (opts.snapA ?? snapEnds) && pts.length >= 2 ? this.snap(pts[0][0], pts[0][1]) : null;
    const sB = (opts.snapB ?? snapEnds) && pts.length >= 2 ? this.snap(pts[pts.length - 1][0], pts[pts.length - 1][1]) : null;
    if (sA) pts[0] = [sA.x, sA.z];
    if (sB) pts[pts.length - 1] = [sB.x, sB.z];
    if (pts.length >= 2) pts = resample(pts, ROAD_RULES.sampleStep);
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
        if (t.isWater(px, pz, true)) { reason ||= '물에 닿음'; return true; }
        if (k === 0 && this.occ.coreNear(px, pz, w)) { reason ||= '건물과 겹침'; return true; }
        const wo = this.occ.ownerOf(this.occ.cellOf(px, pz));
        // 성벽은 지날 수 있다 (그 자리에 성문이 난다 — main fortRoad)
        if (wo < 0 && wo > -FORT_OWNER) { reason ||= '담장과 겹침'; return true; }
        const why = this.blockAt(px, pz);
        if (why) { reason ||= why; return true; }
      }
      const h0 = t.heightAt(prev[0], prev[1]), h1 = t.heightAt(next[0], next[1]);
      const along = Math.abs(h1 - h0) / Math.max(L, 0.5);
      if (along > ROAD_RULES.maxSlope || t.slopeAt(x, z) > ROAD_RULES.maxSlope * 1.6) { reason ||= '경사가 너무 급함'; return true; }
      return false;
    });
    // 너무 비스듬히 만나는 곳 (끝점 스냅·지나가는 교차)
    if (pts.length >= 3) {
      const sharp = (why: string, i0: number, i1: number) => {
        for (let i = Math.max(0, i0); i <= Math.min(pts.length - 1, i1); i++) bad[i] = true;
        reason ||= why;
      };
      const msg = `너무 비스듬히 만남 (${ROAD_RULES.minJunctionAngle}° 미만)`;
      const k = Math.min(3, pts.length - 1);
      if (sA && this.junctionTooSharp(sA, pts[k][0] - pts[0][0], pts[k][1] - pts[0][1])) sharp(msg, 0, 3);
      const n = pts.length - 1;
      if (sB && this.junctionTooSharp(sB, pts[n - k][0] - pts[n][0], pts[n - k][1] - pts[n][1])) sharp(msg, n - 3, n);
      for (const c of this.crossings(pts, polyLengths(pts))) if (isBridge(this.edge(c.edge)!)) sharp('다리와 겹침', c.i - 2, c.i + 2); else if (c.angle < ROAD_RULES.minJunctionAngle * DEG) sharp(msg, c.i - 2, c.i + 2);
    }
    const acc = polyLengths(pts);
    const length = acc[acc.length - 1] ?? 0;
    const cost = this.costOf(grade, length);
    let ok = pts.length >= 2 && length >= 1.5 && !bad.some(Boolean);
    if (length < 1.5) reason ||= '너무 짧음';
    if (ok && !this.canPay(cost)) { ok = false; reason = '자원이 모자람'; }
    return { pts, bad, ok, reason, length, cost, snapA: sA, snapB: sB };
  }

  /** 스냅 자리에서 새 길 방향 (dx,dz)이 기존 길과 너무 비스듬한가 */
  private junctionTooSharp(s: Snap, dx: number, dz: number) {
    const min = ROAD_RULES.minJunctionAngle * DEG;
    const a = Math.atan2(dz, dx);
    const diff = (b: number) => { const d = Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))); return d; };
    if (s.node !== undefined) {
      for (const e of this.edgesAt(s.node)) {
        const [ux, uz] = this.leaveDir(e, s.node);
        if (diff(Math.atan2(uz, ux)) < min) return true;
      }
      return false;
    }
    if (s.edge !== undefined) {
      const e = this.edge(s.edge)!;
      const p = pointAt(e.pts, this.lengths(e), s.s!);
      const b = Math.atan2(p.dz, p.dx);
      return diff(b) < min || diff(b + Math.PI) < min;
    }
    return false;
  }

  /** 노드에서 간선을 따라 나가는 방향 (단위, 2m 앞을 본다) */
  leaveDir(e: RoadEdge, nodeId: number): [number, number] {
    const acc = this.lengths(e), L = acc[acc.length - 1];
    const k = Math.min(2, L);
    const from = e.a === nodeId ? pointAt(e.pts, acc, 0) : pointAt(e.pts, acc, L);
    const to = e.a === nodeId ? pointAt(e.pts, acc, k) : pointAt(e.pts, acc, L - k);
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
    return [dx / d, dz / d];
  }

  /** 새 꺾은선이 기존 길과 엇갈리는 곳 (끝점 근처 제외) */
  private crossings(pts: [number, number][], accNew: number[]) {
    const Lnew = accNew[accNew.length - 1];
    const D = 0.8;
    const out: { sNew: number; edge: number; sOld: number; angle: number; i: number }[] = [];
    for (const e of this.roads.edges) {
      const ae = this.lengths(e);
      for (let i = 1; i < pts.length; i++) {
        for (let j = 1; j < e.pts.length; j++) {
          const hit = segIntersect(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], e.pts[j - 1][0], e.pts[j - 1][1], e.pts[j][0], e.pts[j][1]);
          if (!hit) continue;
          const sNew = accNew[i - 1] + (accNew[i] - accNew[i - 1]) * hit[0];
          if (sNew < D || sNew > Lnew - D) continue;
          const sOld = ae[j - 1] + (ae[j] - ae[j - 1]) * hit[1];
          if (out.some((c) => Math.abs(c.sNew - sNew) < ROAD_RULES.snapDist)) continue;
          const a1 = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
          const a2 = Math.atan2(e.pts[j][1] - e.pts[j - 1][1], e.pts[j][0] - e.pts[j - 1][0]);
          let ang = Math.abs(Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2)));
          ang = Math.min(ang, Math.PI - ang);
          out.push({ sNew, edge: e.id, sOld, angle: ang, i });
        }
      }
    }
    return out;
  }

  /** 길을 놓는다 (즉시 완성). 만든 간선 id들 — 못 놓으면 빈 배열 */
  commit(ctrl: [number, number][], grade: RoadGradeId): number[] {
    const plan = this.plan(ctrl, grade);
    if (!plan.ok) return [];
    this.pay(plan.cost);
    const pts = plan.pts;
    const accNew = polyLengths(pts);
    const Lnew = accNew[accNew.length - 1];

    // 끝점 노드 (스냅이면 기존 노드 / 기존 길을 자른 노드)
    const endNode = (s: Snap | null, x: number, z: number): RoadNode => {
      if (s?.node !== undefined) return this.node(s.node)!;
      if (s?.edge !== undefined) {
        // 앞 끝점이 같은 길을 이미 잘랐을 수 있으니 지금 그 자리의 간선을 다시 찾는다
        const r = this.nearest(x, z, 0);
        if (r && r.dc < 0.05) return this.split(r.edge, r.s);
      }
      return this.addNode(x, z);
    };
    const start = endNode(plan.snapA, pts[0][0], pts[0][1]);
    const end = endNode(plan.snapB, pts[pts.length - 1][0], pts[pts.length - 1][1]);
    pts[0] = [start.x, start.z];
    pts[pts.length - 1] = [end.x, end.z];

    // 기존 길과 교차 → 양쪽을 자른다 (같은 간선은 뒤쪽부터 잘라야 앞쪽 거리가 그대로다)
    const cross = this.crossings(pts, accNew);
    const stops: { s: number; node: RoadNode }[] = [{ s: 0, node: start }];
    const byEdge = new Map<number, typeof cross>();
    for (const c of cross) byEdge.set(c.edge, [...(byEdge.get(c.edge) ?? []), c]);
    for (const [eid, list] of byEdge) {
      list.sort((p, q) => q.sOld - p.sOld);
      for (const c of list) stops.push({ s: c.sNew, node: this.split(this.edge(eid)!, c.sOld) });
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
      const e: RoadEdge = { id: this.roads.nextId++, a: a.node.id, b: b.node.id, grade, pts: resample(sub, ROAD_RULES.sampleStep) };
      this.roads.edges.push(e);
      made.push(e.id);
      this.flatten(e);
    }
    this.changed(made);
    return made;
  }

  // ── 다리 (systems/BridgeSystem이 부른다) ──────

  /** 다리 간선: 두 다리머리를 잇는 곧은 줄. 땅을 고르지 않고, 자르거나 등급을 올릴 수 없다 */
  addBridge(bridge: number, a: [number, number], b: [number, number], grade: RoadGradeId, w: number): RoadEdge {
    const at = ([x, z]: [number, number]) => this.roads.nodes.find((n) => Math.hypot(n.x - x, n.z - z) < 0.05) ?? this.addNode(x, z);
    const A = at(a), B = at(b);
    const e: RoadEdge = { id: this.roads.nextId++, a: A.id, b: B.id, grade, pts: resample([[A.x, A.z], [B.x, B.z]], ROAD_RULES.sampleStep), bridge, w };
    this.roads.edges.push(e);
    this.changed([e.id]);
    return e;
  }
  bridgeEdge(bridge: number) { return this.roads.edges.find((e) => e.bridge === bridge); }
  removeBridge(bridge: number) {
    const e = this.bridgeEdge(bridge);
    if (!e) return;
    this.dropEdge(e.id);
    this.cleanNodes();
    this.changed([e.id]);
  }

  // ── 철거 ──────────────────────────

  /** 간선 하나 통째로 지우기 (남는 노드 정리) */
  remove(edgeId: number) {
    const e = this.edge(edgeId);
    if (!e) return;
    this.refundLength(e.grade, this.length(e));
    this.dropEdge(edgeId);
    this.cleanNodes();
    this.changed([edgeId]);
  }

  /** 교차점(또는 끝)에서 교차점(또는 끝)까지 — 두 길만 만나는 이음매는 지나간다 */
  spanOf(edgeId: number): number[] {
    const out = new Set<number>([edgeId]);
    const walk = (e: RoadEdge, from: number) => {
      let cur = e, node = cur.a === from ? cur.b : cur.a;
      for (;;) {
        const next = this.edgesAt(node).filter((x) => x.id !== cur.id);
        if (next.length !== 1 || isBridge(next[0]) || out.has(next[0].id)) return;
        cur = next[0];
        out.add(cur.id);
        node = cur.a === node ? cur.b : cur.a;
      }
    };
    const e = this.edge(edgeId);
    if (!e) return [];
    walk(e, e.a);
    walk(e, e.b);
    return [...out];
  }

  /** 한 구간 전체 철거 (Shift+클릭) */
  removeSpan(edgeId: number) {
    const at = this.edge(edgeId);
    if (!at || isBridge(at)) return [];
    const ids = this.spanOf(edgeId);
    for (const id of ids) { const e = this.edge(id); if (e) this.refundLength(e.grade, this.length(e)); this.dropEdge(id); }
    this.cleanNodes();
    this.changed(ids);
    return ids;
  }

  /** 잘라 낼 구간 [s0, s1] (미리보기·철거 공용). 짧게 남는 토막은 함께 */
  cutRange(e: RoadEdge, s: number, len = ROAD_RULES.cutLength): [number, number] {
    const L = this.length(e), m = ROAD_RULES.minPieceLength;
    let s0 = Math.max(0, s - len / 2), s1 = Math.min(L, s + len / 2);
    if (s0 < m) s0 = 0;
    if (L - s1 < m) s1 = L;
    return [s0, s1];
  }

  /** 클릭한 지점(s)을 가운데로 cutLength만큼 잘라 낸다. 남은 토막이 짧으면 함께 지운다 */
  cut(edgeId: number, s: number, len = ROAD_RULES.cutLength): number[] {
    const e = this.edge(edgeId);
    if (!e || isBridge(e)) return [];
    const acc = this.lengths(e), L = acc[acc.length - 1];
    const [s0, s1] = this.cutRange(e, s, len);
    this.refundLength(e.grade, s1 - s0);
    this.dropEdge(e.id);
    const made: number[] = [];
    const piece = (a0: number, a1: number, fromNode: number | null, toNode: number | null) => {
      if (a1 - a0 < ROAD_RULES.minPieceLength) return;
      const sub = subPoly(e.pts, acc, a0, a1);
      const na = fromNode ?? this.addNode(sub[0][0], sub[0][1]).id;
      const nb = toNode ?? this.addNode(sub[sub.length - 1][0], sub[sub.length - 1][1]).id;
      const A = this.node(na)!, B = this.node(nb)!;
      sub[0] = [A.x, A.z];
      sub[sub.length - 1] = [B.x, B.z];
      const ne: RoadEdge = { id: this.roads.nextId++, a: na, b: nb, grade: e.grade, pts: resample(sub, ROAD_RULES.sampleStep) };
      this.roads.edges.push(ne);
      made.push(ne.id);
    };
    piece(0, s0, e.a, null);
    piece(s1, L, null, e.b);
    this.cleanNodes();
    this.changed([edgeId, ...made]);
    return made;
  }

  // ── 등급 ──────────────────────────

  /** 등급 올리기: 소로 → 중로 → 대로 (차액 없이 새 등급 비용 전부) */
  upgrade(edgeId: number): boolean {
    const e = this.edge(edgeId);
    if (!e || isBridge(e)) return false;
    const i = ROAD_ORDER.indexOf(e.grade);
    if (i >= ROAD_ORDER.length - 1) return false;
    const next = ROAD_ORDER[i + 1];
    const wide = this.plan(e.pts, next, { snapEnds: false });
    if (wide.bad.some(Boolean) || !this.canPay(wide.cost)) return false;
    this.pay(wide.cost);
    e.grade = next;
    this.flatten(e);
    this.changed([edgeId]);
    return true;
  }

  /** 불러온 뒤: 예전 형식 정리(공사 중이던 길 → 완성), 평탄화·격자 다시 */
  load(raw?: Partial<RoadState> | null) {
    this.state.roads = migrateRoads(raw);
    this.acc.clear();
    for (const e of this.roads.edges) if (!isBridge(e)) this.flatten(e);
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

  // ── 내부 ──────────────────────────

  private addNode(x: number, z: number): RoadNode {
    const n = { id: this.roads.nextId++, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
    this.roads.nodes.push(n);
    return n;
  }

  private dropEdge(id: number) {
    this.state.roads.edges = this.roads.edges.filter((x) => x.id !== id);
    this.acc.delete(id);
  }

  private cleanNodes() {
    const R = this.state.roads;
    R.nodes = R.nodes.filter((n) => R.edges.some((x) => x.a === n.id || x.b === n.id));
  }

  private refundLength(grade: RoadGradeId, len: number) {
    const r = ROAD_RULES.refundRate;
    if (r <= 0) return;
    const c = this.costOf(grade, len);
    const back: Materials = {};
    for (const [k, v] of Object.entries(c) as [ResourceId, number][]) if (Math.floor(v * r) > 0) back[k] = Math.floor(v * r);
    if (Object.keys(back).length) this.refund(back);
  }

  /** 간선을 거리 s에서 잘라 노드를 만든다 */
  private split(e: RoadEdge, s: number): RoadNode {
    const acc = this.lengths(e);
    const L = acc[acc.length - 1];
    const D = 0.6;
    if (s < D) return this.node(e.a)!;
    if (s > L - D) return this.node(e.b)!;
    const p = pointAt(e.pts, acc, s);
    const mid = this.addNode(p.x, p.z);
    const first = subPoly(e.pts, acc, 0, s), second = subPoly(e.pts, acc, s, L);
    first[first.length - 1] = [mid.x, mid.z];
    second[0] = [mid.x, mid.z];
    const e2: RoadEdge = { id: this.roads.nextId++, a: mid.id, b: e.b, grade: e.grade, pts: resample(second, ROAD_RULES.sampleStep) };
    e.b = mid.id;
    e.pts = resample(first, ROAD_RULES.sampleStep);
    this.acc.delete(e.id);
    this.roads.edges.push(e2);
    return mid;
  }

  /** 길 아래 지형을 길 가운데 높이(앞뒤로 고른 값) 쪽으로 당긴다 */
  /** 평탄화하지 않을 자리 (main: 축대·깎은 터) */
  keepGround: (x: number, z: number) => boolean = () => false;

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
        if (this.occ.ownerOf(this.occ.cellOf(vx, vz))) continue;
        const k = Math.min(acc.length - 1, Math.max(0, Math.round(p.s / ROAD_RULES.sampleStep)));
        const target = smooth[Math.min(k, smooth.length - 1)];
        if (this.keepGround(i * t.cell - t.half, j * t.cell - t.half)) continue;
        const old = t.vertexY(j * t.res + i);
        // 물속 바닥은 돋우지 않는다 (물가 길이 강을 메우지 않게)
        if (old < 0.3 || t.isWater(vx, vz, true)) continue;
        const wgt = ROAD_RULES.flatten * (p.d <= w ? 1 : 1 - (p.d - w) / m);
        t.setVertexY(j * t.res + i, old + (target - old) * wgt);
      }
    }
    this.bus.emit('terrain:changed', { x0: x0 - R, z0: z0 - R, x1: x1 + R, z1: z1 + R });
  }

  /** 격자 색인 다시 (+ 점유 검사용 길 모양) */
  rebuild() {
    this.occ.setRoads(this.roads.edges.map((e) => ({ id: e.id, pts: e.pts, hw: edgeWidth(e) / 2 })));
    this.grid.clear();
    for (const e of this.roads.edges) {
      const g = RANK[e.grade];
      const w = edgeWidth(e) / 2;
      const r = Math.ceil(w / this.cell);
      for (const [x, z] of e.pts) {
        const mark = (c: number) => { if (c >= 0 && this.grid.get(c) < g) this.grid.set(c, g); };
        mark(this.cellOf(x, z));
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

/** 꺾은선의 [s0, s1] 부분 */
export function subPoly(pts: [number, number][], acc: number[], s0: number, s1: number): [number, number][] {
  const a = pointAt(pts, acc, s0), b = pointAt(pts, acc, s1);
  const out: [number, number][] = [[a.x, a.z]];
  for (let i = 0; i < pts.length; i++) if (acc[i] > s0 + 1e-6 && acc[i] < s1 - 1e-6) out.push(pts[i]);
  out.push([b.x, b.z]);
  return out;
}
