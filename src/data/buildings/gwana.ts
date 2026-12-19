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
  // 기와집은 데이터 수치에 1.1배 (메쉬 확대 아님)
  sizeScale: 1.1,
  visual: {
    roof: 'paljak',
    pillarHeight: 3.1,
    pillarRadius: 0.18,
    foundation: { height: 0.9, margin: 1.0, material: 'stone' },
    // 어칸(가운데)을 넓게
    bayWidths: { front: [2.7, 2.7, 3.6, 2.7, 2.7] },
    // 어칸은 들어열개 분합문을 들어 올려 안쪽 대청이 보이게, 위에 현판
    openBays: { front: [2], style: 'liftedDoors', signboard: true },
    walls: {
      finish: 'plaster',
      front: ['window', 'tallDoor', 'tallDoor', 'tallDoor', 'window'],
      back: ['wall', 'window', 'window', 'window', 'wall'],
      left: ['wall', 'window', 'wall'],
      right: ['wall', 'window', 'wall'],
    },
    palette: { wood: 0x6b3f2e, beam: 0x5f7f6a },
  },
  // 가운데 세 칸 대청 + 정면 툇마루
  maru: { type: 'daecheong', bays: [1, 2, 3], toet: true },
  props: [
    { kind: 'paving', from: 'front', x: 0, z: 3.8, params: { w: 7.2, d: 4.2 } },
    { kind: 'flagPole', from: 'front', x: -4.8, z: 2.2 },
    { kind: 'flagPole', from: 'front', x: 4.8, z: 2.2, rot: 180 },
  ],
  buildable: false,
};

export default def;
