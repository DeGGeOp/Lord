import type { BuildingDef } from './types';

/** 연무장 지휘청: 기와 팔작 5칸, 높은 기단과 돌계단, 앞이 트여 있다 (교관이 연병장을 내려다본다) */
const def: BuildingDef = {
  id: 'yeonmu_hall',
  name: '지휘청',
  description: '연무장의 지휘소. 교관이 앞에 서서 훈련을 지휘하고 북을 친다.',
  footprint: [5, 2],
  annexOf: 'yeonmujang',
  // 길 연결은 본 건물(연무장)이 맡는다
  requiresRoad: false,
  stages: [
    { id: 'site',       work: 16, materials: {} },
    { id: 'foundation', work: 44, materials: { stone: 26 } },
    { id: 'plinth',     work: 14, materials: { stone: 12 } },
    { id: 'pillars',    work: 34, materials: { wood: 18 } },
    { id: 'frame',      work: 48, materials: { wood: 24 } },
    { id: 'rafters',    work: 28, materials: { wood: 14 } },
    { id: 'walls',      work: 30, materials: { clay: 10, straw: 4, wood: 4 } },
    { id: 'roof',       work: 58, materials: { wood: 4, clay: 12, tile: 44 } },
  ],
  role: { type: 'annex' },
  sizeScale: 1.1,
  openingStyle: 'gentry',
  visual: {
    roof: 'paljak',
    eaves: { buyeon: true },
    pillarHeight: 3.1,
    pillarRadius: 0.175,
    foundation: { height: 1.05, margin: 1.0, material: 'stone' },
    steps: true,
    bayWidths: { front: [2.6, 2.8, 3.2, 2.8, 2.6], side: [2.5, 2.3] },
    openBays: { front: [0, 1, 2, 3, 4], style: 'liftedDoors', signboard: true },
    walls: {
      finish: 'plaster',
      front: ['lifted', 'lifted', 'lifted', 'lifted', 'lifted'],
      back: ['wall', 'window', 'window', 'window', 'wall'],
      left: ['wall', 'window'],
      right: ['wall', 'window'],
    },
    chimney: false,
    palette: { wood: 0x6b3f2e, beam: 0x5f7f6a },
  },
  maru: { type: 'daecheong', bays: [0, 1, 2, 3, 4], toet: true },
  buildable: false,
};

export default def;
