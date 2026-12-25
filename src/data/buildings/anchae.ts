import type { BuildingDef } from './types';

/**
 * 안채: 양반가 부지(돌담 이상)의 안주인 살림채. 사랑채보다 크다 (칸 수·기단·지붕).
 * 다듬은 장대석 두 벌 이상 기단 + 가운데 돌계단, 굵은 둥근 기둥, 대청 우물마루, 정면 전체 툇마루.
 * 안채가 있어야 가구가 든다. 사랑채(sarangchae)는 따로 짓는 건물 — 정원·만족도를 보탠다.
 * 크기는 데이터로만: 칸 너비(bay·bayWidths — 대청 칸이 가장 넓다), 측면 2칸(뒤 방 칸이 더 깊다), 기단 너비·처마 깊이.
 * 칸 너비는 처음 크기 [2.6, 2.3]에서 약 9%만 넓혔다 (한때 15~20% 넓혔다가 너무 길어 보여 줄임).
 *
 * 평면 (정면이 아래, 칸 번호는 몸채 정면 왼쪽부터 → 날개채는 모서리에서 바깥으로):
 *  일자형      [부엌|안방|대청|대청|건넌방]
 *  ㄱ자형      [건넌방|대청|대청|안방] + 날개 [부엌|곳간]   (부엌이 안마당 쪽으로 문)
 *  ㄷ자형      몸통 [안방|윗방|대청|대청|건넌방|작은방] + 왼날개 [부엌|찬방] · 오른날개 [방|곳간]
 *              (몸통을 6칸으로 길게, 날개는 2칸 — 안마당이 깊기보다 옆으로 넓다. 부엌은 안방 바로 앞)
 *  ㄱ자+곳간형 [건넌방|대청|대청|안방] + 날개 [부엌|곳간|곳간|헛간]
 */
const def: BuildingDef = {
  id: 'anchae',
  name: '안채',
  description: '양반가의 살림채. 기와 지붕, 장대석 기단, 대청과 툇마루. 안채가 있어야 양반 가구가 들어온다.',
  footprint: [5, 2],
  stages: [
    { id: 'site',       work: 22, materials: {} },
    { id: 'foundation', work: 54, materials: { stone: 26 } },
    { id: 'plinth',     work: 17, materials: { stone: 15 } },
    { id: 'pillars',    work: 38, materials: { wood: 20 } },
    { id: 'frame',      work: 54, materials: { wood: 28 } },
    { id: 'rafters',    work: 32, materials: { wood: 18 } },
    { id: 'walls',      work: 46, materials: { clay: 17, straw: 4, wood: 8 } },
    // 개판 → 적심 → 보토 → 암키와 → 수키와 → 용마루
    { id: 'roof',       work: 70, materials: { wood: 7, clay: 15, tile: 50 } },
  ],
  role: { type: 'housing', capacity: 7 },
  sizeScale: 1.1,
  openingStyle: 'gentry',
  visual: {
    roof: 'paljak',
    // 안채: 겹처마(부연)·와구토 (살림집에 흔한 처마 — 조사 R6·2-10)
    eaves: { buyeon: true, wagutoh: true },
    // 칸 너비: 처음 [2.6, 2.3]에서 약 9% 넓게. 대청 칸은 3.2로 더 넓다 (변형의 bayWidths.front)
    bay: [2.85, 2.5],
    // 측면 2칸 = 뒤 2.7 + 앞 2.4 (처음 2.3 + 2.3보다 약 11% 깊게)
    bayWidths: { side: [2.7, 2.4] },
    pillarHeight: 3.05,
    pillarRadius: 0.185,
    foundation: { height: 0.95, margin: 1.15, material: 'stone' },
    overhang: 1.35,
    steps: true,
    chimney: true,
    lattice: 0.075,
    walls: { finish: 'plaster' },
    // 방문 띠살, 대청 분합문은 닫아 둔다 (사람이 오면 접혀 열린다)
    gentryOpenings: { roomDoor: 'ttisal', bunhap: 'closed' },
  },
  variants: [
    {
      id: 'ilja', name: '일자형 안채', weight: 34, capacity: 7, roof: 'paljak', seedTint: true,
      plan: { shape: 'rect', front: 5, side: 2 },
      bayWidths: { front: [2.85, 2.85, 3.2, 3.2, 2.85] },
      walls: {
        front: ['door', 'door', 'open', 'open', 'door'],
        back: ['wall', 'window', 'window', 'window', 'window'],
        left: ['wall', 'window'], right: ['wall', 'window'],
      },
      maru: { type: 'daecheong', bays: [2, 3], toet: true },
      rooms: [{ use: 'kitchen', bays: [0] }, { use: 'room', bays: [1] }, { use: 'hall', bays: [2, 3] }, { use: 'room', bays: [4] }],
      partitions: [{ between: [0, 1], kind: 'kitchen' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }],
    },
    {
      id: 'giyeok', name: 'ㄱ자형 안채', weight: 28, capacity: 8, roof: 'paljak', seedTint: true, costScale: 1.2,
      plan: { shape: 'L', main: [4, 2], wing: [2, 1], wingSide: 'right' },
      bayWidths: { front: [2.85, 3.2, 3.2] },
      walls: {
        front: ['door', 'open', 'open'], wingInner: ['door', 'door'], wingFront: ['wall'],
        outer: ['wall', 'window', 'window', 'wall'], back: ['window', 'window', 'window', 'window'], end: ['wall', 'window'],
      },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }, { use: 'kitchen', bays: [4] }, { use: 'barn', bays: [5] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'kitchen' }, { between: [3, 4], kind: 'door' }],
    },
    {
      id: 'digeut', name: 'ㄷ자형 안채', weight: 18, capacity: 11, roof: 'paljak', seedTint: true, costScale: 1.6,
      // 몸통(두 날개를 잇는 가운데 채)을 6칸으로 길게 (처음 4칸), 날개는 2칸 — 안마당이 옆으로 넓은 ㄷ자.
      // 몸통 양 끝 칸은 날개와 기둥을 나누는 모서리 칸, 정면에 드러나는 가운데 4칸 = [윗방|대청|대청|건넌방]
      plan: { shape: 'U', main: [6, 2], wing: [2, 1] },
      bayWidths: { front: [2.85, 3.2, 3.2, 2.85] },
      walls: {
        front: ['door', 'open', 'open', 'door'], wingInner: ['door', 'door'], wingFront: ['wall'],
        outer: ['wall', 'window', 'wall', 'window'], back: ['window', 'window', 'window', 'window', 'window', 'window'],
      },
      maru: { type: 'daecheong', bays: [2, 3], toet: true },
      // 칸: 몸통 0~5 · 왼날개 6,7 · 오른날개 8,9 (날개는 모서리 칸에서 앞으로)
      rooms: [
        { use: 'room', bays: [0] }, { use: 'room', bays: [1] }, { use: 'hall', bays: [2, 3] }, { use: 'room', bays: [4] }, { use: 'room', bays: [5] },
        { use: 'kitchen', bays: [6] }, { use: 'barn', bays: [7] }, { use: 'room', bays: [8] }, { use: 'barn', bays: [9] },
      ],
      partitions: [
        { between: [0, 1], kind: 'door' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }, { between: [3, 4], kind: 'door' },
        { between: [0, 5], kind: 'kitchen' }, { between: [5, 6], kind: 'wall' }, { between: [4, 7], kind: 'door' }, { between: [7, 8], kind: 'wall' },
      ],
    },
    {
      // 다른 ㄱ자 기와집처럼 팔작 (2026-12-23 — 맞배였을 때 곳간 날개 끝이 박공으로 드러나 어울리지 않았고,
      // 날개만 팔작으로 하면 맞배 몸채 끝이 곳간 지붕 위로 작은 박공으로 솟았다)
      id: 'giyeok_barn', name: 'ㄱ자 곳간형 안채', weight: 20, capacity: 8, roof: 'paljak', seedTint: true, costScale: 1.35,
      plan: { shape: 'L', main: [4, 2], wing: [4, 1], wingSide: 'right' },
      bayWidths: { front: [2.85, 3.2, 3.2] },
      walls: {
        front: ['door', 'open', 'open'], wingInner: ['door', 'door', 'door', 'open'], wingFront: ['wall'],
        outer: ['wall', 'window', 'window', 'wall', 'wall', 'wall'], back: ['window', 'window', 'window', 'window'], end: ['wall', 'window'],
      },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }, { use: 'kitchen', bays: [4] }, { use: 'barn', bays: [5] }, { use: 'barn', bays: [6, 7] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'kitchen' }, { between: [3, 4], kind: 'door' }, { between: [4, 5], kind: 'wall' }],
    },
  ],
  buildable: true,
  allowedPlots: ['gentry'],
};

export default def;
