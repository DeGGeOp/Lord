import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'storehouse',
  name: '창고',
  hanja: '倉庫',
  description: '자원을 쌓아 두는 곳. 일꾼들이 이곳을 거점으로 물자를 나른다.',
  footprint: [3, 2],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 25, materials: { stone: 10 } },
    { id: 'plinth',     work: 8,  materials: { stone: 6 } },
    { id: 'pillars',    work: 20, materials: { wood: 8 } },
    { id: 'frame',      work: 25, materials: { wood: 10 } },
    { id: 'rafters',    work: 15, materials: { wood: 6 } },
    { id: 'walls',      work: 25, materials: { clay: 10, straw: 3 } },
    { id: 'roof',       work: 30, materials: { clay: 6, tile: 24 } },
  ],
  // 운반 일꾼 2명: 채석장 같은 임시 저장 건물에서 창고로 나른다
  role: { type: 'storage', capacity: 200, haulers: 2, haulCarry: 4, vehicles: { ox_cart: 1 } },
  maru: { type: 'toet' },
  // 기와집은 데이터 수치에 1.1배 (메쉬 확대 아님)
  sizeScale: 1.1,
  visual: {
    roof: 'matbae',
    pillarHeight: 2.6,
    foundation: { height: 0.55, margin: 0.7, material: 'stone' },
    lift: 0,
    curve: 0.2,
    walls: {
      finish: 'clay',
      front: ['wall', 'door', 'wall'],
      back: ['wall', 'wall', 'wall'],
    },
  },
  buildable: true,
  allowedPlots: ['work'],
  labor: 'haul',
};

export default def;
