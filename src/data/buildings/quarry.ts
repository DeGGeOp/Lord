import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'quarry',
  name: '채석장',
  hanja: '採石場',
  description: '바위를 깨 석재를 만든다. 흙도 함께 나온다. 돌을 캐는 작업 터 한쪽에 작은 움막이 있다.',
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
    bay: [2.0, 2.0],
    pillarHeight: 1.75,
    pitch: 0.72,
    curve: 0.6,
    foundation: { height: 0.3, margin: 0.5, material: 'stone' },
    walls: { front: ['door'], back: ['wall'], left: ['window'], right: ['wall'] },
    chimney: false,
  },
  maru: { type: 'jjok', depth: 0.55 },
  // ── 시안 (사용자가 고르면 하나만 남긴다) ── 주인공은 작업 터, 몸채(움막·차양)는 작게
  variants: [
    {
      id: 'cliff', name: '시안 A · 절벽', weight: 34,
      plan: { shape: 'rect', front: 1, side: 1 },
      props: [
        // 뒤편: 계단식으로 깎여 나간 바위 절벽 (터 닦을 때부터 있다)
        { kind: 'cliff', from: 'back', x: -1.2, z: -2.7, stage: 'site', params: { w: 9.5, d: 3.8, h: 4.6, tiers: 3 } },
        // 절벽 앞: 돌을 들어 올리는 삼각 지주와 도르래 (뼈대 단계에 선다)
        { kind: 'derrick', from: 'left', x: -2.4, z: 0.1, stage: 'frame' },
        { kind: 'wedgedBoulder', from: 'front', x: -4.2, z: 0.7 },
        { kind: 'jige', from: 'left', x: -0.6, z: 1.0, rot: 30 },
        { kind: 'rockPile', from: 'right', x: 2.0, z: -1.2, params: { r: 1.2, n: 12 }, stock: 'stone' },
        { kind: 'stoneStack', from: 'right', x: 1.6, z: 1.0, rot: 90, stock: 'stone' },
      ],
    },
    {
      id: 'pit', name: '시안 B · 구덩이', weight: 33,
      plan: { shape: 'rect', front: 1, side: 1 },
      bay: [2.4, 2.0],
      // 벽 없는 초가 차양 하나 — 그 밑에서 돌을 다듬는다
      walls: { front: ['open'], back: ['open'], left: ['open'], right: ['open'] },
      maru: { type: 'none' },
      props: [
        { kind: 'pit', from: 'left', x: -3.6, z: 0.2, stage: 'foundation', params: { w: 6, d: 4.6 } },
        { kind: 'workbench', x: 0, z: -0.1 },
        { kind: 'lever', from: 'right', x: 1.8, z: 1.6 },
        { kind: 'stoneStack', from: 'right', x: 1.5, z: -1.0, rot: 90, stock: 'stone' },
        { kind: 'rockPile', from: 'back', x: 0.5, z: -1.6, params: { r: 1.2, n: 11 }, stock: 'stone' },
        { kind: 'splitStone', from: 'front', x: -1.6, z: 0.8, rot: 20 },
      ],
    },
    {
      id: 'outcrop', name: '시안 C · 바위 언덕', weight: 33,
      plan: { shape: 'rect', front: 1, side: 1 },
      props: [
        // 오른쪽 뒤: 둥근 바위 언덕, 앞쪽만 두 단으로 각지게 잘라 냈다
        { kind: 'outcrop', from: 'right', x: 3.4, z: -1.0, stage: 'site', params: { w: 6.5, d: 5, h: 3 } },
        { kind: 'wedgedBoulder', from: 'front', x: 3.2, z: 1.2, params: { s: 1.9 } },
        { kind: 'stoneStack', from: 'left', x: -1.8, z: 1.0, rot: 90, stock: 'stone' },
        { kind: 'workbench', from: 'left', x: -1.5, z: -1.6, rot: 90 },
        { kind: 'rockPile', from: 'front', x: -3.2, z: 1.6, params: { r: 1.2, n: 12 }, stock: 'stone' },
        { kind: 'jige', from: 'back', x: -1.0, z: -0.6 },
      ],
    },
  ],
  buildable: true,
};

export default def;
