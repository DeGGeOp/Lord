import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'quarry',
  name: '채석장',
  hanja: '採石場',
  description: '바위를 깨 석재를 만든다. 흙도 함께 나온다.',
  footprint: [2, 1],
  stages: [
    { id: 'site',       work: 6,  materials: {} },
    { id: 'foundation', work: 12, materials: { stone: 4 } },
    { id: 'plinth',     work: 5,  materials: { stone: 3 } },
    { id: 'pillars',    work: 12, materials: { wood: 4 } },
    { id: 'frame',      work: 14, materials: { wood: 5 } },
    { id: 'rafters',    work: 8,  materials: { wood: 3 } },
    { id: 'walls',      work: 12, materials: { clay: 5, straw: 2 } },
    { id: 'roof',       work: 12, materials: { straw: 8 } },
  ],
  role: { type: 'production', output: 'stone', rate: 0.8, workers: 2 },
  visual: {
    roof: 'choga',
    bay: [2.2, 2.6],
    pillarHeight: 2.1,
    foundation: { height: 0.45, margin: 0.6, material: 'stone' },
    walls: { front: ['open', 'door'], back: ['wall', 'window'] },
    chimney: false,
  },
  buildable: true,
};

export default def;
