import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import type { BuildingDef } from '../../data/buildings/types';
import { getLayout } from '../../entities/BuildingLayout';
import { siteGeom } from '../../entities/SiteGeom';
import { yardHalf } from '../../entities/YardGeom';
import { boxAt } from './geometry';
import { generateProps } from './props';
import type { BayFill, HanokModel, PartInput, PartSpec } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * 마당 구조 생성기 (연무장 연병장). 터 닦기: 둘레 말뚝·새끼줄 → (지형은 systems/MineSystem이 고르게 다진다)
 * 완공: 소품(허수아비·창 걸이·깃대·북·과녁)이 하나씩 놓인다. 건물 동은 부속 건물로 따로 짓는다.
 */
export function generateYard(def: BuildingDef, opts: { seed: number; variantId?: string; small?: boolean }): HanokModel {
  const L = getLayout(def, opts.variantId, opts.seed);
  const rand = mulberry32(opts.seed * 7919 + 977);
  const jit = (a: number) => (rand() * 2 - 1) * a;
  const parts: PartSpec[] = [];
  const geoms = new Map<string, THREE.BufferGeometry>();
  let gid = 0;
  const custom = (g: THREE.BufferGeometry) => { const k = `y${gid++}`; geoms.set(k, g); return k; };
  const add = (p: PartInput) => parts.push({ ...p, matrix: p.matrix ?? new THREE.Matrix4() });
  const [hw, hd] = yardHalf(def);

  // 터 닦기: 네 귀와 변을 따라 말뚝 (완공 때 걷는다) + 새끼줄 — 작은 부속(장독대·평상 …)은 첫 단계 '터'에
  const siteStage = (def.stages[0]?.id ?? 'site') as PartSpec['stage'];
  const stakes: [number, number][] = [];
  const step = opts.small ? Math.max(hw, hd) * 2 + 1 : 5;
  for (let x = -hw; x <= hw + 1e-6; x += step) { stakes.push([x, -hd]); stakes.push([x, hd]); }
  for (let z = -hd + step; z < hd - 1e-6; z += step) { stakes.push([-hw, z]); stakes.push([hw, z]); }
  stakes.forEach(([x, z], i) => add({ stage: siteStage, order: i, geom: 'cyl8', mat: 'stake', matrix: boxAt(x, 0.3, z, 0.07, 0.6, 0.07, jit(0.3)), appear: 'drop', dropH: 0.5, removeAt: 'complete' }));
  const ring: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [-hw, -hd]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    add({ stage: siteStage, order: 500 + i, geom: 'box', mat: 'rope', matrix: boxAt((ax + bx) / 2, 0.45, (az + bz) / 2, ax === bx ? 0.02 : len, 0.02, ax === bx ? len : 0.02), appear: 'fade', removeAt: 'complete' });
  }
  // 다진 흙 자리 표시 (얇은 판 — 지형이 다져지며 거의 묻힌다)
  if (!opts.small) add({ stage: 'site', order: 900, geom: 'box', mat: 'yard', matrix: boxAt(0, 0.005, 0, hw * 2 - 0.4, 0.01, hd * 2 - 0.4), appear: 'fade', buried: true });

  const ctx = { add, custom, rand, jitter: jit };
  generateProps(ctx, L.props, opts.seed);

  const g = siteGeom(L);
  // 정자는 네 면이 모두 트인 칸
  const bays: BayFill[] = L.props.filter((q) => q.def.kind === 'pavilion').flatMap((q, i) => ([[0, 1], [0, -1], [1, 0], [-1, 0]] as [number, number][]).map((n, k): BayFill =>
    ({ id: `y${i}:${k}`, name: `정자 ${k + 1}면`, kind: 'open', fills: ['open'], hole: [0, 2.4, 0, 2.3], o: [q.x, q.z], t: [n[1], -n[0]], n, posts: ['pillar', 'pillar'] })));
  return {
    parts, geoms, bays,
    top: V(0, 4, 0),
    ridge: V(0, 2, 0),
    site: L.site,
    layout: L,
    eave: 1.2,
    palette: {},
    pileOrigin: V(g.pile[0], 0, g.pile[1]),
    heights: { body: 1, roof: 0 },
  };
}
