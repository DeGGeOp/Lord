import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'choga_house',
  name: '초가집',
  hanja: '草家',
  description: '볏짚으로 지붕을 인 백성의 집. 주민이 산다.',
  footprint: [3, 2],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 20, materials: { stone: 4 } },
    { id: 'plinth',     work: 8,  materials: { stone: 6 } },
    { id: 'pillars',    work: 20, materials: { wood: 6 } },
    { id: 'frame',      work: 25, materials: { wood: 8 } },
    { id: 'rafters',    work: 15, materials: { wood: 5 } },
    { id: 'walls',      work: 25, materials: { clay: 10, straw: 4 } },
    { id: 'roof',       work: 20, materials: { straw: 12 } },
  ],
  role: { type: 'housing', capacity: 5 },
  visual: {
    roof: 'choga',
    walls: {
      front: ['door', 'door', 'window'],
      back: ['wall', 'window', 'wall'],
    },
    chimney: true,
  },
  buildable: true,
};

export default def;
