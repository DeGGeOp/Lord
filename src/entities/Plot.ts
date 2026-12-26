import type { Swid } from '../systems/SwiddenSystem';
import type { ResourceId } from '../data/resources';
import { PLOT_RULES, PLOT_TYPES, WALLS, type PlotTypeId, type WallId } from '../data/plots';
import { quadPts } from '../core/geom';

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
  /** 대문 겸 사랑채가 문을 대신함 (건물 uid) — 담장 문을 세우지 않고 그 건물 폭만큼 비운다 */
  gateBy?: number;
  /** 문 구간 폭 (gateBy일 때 건물 폭) */
  gateW?: number;
}

/**
 * 부지 변: 곧은 변 / 곡선 변(2차 곡선 조절점) / 길을 따르는 변(길 간선 s0..s1을 side 쪽으로 띄운 꺾은선).
 * 길 변의 pts는 시작 꼭짓점 ~ 끝 꼭짓점을 포함한다. road가 없어진 길이면 pts 그대로 고정.
 */
export type PlotEdge =
  | { k: 'line' }
  | { k: 'curve'; c: P2 }
  | { k: 'road'; road: number; s0: number; s1: number; side: number; pts: P2[] };

/** 부지. 순수 데이터 — 저장 대상 */
export interface PlotState {
  id: number;
  type: PlotTypeId;
  /** 꼭짓점 — verts[i] → verts[i+1]이 edges[i]. 0번째 변이 길 쪽 정면 */
  verts: P2[];
  edges: PlotEdge[];
  /** (계산값) 변을 꺾은선으로 풀어 낸 경계 — 판정·담장·그리기는 이것을 쓴다 */
  poly: P2[];
  /** 정면 점 수 (poly 앞쪽 n개가 정면 꺾은선) */
  frontN: number;
  /** 넓이 (㎡) */
  area: number;
  wall: WallState;
  /** 길 없이 자동으로 만든 부지 (건물을 놓을 때·예전 세이브) */
  auto?: boolean;
  /**
   * (확장 지점 — 아직 쓰지 않음) 이웃 부지 합치기: 변을 맞댄 부지들을 한 가구 부지로 묶을 때 묶인 부지 id.
   * ㄴ·ㄷ자 집터는 사각 부지 여럿을 합쳐서 만든다.
   */
  linkedPlots?: number[];
  /** (논·밭) 배정할 농사 일꾼 수 */
  farmers?: number;
  /** (화전) 태우기 단계 · 땅심 */
  swid?: Swid;
}

/** 변을 곧게 본 사각형(꼭짓점 4개)이 볼록한가 — 아니면 오목한 꼭짓점 번호, 꼬였으면 -2 */
export function quadConcave(v: readonly P2[]): number {
  const n = v.length;
  if (n !== 4) return -2;
  const cr = v.map((b, i) => {
    const a = v[(i + n - 1) % n], c = v[(i + 1) % n];
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  });
  const sum = cr.reduce((s, x) => s + x, 0);
  const sg = Math.sign(sum) || 1;
  // 볼록 = 모든 꺾임이 같은 쪽. 하나만 반대면 그 꼭짓점이 오목, 둘이면 꼬임
  const bad = cr.map((x, i) => (x * sg <= 1e-6 ? i : -1)).filter((i) => i >= 0);
  if (!bad.length) return -1;
  return bad.length === 1 ? bad[0] : -2;
}

/** 구형 부지 (예전 자유 다각형): 꼭짓점이 4개가 아니거나 오목·꼬인 사각형 → 모양 고치기 핸들 없음 */
export const isLegacyShape = (p: { verts: readonly P2[] }) => quadConcave(p.verts) !== -1;

export const emptyWall = (): WallState => ({ type: 'none', gate: 0, segs: [] });

/** 꼭짓점·변 → 경계 꺾은선 (곡선은 curveStep으로 나눔). frontN = 0번째 변의 점 수 */
export function buildPoly(verts: P2[], edges: PlotEdge[]): { poly: P2[]; frontN: number } {
  const poly: P2[] = [];
  let frontN = 2;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i], b = verts[(i + 1) % verts.length], e = edges[i] ?? { k: 'line' };
    let pts: P2[];
    if (e.k === 'curve') {
      const L = Math.hypot(e.c[0] - a[0], e.c[1] - a[1]) + Math.hypot(b[0] - e.c[0], b[1] - e.c[1]);
      pts = quadPts(a, e.c, b, Math.max(2, Math.ceil(L / PLOT_RULES.curveStep)));
    } else if (e.k === 'road' && e.pts.length >= 2) pts = [a, ...e.pts.slice(1, -1), b];
    else pts = [a, b];
    poly.push(...pts.slice(0, -1));
    if (i === 0) frontN = pts.length;
  }
  return { poly, frontN };
}

/** 꺾은선 단순화 (더글라스-포이커) */
export function simplify(pts: P2[], tol: number): P2[] {
  if (pts.length <= 2) return pts.slice();
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let best = -1, bi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    const d = Math.abs((pts[i][0] - a[0]) * dz - (pts[i][1] - a[1]) * dx) / L;
    if (d > best) { best = d; bi = i; }
  }
  if (best <= tol) return [a, b];
  return [...simplify(pts.slice(0, bi + 1), tol).slice(0, -1), ...simplify(pts.slice(bi), tol)];
}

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
  const L = acc[acc.length - 1];
  const a = alongPerimeter(poly, acc, s0), b = alongPerimeter(poly, acc, s1);
  const out: P2[] = [[a.x, a.z]];
  // s가 둘레를 넘어가면(한 바퀴 돌아 이어지는 구간) 다음 바퀴의 꼭짓점도
  for (let lap = Math.floor(s0 / L) - 1; lap <= Math.floor(s1 / L) + 1; lap++) {
    for (let i = 0; i < poly.length; i++) {
      const s = acc[i] + lap * L;
      if (s > s0 + 1e-6 && s < s1 - 1e-6) out.push(poly[i]);
    }
  }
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
    const wall: WallState = w && WALLS.some((x) => x.id === w.type) ? { type: w.type, gate: w.gate ?? 0, segs: Array.isArray(w.segs) ? w.segs.map((s) => ({ ...s, delivered: s.delivered ?? {} })) : [], gateBy: typeof w.gateBy === 'number' ? w.gateBy : undefined, gateW: typeof w.gateW === 'number' ? w.gateW : undefined } : emptyWall();
    let verts: P2[], edges: PlotEdge[];
    if (Array.isArray(p.verts) && Array.isArray(p.edges) && p.verts.length >= 3 && p.edges.length === p.verts.length) {
      verts = p.verts as P2[]; edges = p.edges as PlotEdge[];
    } else {
      // 예전(꺾은선만 저장): 정면 꺾은선은 고정된 길 변, 나머지는 단순화한 꼭짓점
      const poly = p.poly as P2[], fn = Math.max(2, Math.min(poly.length - 1, p.frontN ?? 2));
      const front = poly.slice(0, fn);
      const rest = simplify([poly[fn - 1], ...poly.slice(fn), poly[0]], PLOT_RULES.simplify).slice(1, -1);
      verts = [front[0], front[fn - 1], ...rest];
      edges = verts.map((_, i) => (i === 0 && fn > 2 ? { k: 'road', road: -1, s0: 0, s1: 0, side: 1, pts: front } : { k: 'line' }) as PlotEdge);
    }
    const { poly, frontN } = buildPoly(verts, edges);
    out.push({ id: p.id, type, verts, edges, poly, frontN, area: polyArea(poly), wall, auto: p.auto, farmers: typeof p.farmers === 'number' ? p.farmers : undefined, swid: p.swid && typeof p.swid.fert === 'number' ? { ...p.swid } : undefined });
  }
  return out;
}
