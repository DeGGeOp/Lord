import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'quarry',
  name: '채석장',
  hanja: '採石場',
  description: '바위를 깨 석재를 만든다. 흙도 함께 나온다. 낮은 움막 옆 차양 밑에서 돌을 다듬는다.',
  footprint: [1, 1],
  stages: [
    { id: 'site',       work: 6,  materials: {} },
    { id: 'foundation', work: 12, materials: { stone: 4 } },
    { id: 'plinth',     work: 5,  materials: { stone: 3 } },
    { id: 'pillars',    work: 12, materials: { wood: 4 } },
    { id: 'frame',      work: 12, materials: { wood: 4 } },
    { id: 'rafters',    work: 8,  materials: { wood: 3 } },
    { id: 'walls',      work: 10, materials: { clay: 5, straw: 2 } },
    { id: 'roof',       work: 12, materials: { straw: 9 } },
  ],
  role: { type: 'production', output: 'stone', rate: 0.8, workers: 2 },
  visual: {
    roof: 'choga',
    bay: [2.5, 2.5],
    pillarHeight: 1.85,
    pitch: 0.8,
    curve: 0.6,
    foundation: { height: 0.3, margin: 0.5, material: 'stone' },
    walls: { front: ['door'], back: ['wall'], left: ['window'], right: ['wall'] },
    chimney: false,
  },
  maru: { type: 'jjok', depth: 0.55 },
  props: [
    // 지붕만 있는 차양과 그 밑 돌 다듬는 작업대
    { kind: 'canopy', from: 'right', x: 2.7, z: 0, params: { w: 3.0, d: 2.4, h: 2.05 } },
    { kind: 'workbench', from: 'right', x: 2.7, z: 0.2 },
    { kind: 'jige', from: 'right', x: 1.2, z: -1.7, rot: 90 },
    // 가공 안 된 돌더미 (재고에 따라 늘고 준다)
    { kind: 'rockPile', from: 'left', x: -1.6, z: 0.3, params: { r: 1.35, n: 12 }, stock: 'stone' },
    { kind: 'splitStone', from: 'front', x: -1.7, z: 1.0, rot: 20 },
    // 자재 적치: 터 닦을 때부터
    { kind: 'rockPile', from: 'front', x: 3.0, z: 1.8, stage: 'site', params: { r: 0.85, n: 6 } },
  ],
  buildable: true,
};

export default def;
