import { MINE } from '../data/mine';
import { resolveSpec, resolveVariant, type BuildingDef } from '../data/buildings/types';
import type { Layout, P2, Rect } from './BuildingLayout';

/**
 * 광산 평면 (건물 로컬, 순수 계산). 한옥 평면 계산기 대신 쓰는 같은 꼴의 Layout (우물과 같은 방식).
 * 원점 = 마당 가운데 (바닥 = 건물 baseY), +Z = 마당 앞 (산 아래·길 쪽), −Z = 산 쪽.
 * - 마당: x ±W/2, z ±D/2 (깎아 평평하게)
 * - 뒤쪽 바위 덩이: z −D/2 (깎인 벽) ~ −D/2 − block.depth, 옆으로 block.side만큼 더 넓다. 벽 가운데에 갱구.
 * - outline: 마당 안쪽 둘레 (건설 일꾼이 이 둘레를 따라 일한다 — 마당 안)
 * - core: 마당 + 바위 덩이 (겹침 불가), clearPoly: 마당 앞 출입로, entrance: 마당 앞 가장자리 가운데
 */

const rect = (x0: number, z0: number, x1: number, z1: number): P2[] => [[x1, z1], [x1, z0], [x0, z0], [x0, z1]];
const bbox = (pts: P2[]): Rect => ({
  x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])),
  z0: Math.min(...pts.map((p) => p[1])), z1: Math.max(...pts.map((p) => p[1])),
});

/** 마당 반폭·반깊이 · 벽 선 z · 바위 덩이 뒤 끝 z */
export function mineDims() {
  const hw = MINE.yard.w / 2, hd = MINE.yard.d / 2;
  return { hw, hd, wallZ: -hd, backZ: -hd - MINE.block.depth, sideX: hw + MINE.block.side };
}

/** 작업막 사각형 (로컬) */
export function hutRect(): Rect {
  const H = MINE.hut, w = H.bays * H.bay;
  return { x0: H.x - w / 2, x1: H.x + w / 2, z0: H.z - H.depth / 2, z1: H.z + H.depth / 2 };
}

/** 작업막 기둥 자리 (로컬) — 앞 줄(트인 쪽) · 뒤 줄 */
export function hutPosts(): P2[] {
  const r = hutRect(), H = MINE.hut;
  const out: P2[] = [];
  for (let i = 0; i <= H.bays; i++) {
    const x = r.x0 + i * H.bay;
    out.push([x, r.z1], [x, r.z0]);
  }
  return out;
}

/**
 * 광산의 자리들 (로컬): 갱구 앞(들어가기 전 선 자리) · 갱도 안 끝 · 광석 더미에 내리는 자리 · 선별대 앞 · 마당 대기 줄
 */
export function mineSpots() {
  const { wallZ } = mineDims();
  const P = MINE.portal, Hp = MINE.heap, T = MINE.table;
  return {
    mouth: [P.x, wallZ + 0.75] as P2,
    inside: [P.x, wallZ - MINE.tunnelWalk] as P2,
    dump: [Hp.x - Hp.r - 0.45, Hp.z + 0.2] as P2,
    heap: [Hp.x, Hp.z] as P2,
    table: [T.x, T.z + T.d / 2 + 0.45] as P2,
    tableAt: [T.x, T.z] as P2,
    /** 가득 찼을 때 마당에서 기다리는 줄 (k = 0..4) */
    wait: (k: number): P2 => [-1.2 + k * 0.75, 2.2 + (k % 2) * 0.35],
  };
}

/** 마당·벽 뒤에서 지형을 깎는 영역인가 (로컬) — 마당 전부 + 벽 뒤 한 칸 + 갱도 줄기 */
export function cutsLocal(lx: number, lz: number, cell: number): boolean {
  const { hw, hd, wallZ } = mineDims();
  if (Math.abs(lx) <= hw && lz <= hd && lz >= wallZ - cell * 0.9) return true;
  // 갱도 줄기: 갱구 뒤로 (안이 땅에 막히지 않게)
  return Math.abs(lx - MINE.portal.x) <= MINE.portal.w / 2 + cell * 0.75 && lz < wallZ && lz >= wallZ - MINE.portal.depth - cell * 0.4;
}

export function mineLayout(def: BuildingDef, variantId: string | undefined, seed: number): Layout {
  const variant = resolveVariant(def, variantId);
  const spec = resolveSpec(def);
  const { hw, hd, backZ, sideX } = mineDims();
  const inset = 1.3;
  const outline = rect(-hw + inset, -hd + inset, hw - inset, hd - inset);
  const core = [rect(-sideX, backZ, sideX, hd)];
  const clearPoly = rect(-1.6, hd, 1.6, hd + 2.2);
  const eave = core[0];
  const yard = rect(-hw, -hd, hw, hd);
  // site = 마당 + 출입로 (현장 자재 더미가 마당 앞 왼쪽에 놓인다 — 바위 덩이 쪽이 아니라)
  const site = bbox([...yard, ...clearPoly]);
  const r = Math.max(0, Math.min(0.999, ((seed >>> 0) % 997) / 997));
  return {
    variant, spec, maruSpec: { type: 'none' }, masses: [],
    outline, pillars: hutPosts(), facades: [], cells: [],
    foundation: yard, foundationRects: [bbox(yard)],
    maru: [], doors: [], maruHeight: 0, props: [],
    occupancy: [bbox(core[0])], core, eave, clearPoly, clearance: [],
    site, entrance: { p: [0, hd], n: [0, 1], width: 3 },
    center: [0, 0],
    vary: { straw: r, rope: (r * 7) % 1, clay: (r * 13) % 1, tint: (r * 3) % 1 },
    rooms: [], entries: [],
    mine: true,
  };
}
