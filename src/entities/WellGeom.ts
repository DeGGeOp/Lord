import { WELL } from '../data/water';
import { resolveSpec, resolveVariant, type BuildingDef } from '../data/buildings/types';
import type { Layout, P2, Rect } from './BuildingLayout';

/**
 * 우물 평면 (건물 로컬, 순수 계산). 한옥 평면 계산기(BuildingLayout) 대신 쓰는 같은 꼴의 Layout.
 * - outline: 몸체를 감싼 육각형 (건설 일꾼 둘레 길·작업 지점이 이것으로 생긴다)
 * - pillars: 기둥 자리 (작업 지점이 기둥과 겹치지 않게)
 * - core: 몸체 + 기둥 원 (겹침 불가), clearPoly: 물 긷는 자리 둘레 (비워 둔다), eave: 지붕 처마
 * 좌표: 원점 = 우물 가운데, +Z = 정면, +X = 오른쪽. 기둥은 ±X.
 */

/** 반지름 r 원을 n각형으로 (실내가 오른쪽인 진행 = 시계 방향) */
export function circlePoly(r: number, n = 16, phase = 0): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = phase - (i / n) * Math.PI * 2;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/** 기둥 자리 (로컬) */
export function wellPosts(): P2[] {
  const x = WELL.outerR + WELL.post.gap;
  if (WELL.post.n === 4) return [[x, -0.35], [x, 0.35], [-x, -0.35], [-x, 0.35]];
  return [[x, 0], [-x, 0]];
}

/** 물 긷는 자리 (로컬): 사람 발 자리, 받침돌 자리, 바라보는 점(우물 가운데 쪽) */
export interface WellSpot { x: number; z: number; sx: number; sz: number; fx: number; fz: number; ang: number }

export function wellSpots(): WellSpot[] {
  return WELL.spots.map((deg) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const x = c * WELL.spotR, z = s * WELL.spotR;
    // 사람 오른쪽 = 우물을 볼 때 오른쪽 (바라보는 방향 -c,-s → 오른쪽은 (s,-c)·-1)
    const rx = -s, rz = c;
    const R = WELL.restStone;
    return { x, z, sx: x + rx * R.side - c * R.fwd, sz: z + rz * R.side - s * R.fwd, fx: 0, fz: 0, ang: a };
  });
}

const bbox = (pts: P2[]): Rect => ({
  x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])),
  z0: Math.min(...pts.map((p) => p[1])), z1: Math.max(...pts.map((p) => p[1])),
});

export function wellLayout(def: BuildingDef, variantId: string | undefined, seed: number): Layout {
  const variant = resolveVariant(def, variantId);
  const spec = resolveSpec(def);
  const W = WELL;
  // 육각형 꼭짓점이 ±X(기둥 쪽)에 오게 — 변 가운데가 정면·뒤·대각에 온다
  const outline = circlePoly(W.outerR / Math.cos(Math.PI / 6), 6, 0);
  const posts = wellPosts();
  const core = [circlePoly(W.coreR, 16, Math.PI / 16)];
  const clearPoly = circlePoly(W.clearR, 16, Math.PI / 16);
  const rx = W.roof.span / 2 + W.eaveMargin, rz = W.roof.depth / 2 + W.eaveMargin;
  const eave: P2[] = [[rx, -rz], [rx, rz], [-rx, rz], [-rx, -rz]].reverse() as P2[];
  const site = bbox([...clearPoly, ...eave]);
  const r = Math.max(0, Math.min(0.999, ((seed >>> 0) % 997) / 997));
  return {
    variant, spec, maruSpec: { type: 'none' }, masses: [],
    outline, pillars: posts, facades: [], cells: [],
    foundation: circlePoly(W.outerR, 16), foundationRects: [bbox(circlePoly(W.outerR, 16))],
    maru: [], doors: [], maruHeight: 0, props: [],
    occupancy: [bbox(core[0])], core, eave, clearPoly, clearance: [],
    site, entrance: { p: [0, W.coreR], n: [0, 1], width: 1.2 },
    center: [0, 0],
    vary: { straw: r, rope: (r * 7) % 1, clay: (r * 13) % 1, tint: (r * 3) % 1 },
    rooms: [], entries: [],
    well: true,
  };
}
