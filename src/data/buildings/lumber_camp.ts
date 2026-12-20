import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'lumber_camp',
  name: '벌목장',
  hanja: '伐木場',
  description: '일꾼이 벌목 구역 안의 다 자란 나무를 도끼로 베어 쓰러뜨리고, 가지를 쳐 토막 낸 원목을 지게로 져 온다. 원목은 헛간에 잠깐 쌓아 두었다가 창고로 날라 간다.',
  footprint: [2, 1],
  stages: [
    { id: 'site',       work: 6,  materials: {} },
    { id: 'foundation', work: 10, materials: { stone: 2 } },
    { id: 'plinth',     work: 5,  materials: { stone: 3 } },
    { id: 'pillars',    work: 12, materials: { wood: 4 } },
    { id: 'frame',      work: 14, materials: { wood: 5 } },
    { id: 'rafters',    work: 8,  materials: { wood: 3 } },
    { id: 'walls',      work: 10, materials: { clay: 3, straw: 2 } },
    { id: 'roof',       work: 12, materials: { straw: 8 } },
  ],
  // 채집 거점: 배정된 일꾼이 채집 구역 안의 나무로 걸어가 도끼로 베어 지고 와 헛간에 쌓는다
  role: {
    type: 'gather', node: 'tree', output: 'wood',
    maxWorkers: 5, workTime: 7, carry: 4, nodeLimit: 1,
    workArea: { defaultRadius: 25 },
    buffer: { resource: 'wood', capacity: 12 },
  },
  visual: {
    roof: 'choga',
    bay: [2.6, 2.8],
    pillarHeight: 2.25,
    foundation: { height: 0.25, margin: 0.5, material: 'earth' },
    // 앞이 트인 작업 헛간: 벽은 뒤쪽과 왼쪽 옆만
    walls: { front: ['open', 'open'], back: ['wall', 'wall'], left: ['wall'], right: ['open'] },
    chimney: false,
  },
  // 벽 친 왼쪽 옆에 쪽마루
  maru: { type: 'jjok', sides: ['left'], bays: [0], depth: 0.55 },
  props: [
    // 헛간 안 뒷벽을 따라 장작더미 (재고에 따라 늘고 준다)
    { kind: 'woodpile', from: 'center', x: 0, z: -0.95, params: { len: 4.2, h: 1.05, depth: 0.5 }, stock: 'wood' },
    // 뒤 처마 밑 장작더미
    { kind: 'woodpile', from: 'back', x: 0.2, z: -0.3, params: { len: 3.4, h: 0.9, depth: 0.45 }, stock: 'wood' },
    // 통나무를 엇갈려 쌓아 말리는 덕
    { kind: 'logCrib', from: 'right', x: 1.75, z: 0.5, params: { len: 2.2, layers: 6 }, stock: 'wood' },
    { kind: 'choppingBlock', from: 'front', x: -2.6, z: 1.0 },
    { kind: 'chest', from: 'right', x: 0.55, z: -1.35, rot: 90, params: { w: 1.0, d: 0.6, h: 0.6 } },
    // 자재 적치: 터 닦을 때부터 놓인다
    { kind: 'logPile', from: 'front', x: 1.6, z: 1.25, stage: 'site', params: { len: 2.4, n: 5 } },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'heavy',
};

export default def;
