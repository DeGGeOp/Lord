import type { BuildingDef } from './types';

/**
 * 사랑채: 양반가 바깥주인의 거처·손님맞이. 안채보다 작고(칸·기단·지붕), 누마루와 계자 난간이 있다.
 * 안채를 놓으면 대문 가까운 자리에 사랑채 유령이 추천된다 (옮기거나 돌리거나 나중에 지어도 된다).
 * 짓고 나면 가구 정원(수용 인원)과 만족도가 오른다 (data/gentry).
 * 측면 2칸 = 뒤 방 칸 2.2 + 앞 툇칸 1.2 (약 1.5칸 깊이), 대청 칸이 가장 넓다.
 * 칸 너비는 처음 [2.5]에서 약 9%만 넓혔다 (한때 18% 넓히고 칸도 하나씩 더했다가 너무 길어 보여 되돌림).
 *
 * 평면:
 *  일자 3칸     [사랑방|대청|작은사랑]
 *  누마루 4칸   [사랑방|대청|사랑방|누마루]       (끝 칸 바닥을 기단 위로 띄우고 계자 난간, 밑은 기둥만)
 *  ㄱ자         [사랑방|대청|사랑방] + 날개 [누마루]
 *  대문 겸      [행랑방|대문간|사랑방|대청|작은사랑]   (대문간이 부지 문 — 길에 닿은 부지 가장자리에만)
 */
const def: BuildingDef = {
  id: 'sarangchae',
  name: '사랑채',
  description: '양반가 바깥주인의 거처이자 손님을 맞는 채. 누마루와 난간이 있다. 지으면 가구 정원과 만족도가 오른다.',
  footprint: [3, 2],
  stages: [
    { id: 'site',       work: 15, materials: {} },
    { id: 'foundation', work: 34, materials: { stone: 15 } },
    { id: 'plinth',     work: 11, materials: { stone: 9 } },
    { id: 'pillars',    work: 26, materials: { wood: 13 } },
    { id: 'frame',      work: 34, materials: { wood: 17 } },
    { id: 'rafters',    work: 22, materials: { wood: 11 } },
    { id: 'walls',      work: 30, materials: { clay: 11, straw: 2, wood: 5 } },
    { id: 'roof',       work: 44, materials: { wood: 4, clay: 9, tile: 30 } },
  ],
  role: { type: 'housing', capacity: 2 },
  sizeScale: 1.1,
  openingStyle: 'gentry',
  visual: {
    roof: 'matbae',
    // 사랑채: 겹처마(부연)·와구토
    eaves: { buyeon: true, wagutoh: true },
    // 칸 너비: 처음 [2.5, 2.9](측면 1칸)에서 정면 약 9% 넓게, 측면 1.5칸 (2.2 + 1.2 = 3.4m, 처음보다 약 17% 깊게)
    bay: [2.75, 2.2],
    bayWidths: { side: [2.2, 1.2] },
    pillarHeight: 3.15,
    pillarRadius: 0.165,
    foundation: { height: 0.75, margin: 1.0, material: 'stone' },
    overhang: 1.25,
    steps: true,
    chimney: true,
    lattice: 0.075,
    walls: { finish: 'plaster' },
    // 바깥주인 거처: 방문은 아자살
    gentryOpenings: { roomDoor: 'ajasal', bunhap: 'closed' },
    // ㄱ자 누마루 날개: 몸채가 얕아(1.5칸) 0.6m 낮추면 날개가 1.8m로 너무 좁아진다 → 0.45m
  },
  variants: [
    {
      id: 'ilja3', name: '일자 3칸 사랑채', weight: 34, capacity: 2, roof: 'matbae', seedTint: true,
      plan: { shape: 'rect', front: 3, side: 2 },
      bayWidths: { front: [2.75, 3.0, 2.75] },
      walls: { front: ['door', 'open', 'door'], back: ['window', 'window', 'window'], left: ['wall', 'window'], right: ['wall', 'window'] },
      maru: { type: 'daecheong', bays: [1], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1] }, { use: 'room', bays: [2] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }],
    },
    {
      id: 'numaru4', name: '누마루 사랑채', weight: 28, capacity: 3, roof: 'paljak', seedTint: true, costScale: 1.25,
      plan: { shape: 'rect', front: 4, side: 2 },
      bayWidths: { front: [2.75, 3.0, 2.75, 2.75] },
      numaru: { bays: [3], height: 0.95 },
      walls: { front: ['door', 'open', 'door', 'open'], back: ['open', 'window', 'window', 'window'], left: ['wall', 'window'], right: ['open', 'open'] },
      maru: { type: 'daecheong', bays: [1], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1] }, { use: 'room', bays: [2] }, { use: 'hall', bays: [3] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }],
    },
    {
      id: 'giyeok', name: 'ㄱ자 사랑채', weight: 22, capacity: 3, roof: 'paljak', seedTint: true, costScale: 1.2,
      plan: { shape: 'L', main: [3, 2], wing: [1, 1], wingSide: 'right' },
      bayWidths: { front: [2.75, 3.0], wing: [2.75] },
      numaru: { bays: [3], height: 0.95 },
      walls: { front: ['door', 'open'], wingInner: ['open'], wingFront: ['open'], outer: ['open', 'window', 'window'], back: ['window', 'window', 'window'], end: ['wall', 'window'] },
      maru: { type: 'daecheong', bays: [1], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1] }, { use: 'room', bays: [2] }, { use: 'hall', bays: [3] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }],
    },
    {
      id: 'gate', name: '대문 겸 사랑채', weight: 16, capacity: 5, roof: 'matbae', seedTint: true, costScale: 1.3,
      plan: { shape: 'rect', front: 5, side: 2, openBay: 1 },
      bayWidths: { front: [2.6, 3.0, 2.75, 3.0, 2.6] },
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
