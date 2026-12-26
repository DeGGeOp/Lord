import type { P2 } from '../core/geom';
import type { Layout, Rect } from './BuildingLayout';

/** 높은 기단: 낮은 쪽 높이 h, 입구 앞 돌계단(run = 나간 거리, drop = 내려간 높이) · 더 드는 석재·노동 */
export interface Podium { h: number; run: number; drop: number; stone: number; work: number }

const inRect = (r: Rect, x: number, z: number) => x > r.x0 - 1e-4 && x < r.x1 + 1e-4 && z > r.z0 - 1e-4 && z < r.z1 + 1e-4;

/** 입구에서 바깥으로 나가 터(기단·계단·소품 자리)를 벗어나는 점 (로컬) · 바깥 방향 · 계단 폭 */
export function podiumStair(L: Layout): { p: P2; n: P2; w: number } {
  const e = L.entrance;
  let d = 0;
  while (d < 14 && L.occupancy.some((r) => inRect(r, e.p[0] + e.n[0] * d, e.p[1] + e.n[1] * d))) d += 0.05;
  return { p: [e.p[0] + e.n[0] * d, e.p[1] + e.n[1] * d], n: [e.n[0], e.n[1]], w: Math.max(1.6, Math.min(e.width, 3)) };
}

/** 터 둘레 변 (로컬, 바깥 방향 n) — 다른 네모 안에 드는 토막은 뺀다 */
export function podiumEdges(L: Layout, step = 0.75): { a: P2; b: P2; n: P2 }[] {
  const out: { a: P2; b: P2; n: P2 }[] = [];
  L.occupancy.forEach((r, i) => {
    // 떨어진 소품 자리(뒷간·깃대 같은 작은 네모)는 두르지 않는다
    if ((r.x1 - r.x0) * (r.z1 - r.z0) < 9 && !L.occupancy.some((q, j) => j !== i && q.x0 <= r.x1 + 0.1 && q.x1 >= r.x0 - 0.1 && q.z0 <= r.z1 + 0.1 && q.z1 >= r.z0 - 0.1)) return;
    const sides: [P2, P2, P2][] = [[[r.x0, r.z1], [r.x1, r.z1], [0, 1]], [[r.x1, r.z1], [r.x1, r.z0], [1, 0]], [[r.x1, r.z0], [r.x0, r.z0], [0, -1]], [[r.x0, r.z0], [r.x0, r.z1], [-1, 0]]];
    for (const [a, b, n] of sides) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(len / step));
      for (let k = 0; k < m; k++) {
        const A: P2 = [a[0] + ((b[0] - a[0]) * k) / m, a[1] + ((b[1] - a[1]) * k) / m], B: P2 = [a[0] + ((b[0] - a[0]) * (k + 1)) / m, a[1] + ((b[1] - a[1]) * (k + 1)) / m];
        const x = (A[0] + B[0]) / 2 + n[0] * 0.08, z = (A[1] + B[1]) / 2 + n[1] * 0.08;
        if (L.occupancy.some((q, j) => j !== i && inRect(q, x, z))) continue;
        out.push({ a: A, b: B, n });
      }
    }
  });
  return out;
}
