import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'lumber_camp',
  name: '벌목장',
  hanja: '伐木場',
  description: '나무를 베어 목재를 만든다.',
  footprint: [2, 1],
  stages: [
    { id: 'site',       work: 6,  materials: {} },
    { id: 'foundation', work: 10, materials: { stone: 2 } },
    { id: 'plinth',     work: 5,  materials: { stone: 3 } },
    { id: 'pillars',    work: 12, materials: { wood: 4 } },
    { id: 'frame',      work: 14, materials: { wood: 5 } },
    { id: 'rafters',    work: 8,  materials: { wood: 3 } },
    { id: 'walls',      work: 12, materials: { clay: 5, straw: 2 } },
    { id: 'roof',       work: 12, materials: { straw: 8 } },
  ],
  role: { type: 'production', output: 'wood', rate: 1, workers: 2 },
  visual: {
    roof: 'choga',
    bay: [2.2, 2.6],
    pillarHeight: 2.1,
    walls: { front: ['door', 'open'], back: ['wall', 'wall'] },
    chimney: false,
  },
  buildable: true,
};

export default def;
