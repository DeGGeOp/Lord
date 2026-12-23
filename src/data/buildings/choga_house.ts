import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'choga_house',
  name: '초가집',
  description: '볏짚으로 지붕을 인 백성의 집. 주민이 산다.',
  footprint: [3, 2],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 20, materials: { stone: 4 } },
    { id: 'plinth',     work: 8,  materials: { stone: 6 } },
    { id: 'pillars',    work: 20, materials: { wood: 6 } },
    { id: 'frame',      work: 25, materials: { wood: 8 } },
    { id: 'rafters',    work: 15, materials: { wood: 5 } },
    { id: 'walls',      work: 24, materials: { clay: 8, straw: 4 } },
    { id: 'roof',       work: 20, materials: { straw: 12 } },
  ],
  role: { type: 'housing', capacity: 5 },
  visual: {
    roof: 'choga',
    chimney: true,
    // ㄱ자·ㄴ자집 날개채: 몸채(측면 1칸 3.0m)와 폭이 같아 용마름이 같은 높이로 맞붙었다 →
    // 날개채를 좁혀 용마름이 0.3m 낮고 몸채 지붕 경사면에서 끝나게 (0.6m면 날개채가 1m로 너무 좁다)
    // 초가는 예전 그대로 (날개채가 좁고 조금 낮다)
    wingRoof: { depth: 0.82, minDrop: 0.3 },
  },
  // 배치할 때 weight 비율로 무작위 선택 (Tab으로 직접 바꿀 수 있다)
  // 비율(칸 폭·기둥 높이·물매·처마·볏짚 두께)은 types.ts의 CHOGA_STYLE에서 조정
  variants: [
    {
      id: 'ilja', name: '일자집', weight: 60, capacity: 5,
      plan: { shape: 'rect', front: 3, side: 2 },
      // 바깥 문은 가운데 방 문 하나 — 부엌은 큰 방을 거쳐 샛문으로
      walls: { front: ['wall', 'door', 'window'], back: ['wall', 'window', 'wall'] },
      // [부엌 | 큰 방]
      rooms: [{ use: 'kitchen', bays: [0] }, { use: 'room', bays: [1, 2] }],
      partitions: [{ between: [0, 1], kind: 'kitchen' }],
      maru: { type: 'toet' },
    },
    {
      // 긴 쪽(몸채 5칸) 정중앙 칸에 문, 마당(꺾인 안쪽)을 향한다
      // 몸채 칸 폭: 모서리 칸(=날개채 너비 3.0)과 합이 같도록 [2.6, 2.6 | 3.0 | 2.2, 3.0] → 가운데 칸이 정확히 중심
      id: 'giyeok', name: 'ㄱ자집', weight: 16, capacity: 6,
      plan: { shape: 'L', main: [5, 1], wing: [2, 1], wingSide: 'right' },
      bay: [2.4, 3.0],
      bayWidths: { front: [2.6, 2.6, 3.0, 2.2], wing: [2.6, 2.6] },
      walls: {
        front: ['window', 'window', 'door', 'wall'], wingInner: ['window', 'window'], wingFront: ['wall'],
        outer: ['wall', 'window', 'wall'], back: ['wall', 'window', 'wall', 'window', 'wall'],
      },
      maru: { type: 'toet' },
      // 몸채: [부엌 | 안방(가운데 문)] · 모서리 칸 + 날개채: 건넌방 — 모서리 벽(방문)으로 나눈다
      rooms: [{ use: 'kitchen', bays: [0] }, { use: 'room', bays: [1, 2, 3] }, { use: 'room', bays: [4, 5, 6] }],
      partitions: [{ between: [0, 1], kind: 'kitchen' }, { between: [1, 2], kind: 'door' }],
    },
    {
      // ㄱ자집을 좌우로 뒤집은 꼴 (창호 데이터도 자동으로 뒤집힌다)
      id: 'nieun', name: 'ㄴ자집', weight: 16, capacity: 6, aliases: ['giyeok_l'],
      plan: { shape: 'L', main: [5, 1], wing: [2, 1], wingSide: 'left' },
      bay: [2.4, 3.0],
      bayWidths: { front: [2.6, 2.6, 3.0, 2.2], wing: [2.6, 2.6] },
      walls: {
        front: ['window', 'window', 'door', 'wall'], wingInner: ['window', 'window'], wingFront: ['wall'],
        outer: ['wall', 'window', 'wall'], back: ['wall', 'window', 'wall', 'window', 'wall'],
      },
      maru: { type: 'toet' },
      rooms: [{ use: 'kitchen', bays: [0] }, { use: 'room', bays: [1, 2, 3] }, { use: 'room', bays: [4, 5, 6] }],
      partitions: [{ between: [0, 1], kind: 'kitchen' }, { between: [1, 2], kind: 'door' }],
    },
    {
      // 흔하지 않은 구조라 가끔만 나온다. 트인 칸 전체가 앞뒤로 트인 마루 — 양쪽 방채를 잇는다
      id: 'tong', name: '가운데 트인 집', weight: 8, capacity: 5,
      plan: { shape: 'rect', front: 4, side: 2, openBay: 1 },
      walls: { front: ['window', 'open', 'door', 'window'], back: ['wall', 'window', 'open', 'wall'] }, // 뒷면은 오른쪽 칸부터
      // [부엌][트인 마루 칸][큰 방] — 부엌 벽은 트인 칸 쪽 칸막이(샛문 + 벽), 오른쪽 방은 하나
      rooms: [{ use: 'kitchen', bays: [0] }, { use: 'hall', bays: [1] }, { use: 'room', bays: [2, 3] }],
      partitions: [],
      maru: { type: 'toet' },
    },
  ],
  buildable: true,
  allowedPlots: ['commoner'],
};

export default def;
