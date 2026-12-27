import { roadGrade, type RoadGradeId } from '../data/roads';

/**
 * 길 그래프 (순수 데이터 — 저장 대상).
 * 노드 = 끝점·교차점, 간선 = 두 노드를 잇는 길 하나 (꺾은선 pts, 1m 간격 점).
 * 길은 놓는 순간 완성된다 (공사 단계 없음).
 */
export interface RoadNode { id: number; x: number; z: number }

export interface RoadEdge {
  id: number;
  a: number;
  b: number;
  grade: RoadGradeId;
  /** 꺾은선 (첫 점 = 노드 a, 끝 점 = 노드 b) */
  pts: [number, number][];
  /** 다리면 다리 번호와 바닥 폭 (m) */
  bridge?: number;
  w?: number;
}

export interface RoadState {
  nodes: RoadNode[];
  edges: RoadEdge[];
  nextId: number;
}

export const emptyRoads = (): RoadState => ({ nodes: [], edges: [], nextId: 1 });

/**
 * 예전 세이브의 길 → 지금 형식.
 * 공사 구간(segs)이 있던 길(공사 중이든 끝났든)은 완성된 길로 바꾼다.
 */
export function migrateRoads(raw?: Partial<RoadState> | null): RoadState {
  const r = { ...emptyRoads(), ...(raw ?? {}) };
  const grades = ['small', 'medium', 'large'];
  const edges = (r.edges ?? []).filter((e) => e && Array.isArray(e.pts) && e.pts.length >= 2).map((e) => ({
    id: e.id, a: e.a, b: e.b,
    grade: (grades.includes(e.grade) ? e.grade : 'small') as RoadGradeId,
    pts: e.pts.map(([x, z]) => [x, z] as [number, number]),
    ...(e.bridge ? { bridge: e.bridge, w: e.w } : {}),
  }));
  const used = new Set(edges.flatMap((e) => [e.a, e.b]));
  const nodes = (r.nodes ?? []).filter((n) => used.has(n.id)).map((n) => ({ id: n.id, x: n.x, z: n.z }));
  const maxId = Math.max(0, ...nodes.map((n) => n.id), ...edges.map((e) => e.id));
  return { nodes, edges, nextId: Math.max(r.nextId ?? 1, maxId + 1) };
}

/** 길(다리) 폭 (m) */
export const edgeWidth = (e: RoadEdge) => e.w ?? roadGrade(e.grade).width;

/** 꺾은선 길이·누적 길이 */
export function polyLengths(pts: [number, number][]): number[] {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return acc;
}

/** 꺾은선 위 거리 s 지점 */
export function pointAt(pts: [number, number][], acc: number[], s: number): { x: number; z: number; dx: number; dz: number } {
  const L = acc[acc.length - 1];
  s = Math.max(0, Math.min(L, s));
  let i = 1;
  while (i < acc.length - 1 && acc[i] < s) i++;
  const seg = acc[i] - acc[i - 1] || 1;
  const t = (s - acc[i - 1]) / seg;
  const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
  const dx = (x1 - x0) / seg, dz = (z1 - z0) / seg;
  return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, dx, dz };
}

/** 균일 간격으로 다시 찍기 (끝점 포함) */
export function resample(pts: [number, number][], step: number): [number, number][] {
  const acc = polyLengths(pts);
  const L = acc[acc.length - 1];
  const n = Math.max(1, Math.round(L / step));
  const out: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const p = pointAt(pts, acc, (L * k) / n);
    out.push([Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100]);
  }
  return out;
}

/** 클릭한 점들 → 매끈한 곡선 (Catmull-Rom 스플라인) */
export function spline(ctrl: [number, number][], step: number): [number, number][] {
  if (ctrl.length < 2) return ctrl.slice();
  const dense: [number, number][] = [];
  const P = (i: number) => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / (step * 0.5)));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  dense.push(ctrl[ctrl.length - 1]);
  return resample(dense, step);
}

/** 점에서 꺾은선까지 가장 가까운 곳 */
export function nearestOnPoly(pts: [number, number][], x: number, z: number): { d: number; s: number; x: number; z: number } {
  let best = { d: Infinity, s: 0, x: 0, z: 0 };
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const vx = bx - ax, vz = bz - az;
    const L2 = vx * vx + vz * vz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
    const px = ax + vx * t, pz = az + vz * t;
    const d = Math.hypot(x - px, z - pz);
    const L = Math.sqrt(L2);
    if (d < best.d) best = { d, s: acc + L * t, x: px, z: pz };
    acc += L;
  }
  return best;
}

/** 두 선분 교차 (교차하면 각 선분 위 비율) */
export function segIntersect(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): [number, number] | null {
  const r1 = bx - ax, r2 = bz - az, s1 = dx - cx, s2 = dz - cz;
  const den = r1 * s2 - r2 * s1;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * s2 - (cz - az) * s1) / den;
  const u = ((cx - ax) * r2 - (cz - az) * r1) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}
