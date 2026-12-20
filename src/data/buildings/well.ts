import { WATER } from '../water';
import type { BuildingDef } from './types';

/**
 * 우물: 막돌을 둥글게 쌓은 몸체 + 양옆 기둥과 작은 맞배 지붕 + 두레박.
 * 마을 공용 공간(부지 밖)에도, 민가·양반가 부지 안(집안 우물)에도 짓는다. 생산 부지에는 못 짓는다.
 * 모양 수치는 data/water WELL, 생성기는 render/hanok/well, 평면·점유는 entities/WellGeom.
 * 사용 반경 안 가구가 물을 길어 간다 (systems/WaterSystem) — 집안 우물은 그 집이 먼저 쓴다.
 */
const def: BuildingDef = {
  id: 'well',
  name: '우물',
  hanja: '井',
  description: '둥근 돌 우물. 사용 반경 안 집들이 나무 양동이·물지게로 물을 길어 간다. 공용 우물은 길에서 가까울수록 좋다.',
  footprint: [1, 1],
  structure: 'well',
  stages: [
    { id: 'well_mark',   work: 5,  materials: {} },
    { id: 'well_dig',    work: 30, materials: {} },
    { id: 'well_stone',  work: 24, materials: { stone: 12 } },
    { id: 'well_post',   work: 10, materials: { wood: 4 } },
    // 지붕 재료: 판재(너와) → 목재 / 볏짚 이엉이면 { straw: 4 } (data/water WELL.roof.material과 맞춘다)
    { id: 'well_roof',   work: 8,  materials: { wood: 3 } },
    { id: 'well_bucket', work: 5,  materials: { wood: 1 } },
  ],
  role: { type: 'well', radius: WATER.radius },
  // 한옥 생성기 값은 쓰지 않지만 공통 계산(기단 높이·여유)을 위해 둔다: 기단 없음
  visual: { roof: 'matbae', foundation: { height: 0, margin: 0.2, material: 'stone' }, pillarRadius: 0.085, steps: false, chimney: false },
  maru: { type: 'none' },
  buildable: true,
  requiresRoad: false,
  publicSpace: true,
  needsWater: true,
  allowedPlots: ['commoner', 'gentry'],
};

export default def;
