import type { BuildingDef } from './types';

/** 연무장 무기고: 기와 맞배, 두꺼운 판벽과 큰 널문, 안에 당파 걸이 */
const def: BuildingDef = {
  id: 'yeonmu_armory',
  name: '무기고',
  description: '당파와 창을 보관하는 창고. 훈련을 마친 장정이 여기서 당파를 받는다.',
  footprint: [3, 2],
  annexOf: 'yeonmujang',
  // 길 연결은 본 건물(연무장)이 맡는다
  requiresRoad: false,
  doorStep: true,
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 22, materials: { stone: 12 } },
    { id: 'plinth',     work: 10, materials: { stone: 6 } },
    { id: 'pillars',    work: 20, materials: { wood: 10 } },
    { id: 'frame',      work: 24, materials: { wood: 12 } },
    { id: 'rafters',    work: 14, materials: { wood: 6 } },
    { id: 'walls',      work: 26, materials: { wood: 16 } },
    { id: 'roof',       work: 30, materials: { wood: 3, clay: 6, tile: 22 } },
  ],
  role: { type: 'annex' },
  visual: {
    roof: 'matbae',
    bay: [2.4, 2.3],
    pillarHeight: 2.7,
    pillarRadius: 0.16,
    foundation: { height: 0.55, margin: 0.6, material: 'stone' },
    walls: {
      finish: 'plank',
      front: ['wall', 'door', 'wall'],
      back: ['wall', 'wall', 'wall'],
      left: ['wall', 'wall'],
      right: ['wall', 'wall'],
    },
    chimney: false,
    steps: false,
  },
  maru: { type: 'none' },
  props: [
    { kind: 'spearRack', from: 'center', x: -1.6, z: -0.9, onFloor: true, params: { len: 2.0, n: 4 } },
    { kind: 'spearRack', from: 'center', x: 1.6, z: -0.9, onFloor: true, params: { len: 2.0, n: 4 } },
  ],
  buildable: false,
};

export default def;
