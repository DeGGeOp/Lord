import type { BuildingDef } from './types';

/**
 * 사랑채: 양반가 바깥주인의 거처·손님맞이. 안채보다 작고(칸·기단·지붕), 누마루와 계자 난간이 있다.
 * 안채를 놓으면 대문 가까운 자리에 사랑채 유령이 추천된다 (옮기거나 돌리거나 나중에 지어도 된다).
 * 짓고 나면 가구 정원(수용 인원)과 만족도가 오른다 (data/gentry).
 * 측면 2칸 = 뒤 방 칸 2.4 + 앞 툇칸 1.6 (약 1.5칸 깊이), 대청 칸이 가장 넓다.
 *
 * 평면:
 *  일자 4칸     [사랑방|대청|대청|작은사랑]
 *  누마루 5칸   [사랑방|대청|대청|사랑방|누마루]       (끝 칸 바닥을 기단 위로 띄우고 계자 난간, 밑은 기둥만)
 *  ㄱ자         [사랑방|대청|대청|사랑방] + 날개 [누마루]
 *  대문 겸      [행랑방|대문간|사랑방|대청|작은사랑]   (대문간이 부지 문 — 길에 닿은 부지 가장자리에만)
 */
const def: BuildingDef = {
  id: 'sarangchae',
  name: '사랑채',
  description: '양반가 바깥주인의 거처이자 손님을 맞는 채. 누마루와 난간이 있다. 지으면 가구 정원과 만족도가 오른다.',
  footprint: [4, 2],
  stages: [
    { id: 'site',       work: 16, materials: {} },
    { id: 'foundation', work: 38, materials: { stone: 16 } },
    { id: 'plinth',     work: 12, materials: { stone: 10 } },
    { id: 'pillars',    work: 28, materials: { wood: 14 } },
    { id: 'frame',      work: 38, materials: { wood: 18 } },
    { id: 'rafters',    work: 24, materials: { wood: 12 } },
    { id: 'walls',      work: 34, materials: { clay: 12, straw: 2, wood: 6 } },
    { id: 'roof',       work: 48, materials: { wood: 5, clay: 10, tile: 34 } },
  ],
  role: { type: 'housing', capacity: 3 },
  sizeScale: 1.1,
  openingStyle: 'gentry',
  visual: {
    roof: 'matbae',
    // 칸 너비: 예전 [2.5, 2.9](측면 1칸)에서 정면 약 18% 넓게, 측면 2칸
    bay: [2.95, 2.6],
    bayWidths: { side: [2.4, 1.6] },
    pillarHeight: 3.15,
    pillarRadius: 0.18,
    foundation: { height: 0.75, margin: 1.15, material: 'stone' },
    overhang: 1.35,
    steps: true,
    chimney: true,
    lattice: 0.075,
    walls: { finish: 'plaster' },
    // 바깥주인 거처: 방문은 아자살
    gentryOpenings: { roomDoor: 'ajasal', bunhap: 'closed' },
  },
  variants: [
    {
      id: 'ilja3', name: '일자 4칸 사랑채', weight: 34, capacity: 3, roof: 'matbae', seedTint: true,
      plan: { shape: 'rect', front: 4, side: 2 },
      bayWidths: { front: [3.0, 3.4, 3.4, 2.8] },
      walls: { front: ['door', 'open', 'open', 'door'], back: ['window', 'window', 'window', 'window'], left: ['wall', 'window'], right: ['wall', 'window'] },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }],
    },
    {
      id: 'numaru4', name: '누마루 사랑채', weight: 28, capacity: 4, roof: 'paljak', seedTint: true, costScale: 1.35,
      plan: { shape: 'rect', front: 5, side: 2 },
      bayWidths: { front: [3.0, 3.4, 3.4, 3.0, 3.0] },
      numaru: { bays: [4], height: 0.95 },
      walls: { front: ['door', 'open', 'open', 'door', 'open'], back: ['open', 'window', 'window', 'window', 'window'], left: ['wall', 'window'], right: ['open', 'open'] },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }, { use: 'hall', bays: [4] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }],
    },
    {
      id: 'giyeok', name: 'ㄱ자 사랑채', weight: 22, capacity: 4, roof: 'paljak', seedTint: true, costScale: 1.3,
      plan: { shape: 'L', main: [4, 2], wing: [1, 1], wingSide: 'right' },
      bayWidths: { front: [3.0, 3.4, 3.4], wing: [3.0] },
      numaru: { bays: [4], height: 0.95 },
      walls: { front: ['door', 'open', 'open'], wingInner: ['open'], wingFront: ['open'], outer: ['window', 'window', 'open'], back: ['window', 'window', 'window', 'window'], end: ['wall', 'window'] },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }, { use: 'hall', bays: [4] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }],
    },
    {
      id: 'gate', name: '대문 겸 사랑채', weight: 16, capacity: 5, roof: 'matbae', seedTint: true, costScale: 1.3,
      plan: { shape: 'rect', front: 5, side: 2, openBay: 1 },
      bayWidths: { front: [2.8, 3.2, 3.0, 3.4, 2.9] },
      gateBay: 1,
      // 대문간은 땅바닥 통로 — 기단 앞 돌계단 없이 (방 앞은 툇마루 댓돌)
      steps: false,
      // 뒷면은 오른쪽 칸부터
      walls: { front: ['door', 'open', 'door', 'open', 'door'], back: ['window', 'window', 'window', 'open', 'window'], left: ['wall', 'window'], right: ['wall', 'window'] },
      maru: { type: 'daecheong', bays: [3], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'barn', bays: [1] }, { use: 'room', bays: [2] }, { use: 'hall', bays: [3] }, { use: 'room', bays: [4] }],
      partitions: [{ between: [2, 3], kind: 'tallDoor' }, { between: [3, 4], kind: 'tallDoor' }],
    },
  ],
  buildable: true,
  allowedPlots: ['gentry'],
};

export default def;
