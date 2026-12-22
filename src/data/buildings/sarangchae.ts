import type { BuildingDef } from './types';

/**
 * 사랑채: 양반가 바깥주인의 거처·손님맞이. 안채보다 작고(칸·기단·지붕), 누마루와 계자 난간이 있다.
 * 안채를 놓으면 대문 가까운 자리에 사랑채 유령이 추천된다 (옮기거나 돌리거나 나중에 지어도 된다).
 * 짓고 나면 가구 정원(수용 인원)과 만족도가 오른다 (data/gentry).
 *
 * 평면:
 *  일자 3칸     [사랑방|대청|작은사랑]
 *  누마루 4칸   [사랑방|대청|사랑방|누마루]          (끝 칸 바닥을 기단 위로 띄우고 계자 난간, 밑은 기둥만)
 *  ㄱ자         [사랑방|대청|사랑방] + 날개 [누마루]
 *  대문 겸      [행랑방|대문간|사랑방|대청]          (가운데 대문간이 부지 문 — 길에 닿은 부지 가장자리에만)
 */
const def: BuildingDef = {
  id: 'sarangchae',
  name: '사랑채',
  description: '양반가 바깥주인의 거처이자 손님을 맞는 채. 누마루와 난간이 있다. 지으면 가구 정원과 만족도가 오른다.',
  footprint: [3, 1],
  stages: [
    { id: 'site',       work: 14, materials: {} },
    { id: 'foundation', work: 32, materials: { stone: 14 } },
    { id: 'plinth',     work: 10, materials: { stone: 8 } },
    { id: 'pillars',    work: 24, materials: { wood: 12 } },
    { id: 'frame',      work: 32, materials: { wood: 16 } },
    { id: 'rafters',    work: 20, materials: { wood: 10 } },
    { id: 'walls',      work: 28, materials: { clay: 10, straw: 2, wood: 4 } },
    { id: 'roof',       work: 40, materials: { wood: 4, clay: 8, tile: 28 } },
  ],
  role: { type: 'housing', capacity: 2 },
  sizeScale: 1.1,
  visual: {
    roof: 'matbae',
    bay: [2.5, 2.9],
    pillarHeight: 3.15,
    pillarRadius: 0.17,
    foundation: { height: 0.7, margin: 0.9, material: 'stone' },
    steps: true,
    chimney: true,
    lattice: 0.075,
    walls: { finish: 'plaster' },
  },
  variants: [
    {
      id: 'ilja3', name: '일자 3칸 사랑채', weight: 34, capacity: 2, roof: 'matbae', seedTint: true,
      plan: { shape: 'rect', front: 3, side: 1 },
      walls: { front: ['door', 'open', 'door'], back: ['window', 'window', 'window'], left: ['window'], right: ['window'] },
      maru: { type: 'daecheong', bays: [1], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1] }, { use: 'room', bays: [2] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }],
    },
    {
      id: 'numaru4', name: '누마루 사랑채', weight: 28, capacity: 3, roof: 'paljak', seedTint: true, costScale: 1.25,
      plan: { shape: 'rect', front: 4, side: 1 },
      numaru: { bays: [3], height: 0.95 },
      walls: { front: ['door', 'open', 'door', 'open'], back: ['open', 'window', 'window', 'window'], left: ['window'], right: ['open'] },
      maru: { type: 'daecheong', bays: [1], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1] }, { use: 'room', bays: [2] }, { use: 'hall', bays: [3] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }],
    },
    {
      id: 'giyeok', name: 'ㄱ자 사랑채', weight: 22, capacity: 3, roof: 'paljak', seedTint: true, costScale: 1.2,
      plan: { shape: 'L', main: [3, 1], wing: [1, 1], wingSide: 'right' },
      numaru: { bays: [3], height: 0.95 },
      walls: { front: ['door', 'open'], wingInner: ['open'], wingFront: ['open'], outer: ['window', 'open'], back: ['window', 'window', 'window'], end: ['window'] },
      maru: { type: 'daecheong', bays: [1], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1] }, { use: 'room', bays: [2] }, { use: 'hall', bays: [3] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }],
    },
    {
      id: 'gate', name: '대문 겸 사랑채', weight: 16, capacity: 4, roof: 'matbae', seedTint: true, costScale: 1.2,
      plan: { shape: 'rect', front: 4, side: 1, openBay: 1 },
      gateBay: 1,
      // 대문간은 땅바닥 통로 — 기단 앞 돌계단 없이 (방 앞은 툇마루 댓돌)
      steps: false,
      // 뒷면은 오른쪽 칸부터
      walls: { front: ['door', 'open', 'door', 'open'], back: ['window', 'window', 'open', 'window'], left: ['window'], right: ['window'] },
      maru: { type: 'daecheong', bays: [3], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'barn', bays: [1] }, { use: 'room', bays: [2] }, { use: 'hall', bays: [3] }],
      partitions: [{ between: [2, 3], kind: 'tallDoor' }],
    },
  ],
  buildable: true,
  allowedPlots: ['gentry'],
};

export default def;
