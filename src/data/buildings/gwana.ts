import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'gwana',
  name: '관아',
  hanja: '官衙',
  description: '고을을 다스리는 본부. 게임 시작 시 하나가 주어진다.',
  footprint: [5, 3],
  stages: [
    { id: 'site',       work: 20, materials: {} },
    { id: 'foundation', work: 45, materials: { stone: 20 } },
    { id: 'plinth',     work: 15, materials: { stone: 12 } },
    { id: 'pillars',    work: 35, materials: { wood: 16 } },
    { id: 'frame',      work: 50, materials: { wood: 24 } },
    { id: 'rafters',    work: 30, materials: { wood: 14 } },
    { id: 'walls',      work: 40, materials: { clay: 16, straw: 6 } },
    { id: 'roof',       work: 60, materials: { clay: 10, tile: 40 } },
  ],
  role: { type: 'hq' },
  visual: {
    roof: 'paljak',
    pillarHeight: 3.1,
    pillarRadius: 0.18,
    foundation: { height: 0.9, margin: 1.0, material: 'stone' },
    walls: {
      finish: 'plaster',
      front: ['tallDoor', 'tallDoor', 'tallDoor', 'tallDoor', 'tallDoor'],
      back: ['wall', 'window', 'window', 'window', 'wall'],
      left: ['wall', 'window', 'wall'],
      right: ['wall', 'window', 'wall'],
    },
    flag: true,
    palette: { wood: 0x6b3f2e, beam: 0x5f7f6a },
  },
  buildable: false,
};

export default def;
