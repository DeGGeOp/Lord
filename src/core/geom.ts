/** 2D 다각형 계산 (x, z 평면). 다각형은 꼭짓점 배열, 닫힘은 암묵적. 오목 다각형도 된다. */
export type P2 = [number, number];
export interface Box { x0: number; z0: number; x1: number; z1: number }

export function bboxOf(pts: readonly P2[], pad = 0): Box {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of pts) {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}
export const boxesOverlap = (a: Box, b: Box) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.z0 <= b.z1 && b.z0 <= a.z1;
export const boxUnion = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) });

/** 부호 있는 넓이 (신발끈) */
export function signedArea(p: readonly P2[]): number {
  let s = 0;
  for (let i = 0, n = p.length; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
export const area = (p: readonly P2[]) => Math.abs(signedArea(p));

export function centroid(p: readonly P2[]): P2 {
  let x = 0, z = 0;
  for (const q of p) { x += q[0]; z += q[1]; }
  return [x / p.length, z / p.length];
}

export function pointInPoly(x: number, z: number, p: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

const orient = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** 두 선분이 (끝점 접촉 제외하고) 교차하는가 */
export function segsCross(a: P2, b: P2, c: P2, d: P2, eps = 1e-9): boolean {
  const d1 = orient(c, d, a), d2 = orient(c, d, b), d3 = orient(a, b, c), d4 = orient(a, b, d);
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

export function segSegDist(a: P2, b: P2, c: P2, d: P2): number {
  if (segsCross(a, b, c, d)) return 0;
  return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}

export function pointSegDist(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const L = dx * dx + dz * dz;
  let t = L > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
}

/** 점에서 다각형 변까지 거리 (안쪽이어도 변까지) */
export function distToEdges(x: number, z: number, p: readonly P2[]): number {
  let d = Infinity;
  for (let i = 0, n = p.length; i < n; i++) d = Math.min(d, pointSegDist([x, z], p[i], p[(i + 1) % n]));
  return d;
}

/** 두 다각형이 겹치는가 (넓이가 겹침 — 변 교차 또는 한쪽이 다른 쪽 안). 오목 다각형도 된다 */
export function polysOverlap(a: readonly P2[], b: readonly P2[], ba?: Box, bb?: Box): boolean {
  if (!boxesOverlap(ba ?? bboxOf(a), bb ?? bboxOf(b))) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) if (segsCross(p, q, b[j], b[(j + 1) % b.length])) return true;
  }
  // 교차가 없으면: 한쪽이 다른 쪽 안 (꼭짓점 하나 + 변 가운데 하나로 확인 — 꼭짓점이 경계에 닿은 경우 대비)
  const inside = (u: readonly P2[], v: readonly P2[]) => u.some((pt, i) => {
    const nx = u[(i + 1) % u.length];
    return pointInPoly((pt[0] + nx[0]) / 2, (pt[1] + nx[1]) / 2, v);
  });
  return inside(a, b) || inside(b, a);
}

/** a가 b 안에 완전히 들어가는가 (margin: b 경계에서 떨어져야 하는 거리) */
export function polyInside(a: readonly P2[], b: readonly P2[], margin = 0): boolean {
  for (const p of a) if (!pointInPoly(p[0], p[1], b)) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const c = b[j], d = b[(j + 1) % b.length];
      if (segsCross(p, q, c, d)) return false;
      if (margin > 0 && segSegDist(p, q, c, d) < margin) return false;
    }
  }
  return true;
}

/** 다각형과 원이 겹치는가 */
export function polyCircle(p: readonly P2[], cx: number, cz: number, r: number): boolean {
  return pointInPoly(cx, cz, p) || distToEdges(cx, cz, p) < r;
}

/** 다각형과 굵은 꺾은선(반폭 hw)이 겹치는가 */
export function polyCapsules(p: readonly P2[], line: readonly P2[], hw: number, closed = false): boolean {
  const m = closed ? line.length : line.length - 1;
  for (let i = 0; i < m; i++) {
    const a = line[i], b = line[(i + 1) % line.length];
    if (pointInPoly(a[0], a[1], p)) return true;
    for (let j = 0; j < p.length; j++) if (segSegDist(a, b, p[j], p[(j + 1) % p.length]) < hw) return true;
  }
  return false;
}

/** 다각형 자기 교차 (이웃하지 않는 변끼리) */
export function selfIntersects(p: readonly P2[]): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segsCross(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** 가장 좁은 곳의 폭 (이웃하지 않는 변 사이 최소 거리 — 꼭짓점 기준 근사) */
export function minWidth(p: readonly P2[], skip = 2): number {
  const n = p.length;
  let w = Infinity;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const d = Math.min(Math.abs(i - j), n - Math.abs(i - j));
      if (d < skip) continue;
      w = Math.min(w, pointSegDist(p[i], p[j], p[(j + 1) % n]));
    }
  }
  return w;
}

/** 회전·이동: 로컬 (x, z) → 월드. a = 라디안 (건물 rot과 같은 꼴) */
export function xform(x: number, z: number, bx: number, bz: number, a: number): P2 {
  const c = Math.cos(a), s = Math.sin(a);
  return [bx + x * c + z * s, bz - x * s + z * c];
}
export const xformPoly = (p: readonly P2[], bx: number, bz: number, a: number): P2[] => p.map(([x, z]) => xform(x, z, bx, bz, a));
/** 월드 → 로컬 */
export function unxform(x: number, z: number, bx: number, bz: number, a: number): P2 {
  const c = Math.cos(a), s = Math.sin(a);
  const dx = x - bx, dz = z - bz;
  return [dx * c - dz * s, dx * s + dz * c];
}

export const rectPoly = (x0: number, z0: number, x1: number, z1: number): P2[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** 일반 다각형 바깥으로 d만큼 (변마다 평행 이동, 꼭짓점은 마이터 — 너무 길면 자름) */
export function offsetPoly(p: readonly P2[], d: number, miterLimit = 3): P2[] {
  const n = p.length;
  const s = Math.sign(signedArea(p)) || 1;
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const n1 = normal(a, b, s), n2 = normal(b, c, s);
    let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { out.push([b[0] + n1[0] * d, b[1] + n1[1] * d]); continue; }
    mx /= ml; mz /= ml;
    const cosH = mx * n1[0] + mz * n1[1];
    const len = Math.min(miterLimit, 1 / Math.max(cosH, 1e-3));
    out.push([b[0] + mx * d * len, b[1] + mz * d * len]);
  }
  return out;
}
/** 변 a→b의 바깥 법선 (s: 다각형 감김 부호) */
function normal(a: P2, b: P2, s: number): P2 {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const L = Math.hypot(dx, dz) || 1;
  // 반시계(s>0)이면 바깥은 오른쪽 (dz, -dx)
  return s > 0 ? [dz / L, -dx / L] : [-dz / L, dx / L];
}

/** 방향 맞춘 외접 사각형 (주어진 각도 기준) → 로컬 범위 */
export function localBounds(pts: readonly P2[], bx: number, bz: number, a: number): Box {
  return bboxOf(pts.map(([x, z]) => unxform(x, z, bx, bz, a)));
}

/** 다각형 안의 샘플 점 (간격 step) — 경사·높이 검사 */
export function samplesIn(p: readonly P2[], step: number): P2[] {
  const b = bboxOf(p);
  const out: P2[] = [];
  for (let z = b.z0 + step / 2; z < b.z1; z += step) {
    for (let x = b.x0 + step / 2; x < b.x1; x += step) if (pointInPoly(x, z, p)) out.push([x, z]);
  }
  if (!out.length) out.push(centroid(p));
  return out;
}

/** 각도 정규화 (-π, π] */
export function wrapAngle(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/** 2차 베지어 (a, 조절점 c, b)를 n조각으로 */
export function quadPts(a: P2, c: P2, b: P2, n: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}

/**
 * 가장 좁은 곳의 폭 — 경계를 step 간격으로 다시 찍고, 둘레를 따라 skip 이상 떨어진 점끼리의 최소 거리.
 * (촘촘한 곡선 꺾은선에서도 모서리 근처를 좁다고 잘못 보지 않는다)
 */
export function narrowest(p: readonly P2[], step: number, skip: number): number {
  return narrowestAt(p, step, skip).w;
}

/** narrowest + 가장 좁은 곳의 두 점 (문제 위치 표시) */
export function narrowestAt(p: readonly P2[], step: number, skip: number): { w: number; a: P2; b: P2 } {
  const q: P2[] = [], s: number[] = [];
  let acc = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.ceil(L / step));
    for (let j = 0; j < k; j++) { q.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]); s.push(acc + (L * j) / k); }
    acc += L;
  }
  let w = Infinity, a: P2 = p[0], b: P2 = p[0];
  for (let i = 0; i < q.length; i++)
    for (let j = i + 1; j < q.length; j++) {
      const d = Math.min(s[j] - s[i], acc - (s[j] - s[i]));
      if (d < skip) continue;
      const h = Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1]);
      if (h < w) { w = h; a = q[i]; b = q[j]; }
    }
  return { w, a, b };
}

/** 첫 번째 자기 교차 지점 (없으면 null) */
export function selfCrossAt(p: readonly P2[]): P2 | null {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = p[i], b = p[(i + 1) % n], c = p[j], d = p[(j + 1) % n];
      if (segsCross(a, b, c, d)) return segPoint(a, b, c, d);
    }
  }
  return null;
}

/** 두 선분(직선)의 교점 */
export function segPoint(a: P2, b: P2, c: P2, d: P2): P2 {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

/** 점에서 선분 위 가장 가까운 점 */
export function closestOnSeg(p: P2, a: P2, b: P2): { pt: P2; t: number; d: number } {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const L = dx * dx + dz * dz;
  const t = L > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0;
  const pt: P2 = [a[0] + dx * t, a[1] + dz * t];
  return { pt, t, d: Math.hypot(pt[0] - p[0], pt[1] - p[1]) };
}
