import type { BuildingDef } from './types';

/**
 * 안채: 양반가 부지(돌담 이상)의 안주인 살림채. 사랑채보다 크다 (칸 수·기단·지붕).
 * 다듬은 장대석 두 벌 이상 기단 + 가운데 돌계단, 굵은 둥근 기둥, 대청 우물마루, 정면 전체 툇마루.
 * 안채가 있어야 가구가 든다. 사랑채(sarangchae)는 따로 짓는 건물 — 정원·만족도를 보탠다.
 * 크기는 데이터로만: 칸 너비(bay·bayWidths — 대청 칸이 가장 넓다), 측면 2칸(뒤 방 칸이 더 깊다), 기단 너비·처마 깊이.
 *
 * 평면 (정면이 아래, 칸 번호는 몸채 정면 왼쪽부터 → 날개채는 모서리에서 바깥으로):
 *  일자형      [부엌|안방|대청|대청|건넌방|찬방]
 *  ㄱ자형      [건넌방|대청|대청|안방] + 날개 [부엌|찬방|곳간]   (부엌이 안마당 쪽으로 문)
 *  ㄷ자형      [안방|대청|대청|건넌방] + 왼날개 [안방|부엌|찬방|곳간] · 오른날개 [건넌방|방|곳간|헛간]
 *  ㄱ자+곳간형 [건넌방|대청|대청|안방] + 날개 [부엌|찬방|곳간|곳간|헛간]
 */
const def: BuildingDef = {
  id: 'anchae',
  name: '안채',
  description: '양반가의 살림채. 기와 지붕, 장대석 기단, 대청과 툇마루. 안채가 있어야 양반 가구가 들어온다.',
  footprint: [6, 2],
  stages: [
    { id: 'site',       work: 24, materials: {} },
    { id: 'foundation', work: 60, materials: { stone: 28 } },
    { id: 'plinth',     work: 18, materials: { stone: 16 } },
    { id: 'pillars',    work: 42, materials: { wood: 22 } },
    { id: 'frame',      work: 60, materials: { wood: 30 } },
    { id: 'rafters',    work: 36, materials: { wood: 20 } },
    { id: 'walls',      work: 52, materials: { clay: 18, straw: 4, wood: 10 } },
    // 개판 → 적심 → 보토 → 암키와 → 수키와 → 용마루
    { id: 'roof',       work: 76, materials: { wood: 8, clay: 16, tile: 56 } },
  ],
  role: { type: 'housing', capacity: 8 },
  sizeScale: 1.1,
  openingStyle: 'gentry',
  visual: {
    roof: 'paljak',
    // 칸 너비: 예전 [2.6, 2.3]에서 정면 약 15% 넓게, 측면 2칸 = 뒤 2.9 + 앞 2.6 (예전 2.3 + 2.3)
    bay: [3.0, 2.7],
    bayWidths: { side: [2.9, 2.6] },
    pillarHeight: 3.1,
    pillarRadius: 0.2,
    // 기단은 처마선 가까이까지 넓게, 처마도 그만큼 깊게
    foundation: { height: 0.95, margin: 1.3, material: 'stone' },
    overhang: 1.45,
    steps: true,
    chimney: true,
    lattice: 0.075,
    walls: { finish: 'plaster' },
    // 방문 띠살, 대청 분합문은 닫아 둔다 (사람이 오면 접혀 열린다)
    gentryOpenings: { roomDoor: 'ttisal', bunhap: 'closed' },
  },
  variants: [
    {
      id: 'ilja', name: '일자형 안채', weight: 34, capacity: 8, roof: 'paljak', seedTint: true,
      plan: { shape: 'rect', front: 6, side: 2 },
      bayWidths: { front: [2.9, 3.0, 3.5, 3.5, 3.0, 2.7] },
      walls: {
        front: ['door', 'door', 'open', 'open', 'door', 'door'],
        back: ['window', 'window', 'window', 'window', 'window', 'wall'],
        left: ['wall', 'window'], right: ['wall', 'window'],
      },
      maru: { type: 'daecheong', bays: [2, 3], toet: true },
      rooms: [{ use: 'kitchen', bays: [0] }, { use: 'room', bays: [1] }, { use: 'hall', bays: [2, 3] }, { use: 'room', bays: [4] }, { use: 'barn', bays: [5] }],
      partitions: [{ between: [0, 1], kind: 'kitchen' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }, { between: [3, 4], kind: 'door' }],
    },
    {
      id: 'giyeok', name: 'ㄱ자형 안채', weight: 28, capacity: 9, roof: 'paljak', seedTint: true, costScale: 1.3,
      plan: { shape: 'L', main: [4, 2], wing: [3, 1], wingSide: 'right' },
      bayWidths: { front: [3.0, 3.5, 3.5], wing: [2.9, 2.7, 2.7] },
      walls: {
        front: ['door', 'open', 'open'], wingInner: ['door', 'door', 'door'], wingFront: ['wall'],
        outer: ['wall', 'window', 'window', 'wall', 'wall'], back: ['window', 'window', 'window', 'window'], end: ['wall', 'window'],
      },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }, { use: 'kitchen', bays: [4] }, { use: 'barn', bays: [5] }, { use: 'barn', bays: [6] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'kitchen' }, { between: [3, 4], kind: 'door' }, { between: [4, 5], kind: 'wall' }],
    },
    {
      id: 'digeut', name: 'ㄷ자형 안채', weight: 18, capacity: 12, roof: 'paljak', seedTint: true, costScale: 1.8,
      // 날개채를 4칸으로 늘려(예전 2칸) 안마당을 깊게 감싼다
      plan: { shape: 'U', main: [4, 2], wing: [4, 1] },
      bayWidths: { front: [3.6, 3.6], wing: [2.9, 2.7, 2.7, 2.6] },
      walls: {
        front: ['open', 'open'], wingInner: ['door', 'door', 'door', 'door'], wingFront: ['wall'],
        outer: ['wall', 'window', 'window', 'wall', 'window', 'wall'], back: ['window', 'window', 'window', 'window'],
      },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      // 칸: 몸채 0~3 · 왼날개 4~7 · 오른날개 8~11
      rooms: [
        { use: 'room', bays: [0, 4] }, { use: 'kitchen', bays: [5] }, { use: 'barn', bays: [6] }, { use: 'barn', bays: [7] },
        { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3, 8] }, { use: 'room', bays: [9] }, { use: 'barn', bays: [10, 11] },
      ],
      partitions: [
        { between: [0, 1], kind: 'kitchen' }, { between: [1, 2], kind: 'door' }, { between: [2, 3], kind: 'wall' },
        { between: [0, 4], kind: 'tallDoor' }, { between: [4, 5], kind: 'tallDoor' }, { between: [5, 6], kind: 'door' }, { between: [6, 7], kind: 'wall' },
      ],
    },
    {
      id: 'giyeok_barn', name: 'ㄱ자 곳간형 안채', weight: 20, capacity: 9, roof: 'matbae', seedTint: true, costScale: 1.5,
      plan: { shape: 'L', main: [4, 2], wing: [5, 1], wingSide: 'right' },
      bayWidths: { front: [3.0, 3.5, 3.5], wing: [2.9, 2.7, 2.6, 2.6, 2.6] },
      walls: {
        front: ['door', 'open', 'open'], wingInner: ['door', 'door', 'door', 'open', 'open'], wingFront: ['wall'],
        outer: ['wall', 'window', 'window', 'wall', 'wall', 'wall', 'wall'], back: ['window', 'window', 'window', 'window'], end: ['wall', 'window'],
      },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }, { use: 'kitchen', bays: [4] }, { use: 'barn', bays: [5] }, { use: 'barn', bays: [6, 7] }, { use: 'barn', bays: [8] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'kitchen' }, { between: [3, 4], kind: 'door' }, { between: [4, 5], kind: 'wall' }, { between: [5, 6], kind: 'wall' }],
    },
  ],
  buildable: true,
  allowedPlots: ['gentry'],
};

export default def;
