import type { BuildingDef } from './types';

/**
 * 안채: 양반가 부지(돌담 이상)의 안주인 살림채. 사랑채보다 크다 (칸 수·기단·지붕).
 * 다듬은 장대석 두 벌 이상 기단 + 가운데 돌계단, 굵은 둥근 기둥, 대청 우물마루, 정면 전체 툇마루.
 * 안채가 있어야 가구가 든다. 사랑채(sarangchae)는 따로 짓는 건물 — 정원·만족도를 보탠다.
 *
 * 평면 (정면이 아래, 칸 번호는 몸채 정면 왼쪽부터 → 날개채는 모서리에서 바깥으로):
 *  일자형      [부엌|안방|대청|대청|건넌방]
 *  ㄱ자형      [건넌방|대청|대청|안방] + 날개 [부엌|찬방]   (부엌이 안마당 쪽으로 문)
 *  ㄷ자형      [안방|대청|대청|건넌방] + 왼날개 [안방|부엌] · 오른날개 [건넌방|곳간]
 *  ㄱ자+곳간형 [건넌방|대청|대청|안방] + 날개 [부엌|찬방|곳간|헛간]
 */
const def: BuildingDef = {
  id: 'anchae',
  name: '안채',
  description: '양반가의 살림채. 기와 지붕, 장대석 기단, 대청과 툇마루. 안채가 있어야 양반 가구가 들어온다.',
  footprint: [5, 2],
  stages: [
    { id: 'site',       work: 20, materials: {} },
    { id: 'foundation', work: 50, materials: { stone: 24 } },
    { id: 'plinth',     work: 16, materials: { stone: 14 } },
    { id: 'pillars',    work: 36, materials: { wood: 18 } },
    { id: 'frame',      work: 50, materials: { wood: 26 } },
    { id: 'rafters',    work: 30, materials: { wood: 16 } },
    { id: 'walls',      work: 42, materials: { clay: 16, straw: 4, wood: 6 } },
    // 개판 → 적심 → 보토 → 암키와 → 수키와 → 용마루
    { id: 'roof',       work: 64, materials: { wood: 6, clay: 14, tile: 46 } },
  ],
  role: { type: 'housing', capacity: 7 },
  sizeScale: 1.1,
  visual: {
    roof: 'paljak',
    bay: [2.6, 2.3],
    pillarHeight: 2.95,
    pillarRadius: 0.19,
    foundation: { height: 0.95, margin: 1.0, material: 'stone' },
    steps: true,
    chimney: true,
    lattice: 0.075,
    walls: { finish: 'plaster' },
  },
  variants: [
    {
      id: 'ilja', name: '일자형 안채', weight: 34, capacity: 7, roof: 'paljak', seedTint: true,
      plan: { shape: 'rect', front: 5, side: 2 },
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
      walls: {
        front: ['door', 'open', 'open'], wingInner: ['door', 'door'], wingFront: ['wall'],
        outer: ['wall', 'window', 'window', 'wall'], back: ['window', 'window', 'window', 'window'], end: ['wall', 'window'],
      },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3] }, { use: 'kitchen', bays: [4] }, { use: 'barn', bays: [5] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'kitchen' }, { between: [3, 4], kind: 'door' }],
    },
    {
      id: 'digeut', name: 'ㄷ자형 안채', weight: 18, capacity: 10, roof: 'paljak', seedTint: true, costScale: 1.5,
      plan: { shape: 'U', main: [4, 2], wing: [2, 1] },
      walls: {
        front: ['open', 'open'], wingInner: ['door', 'door'], wingFront: ['wall'],
        outer: ['wall', 'window', 'window', 'wall'], back: ['window', 'window', 'window', 'window'],
      },
      maru: { type: 'daecheong', bays: [1, 2], toet: true },
      // 칸: 몸채 0~3 · 왼날개 4,5 · 오른날개 6,7
      rooms: [{ use: 'room', bays: [0, 4] }, { use: 'kitchen', bays: [5] }, { use: 'hall', bays: [1, 2] }, { use: 'room', bays: [3, 6] }, { use: 'barn', bays: [7] }],
      partitions: [{ between: [0, 1], kind: 'kitchen' }, { between: [0, 2], kind: 'tallDoor' }, { between: [2, 3], kind: 'tallDoor' }, { between: [3, 4], kind: 'wall' }],
    },
    {
      id: 'giyeok_barn', name: 'ㄱ자 곳간형 안채', weight: 20, capacity: 8, roof: 'matbae', seedTint: true, costScale: 1.35,
      plan: { shape: 'L', main: [4, 2], wing: [4, 1], wingSide: 'right' },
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
