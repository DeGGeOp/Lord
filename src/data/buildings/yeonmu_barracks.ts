import type { BuildingDef } from './types';

/**
 * 연무장 대기소: 긴 행랑 (지붕: 초가 'choga' 또는 기와 'matbae' — 아래 visual.roof 한 줄로 바꾼다).
 * 포졸이 낮에 앞마당에서 대기한다.
 */
const def: BuildingDef = {
  id: 'yeonmu_barracks',
  name: '대기소',
  description: '포졸이 낮에 대기하는 긴 행랑. 밤에는 저마다 집에 돌아가 잔다.',
  footprint: [6, 1],
  annexOf: 'yeonmujang',
  // 길 연결은 본 건물(연무장)이 맡는다
  requiresRoad: false,
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 20, materials: { stone: 10 } },
    { id: 'plinth',     work: 10, materials: { stone: 8 } },
    { id: 'pillars',    work: 24, materials: { wood: 14 } },
    { id: 'frame',      work: 26, materials: { wood: 14 } },
    { id: 'rafters',    work: 16, materials: { wood: 8 } },
    { id: 'walls',      work: 24, materials: { clay: 12, straw: 4, wood: 4 } },
    { id: 'roof',       work: 30, materials: { straw: 20 } },
  ],
  role: { type: 'annex' },
  visual: {
    roof: 'choga',
    bay: [2.3, 2.6],
    pillarHeight: 2.3,
    foundation: { height: 0.35, margin: 0.5, material: 'stone' },
    walls: {
      front: ['door', 'window', 'door', 'door', 'window', 'door'],
      back: ['wall', 'wall', 'wall', 'wall', 'wall', 'wall'],
      left: ['wall'],
      right: ['wall'],
    },
    chimney: false,
  },
  maru: { type: 'none' },
  buildable: false,
};

export default def;
