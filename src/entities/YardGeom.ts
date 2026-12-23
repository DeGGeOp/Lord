import { resolveSpec, resolveVariant, type BuildingDef, type PropDef } from '../data/buildings/types';
import { localToWorld, propSize, type Layout, type P2, type PlacedProp, type Rect } from './BuildingLayout';

/**
 * 넓은 마당 평면 (연무장 연병장): 한옥 칸·벽·마루 없이 마당 사각형 하나 + 소품.
 * 마당 위의 건물(지휘청·무기고·대기소)은 따로 짓는 부속 건물 (data annexes · systems/AnnexSystem).
 * 좌표: 원점 = 마당 가운데, +Z = 정면(대문 쪽), +X = 오른쪽. 크기 = def.yardSize.
 * - core: 마당 전체 (다른 건물은 못 들어온다 — 길찾기는 충돌체만 막으므로 사람은 마당을 지나다닌다)
 * - clearPoly: 대문 앞 통로
 */
const rectP = (x0: number, z0: number, x1: number, z1: number): P2[] => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];

export function yardHalf(def: BuildingDef): [number, number] {
  const [w, d] = def.yardSize ?? [30, 24];
  return [w / 2, d / 2];
}

export function yardLayout(def: BuildingDef, variantId: string | undefined, seed: number): Layout {
  const variant = resolveVariant(def, variantId);
  const spec = resolveSpec(def);
  const [hw, hd] = yardHalf(def);
  const outline = rectP(-hw, -hd, hw, hd);
  const site: Rect = { x0: -hw, x1: hw, z0: -hd, z1: hd + 3 };
  const props: PlacedProp[] = (variant.props ?? def.props ?? []).map((p: PropDef) => {
    const x = p.x, z = p.z, rot = ((p.rot ?? 0) * Math.PI) / 180;
    const [w, d] = propSize(p);
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const qw = (w * c + d * s) / 2, qd = (w * s + d * c) / 2;
    return { def: p, x, y: 0, z, rot, rect: { x0: x - qw, x1: x + qw, z0: z - qd, z1: z + qd } };
  });
  const gw = 2;
  const r = Math.max(0, Math.min(0.999, ((seed >>> 0) % 997) / 997));
  return {
    variant, spec, maruSpec: { type: 'none' }, masses: [],
    outline, pillars: [], facades: [], cells: [],
    foundation: outline, foundationRects: [{ x0: -hw, x1: hw, z0: -hd, z1: hd }],
    maru: [], doors: [], maruHeight: 0, props,
    occupancy: [{ x0: -hw, x1: hw, z0: -hd, z1: hd }],
    core: [outline], eave: outline,
    clearPoly: rectP(-gw, hd, gw, hd + 3), clearance: [{ x0: -gw, x1: gw, z0: hd, z1: hd + 3 }],
    site, entrance: { p: [0, hd], n: [0, 1], width: 3.2 },
    center: [0, 0],
    vary: { straw: r, rope: (r * 7) % 1, clay: (r * 13) % 1, tint: (r * 3) % 1 },
    rooms: [], entries: [],
    yard: true,
  };
}

/** 부속 건물 자리 (월드): 마당 건물의 위치·회전에 부속 자리를 더한다 */
export function annexWorld(px: number, pz: number, prot: number, a: { x: number; z: number; rot: number }): { x: number; z: number; rot: number } {
  const [x, z] = localToWorld(a.x, a.z, px, pz, prot);
  return { x, z, rot: prot + (a.rot * Math.PI) / 180 };
}
