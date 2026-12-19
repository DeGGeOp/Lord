import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'choga_house',
  name: '초가집',
  hanja: '草家',
  description: '볏짚으로 지붕을 인 백성의 집. 주민이 산다.',
  footprint: [3, 1],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 20, materials: { stone: 4 } },
    { id: 'plinth',     work: 8,  materials: { stone: 6 } },
    { id: 'pillars',    work: 20, materials: { wood: 6 } },
    { id: 'frame',      work: 25, materials: { wood: 8 } },
    { id: 'rafters',    work: 15, materials: { wood: 5 } },
    { id: 'walls',      work: 25, materials: { clay: 10, straw: 4 } },
    { id: 'roof',       work: 20, materials: { straw: 12 } },
  ],
  role: { type: 'housing', capacity: 5 },
  visual: {
    roof: 'choga',
    chimney: true,
  },
  // 배치할 때 weight 비율로 무작위 선택 (Tab으로 직접 바꿀 수 있다)
  variants: [
    {
      id: 'ilja', name: '일자집', weight: 60,
      plan: { shape: 'rect', front: 3, side: 1 },
      walls: { front: ['door', 'door', 'window'], back: ['wall', 'window', 'wall'] },
      // 부엌(왼쪽 칸)을 뺀 두 방 앞에 툇마루
      maru: { type: 'toet', bays: [1, 2] },
    },
    {
      id: 'giyeok', name: 'ㄱ자집', weight: 16,
      plan: { shape: 'L', main: [3, 1], wing: [2, 1], wingSide: 'right' },
      walls: { front: ['window', 'door'], wingInner: ['door', 'window'], wingFront: ['wall'], outer: ['wall', 'window', 'wall'], back: ['wall', 'window', 'wall'] },
      maru: { type: 'toet' },
    },
    {
      id: 'giyeok_l', name: 'ㄱ자집 (왼쪽)', weight: 16,
      plan: { shape: 'L', main: [3, 1], wing: [2, 1], wingSide: 'left' },
      walls: { front: ['window', 'door'], wingInner: ['door', 'window'], wingFront: ['wall'], outer: ['wall', 'window', 'wall'], back: ['wall', 'window', 'wall'] },
      maru: { type: 'toet' },
    },
    {
      // 흔하지 않은 구조라 가끔만 나온다. 트인 칸은 흙바닥, 양옆 칸에만 마루
      id: 'tong', name: '가운데 트인 집', weight: 8,
      plan: { shape: 'rect', front: 4, side: 1, openBay: 1 },
      walls: { front: ['window', 'open', 'door', 'window'], back: ['wall', 'open', 'window', 'wall'] },
      maru: { type: 'toet' },
    },
  ],
  buildable: true,
};

export default def;
