import type { ResourceId } from '../data/resources';
import { PLOT_TYPES, WALLS, type PlotTypeId, type WallId } from '../data/plots';

export type P2 = [number, number];

/** 담장 구간 하나 (둘레 거리 s0..s1) */
export interface WallSeg {
  s0: number;
  s1: number;
  /** 문 구간인가 */
  gate?: boolean;
  /** 진행 중인 단계 (stages 길이 = 완성, 문은 0 → 1) */
  stage: number;
  work: number;
  delivered: Partial<Record<ResourceId, number>>;
}

export interface WallState {
  type: WallId;
  /** 문 가운데의 둘레 거리 */
  gate: number;
  segs: WallSeg[];
}

/** 부지. 순수 데이터 — 저장 대상 */
export interface PlotState {
  id: number;
  type: PlotTypeId;
  /** 경계 (반시계/시계 어느 쪽이든) — 0번째 변이 길 쪽 정면 */
  poly: P2[];
  /** 정면 점 수 (poly 앞쪽 n개가 정면 꺾은선) */
  frontN: number;
  /** 넓이 (㎡) */
  area: number;
  wall: WallState;
  /** 길 없이 자동으로 만든 부지 (건물을 놓을 때·예전 세이브) */
  auto?: boolean;
}

export const emptyWall = (): WallState => ({ type: 'none', gate: 0, segs: [] });

/** 넓이 (신발끈 공식) */
export function polyArea(poly: P2[]) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length];
    a += x0 * z1 - x1 * z0;
  }
  return Math.abs(a) / 2;
}

export function inPoly(poly: P2[], x: number, z: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** 경계까지 가장 가까운 거리 */
export function distToEdges(poly: P2[], x: number, z: number) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** 둘레 누적 거리 (닫힌 꺾은선, 마지막 = 둘레 전체) */
export function perimeter(poly: P2[]) {
  const acc = [0];
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length];
    acc.push(acc[i] + Math.hypot(x1 - x0, z1 - z0));
  }
  return acc;
}

/** 닫힌 둘레의 [s0, s1] 부분 꺾은선 */
export function subPerimeter(poly: P2[], acc: number[], s0: number, s1: number): P2[] {
  const a = alongPerimeter(poly, acc, s0), b = alongPerimeter(poly, acc, s1);
  const out: P2[] = [[a.x, a.z]];
  for (let i = 0; i < poly.length; i++) if (acc[i] > s0 + 1e-6 && acc[i] < s1 - 1e-6) out.push(poly[i]);
  out.push([b.x, b.z]);
  return out;
}

/** 둘레 거리 s의 점과 진행 방향 */
export function alongPerimeter(poly: P2[], acc: number[], s: number): { x: number; z: number; dx: number; dz: number } {
  const L = acc[acc.length - 1];
  s = ((s % L) + L) % L;
  let i = 0;
  while (i < poly.length - 1 && acc[i + 1] < s) i++;
  const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length];
  const seg = acc[i + 1] - acc[i] || 1, t = (s - acc[i]) / seg;
  return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, dx: (x1 - x0) / seg, dz: (z1 - z0) / seg };
}

/** 예전 세이브의 부지 → 지금 형식 */
export function migratePlots(raw: unknown): PlotState[] {
  if (!Array.isArray(raw)) return [];
  const out: PlotState[] = [];
  for (const p of raw as Partial<PlotState>[]) {
    if (!p || typeof p.id !== 'number' || !Array.isArray(p.poly) || p.poly.length < 3) continue;
    const type = PLOT_TYPES.some((t) => t.id === p.type) ? p.type! : 'commoner';
    const w = p.wall;
    const wall: WallState = w && WALLS.some((x) => x.id === w.type) ? { type: w.type, gate: w.gate ?? 0, segs: Array.isArray(w.segs) ? w.segs.map((s) => ({ ...s, delivered: s.delivered ?? {} })) : [] } : emptyWall();
    out.push({ id: p.id, type, poly: p.poly as P2[], frontN: p.frontN ?? 2, area: polyArea(p.poly as P2[]), wall, auto: p.auto });
  }
  return out;
}
