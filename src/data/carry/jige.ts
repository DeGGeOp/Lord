import type { ResourceId } from '../resources';
import { brickSlots, type CarryLayout, type PieceKind } from './types';

/**
 * 지게 짐 레이아웃. 새 자원은 여기에 항목 하나만 더하면 된다.
 * 적재 공간: 가지 위(y=0)부터 머리 조금 위(y≈1.1)까지, 등판 뒤(z ≤ −0.04).
 */
const JIGE_BOUNDS = { min: [-0.42, -0.02, -0.56] as [number, number, number], max: [0.42, 1.12, -0.03] as [number, number, number] };

/** 바지게에 광석: 큰 덩이 아래, 작은 덩이 위 (data/ores 종류별 색) */
function oreJige(res: ResourceId, L: PieceKind, S: PieceKind): CarryLayout {
  return {
    resource: res, container: 'bajige', pattern: 'pile', capacity: 4,
    slots: [
      { piece: L, pos: [-0.1, 0.1, -0.2] }, { piece: L, pos: [0.11, 0.1, -0.23] }, { piece: L, pos: [0, 0.1, -0.36] },
      { piece: S, pos: [-0.05, 0.22, -0.24] }, { piece: S, pos: [0.08, 0.21, -0.31] }, { piece: S, pos: [-0.04, 0.2, -0.38] },
      { piece: S, pos: [0.02, 0.3, -0.29], small: true },
    ],
    bounds: JIGE_BOUNDS,
    jitter: { scale: 0.12, rot: 3.14 },
  };
}

export const JIGE_LAYOUTS: CarryLayout[] = [
  oreJige('ore_copper', 'oreCuL', 'oreCuS'),
  oreJige('ore_iron', 'oreFeL', 'oreFeS'),
  oreJige('ore_gold', 'oreAuL', 'oreAuS'),
  {
    // 통나무를 가로로 눕혀 가지에 걸친다: 3 → 2 → 1 엇갈림. 양옆으로 조금 나온다
    resource: 'wood', container: 'none', pattern: 'brick', capacity: 4,
    slots: brickSlots('log', [3, 2, 1], { gap: 0.118, rise: 0.102, z: -0.215, y0: 0.06 }),
    rope: { axis: 'x', at: [-0.16, 0.16], pad: 0.02 },
    bounds: JIGE_BOUNDS,
    jitter: { scale: 0.1, rot: 0.04 },
  },
  {
    // 볏단을 세워 다발로: 뒤에 둘, 앞에 하나 더
    resource: 'straw', container: 'none', pattern: 'bundle', capacity: 6,
    slots: [
      { piece: 'sheaf', pos: [-0.12, 0, -0.18] },
      { piece: 'sheaf', pos: [0.12, 0, -0.18] },
      { piece: 'sheaf', pos: [0, 0, -0.36] },
    ],
    rope: { axis: 'y', at: [0.3, 0.62], pad: 0.015 },
    bounds: JIGE_BOUNDS,
    jitter: { scale: 0.06, rot: 0.08 },
  },
  {
    // 바지게 안: 큰 돌이 아래, 작은 돌이 위. 바구니 위로 살짝 솟는다
    resource: 'stone', container: 'bajige', pattern: 'pile', capacity: 4,
    slots: [
      { piece: 'stoneL', pos: [-0.1, 0.1, -0.2] },
      { piece: 'stoneL', pos: [0.11, 0.1, -0.22] },
      { piece: 'stoneL', pos: [0, 0.1, -0.36] },
      { piece: 'stoneM', pos: [-0.06, 0.24, -0.22] },
      { piece: 'stoneM', pos: [0.08, 0.23, -0.3] },
      { piece: 'stoneM', pos: [-0.04, 0.22, -0.38] },
      { piece: 'stoneS', pos: [0.02, 0.33, -0.27], small: true },
      { piece: 'stoneS', pos: [-0.1, 0.31, -0.32], small: true },
    ],
    bounds: JIGE_BOUNDS,
    jitter: { scale: 0.12, rot: 3.14 },
  },
  {
    // 바지게에 흙: 한 삽씩 담기고 봉우리가 높아진다 (pattern mound: 슬롯 = 삽)
    resource: 'clay', container: 'bajige', pattern: 'mound', capacity: 4,
    slots: [0, 1, 2, 3].map(() => ({ piece: 'clayLump' as const, pos: [0, 0.12, -0.28] as [number, number, number] })),
    bounds: JIGE_BOUNDS,
  },
  {
    // 기와를 세워 겹친 묶음 2줄, 사이에 짚을 받치고 묶는다
    resource: 'tile', container: 'none', pattern: 'stack', capacity: 8,
    slots: [
      { piece: 'tileRow', pos: [0, 0.01, -0.14] },
      { piece: 'strawPad', pos: [0, 0.02, -0.25], small: true },
      { piece: 'tileRow', pos: [0, 0.01, -0.36] },
      { piece: 'tileRow', pos: [0, 0.29, -0.14] },
      { piece: 'tileRow', pos: [0, 0.29, -0.36] },
    ],
    rope: { axis: 'x', at: [-0.12, 0.12], pad: 0.02 },
    bounds: JIGE_BOUNDS,
  },
  {
    // 고기: 짚에 싼 덩이를 바지게에 담아 위를 새끼로 묶는다
    resource: 'meat', container: 'bajige', pattern: 'pile', capacity: 12,
    slots: [
      { piece: 'meat', pos: [-0.09, 0.12, -0.22] },
      { piece: 'meat', pos: [0.1, 0.12, -0.3] },
      { piece: 'meat', pos: [0, 0.25, -0.26] },
      { piece: 'meat', pos: [-0.05, 0.12, -0.4], small: true },
    ],
    bounds: JIGE_BOUNDS,
    jitter: { scale: 0.1, rot: 0.6 },
  },
  {
    // 생선: 바지게에 수북이 담는다
    resource: 'fish', container: 'bajige', pattern: 'pile', capacity: 12,
    slots: [
      { piece: 'fish', pos: [-0.08, 0.1, -0.24] },
      { piece: 'fish', pos: [0.08, 0.1, -0.3] },
      { piece: 'fish', pos: [-0.04, 0.15, -0.36] },
      { piece: 'fish', pos: [0.05, 0.19, -0.26] },
      { piece: 'fish', pos: [0, 0.1, -0.42], small: true },
    ],
    bounds: JIGE_BOUNDS,
    jitter: { scale: 0.1, rot: 0.9 },
  },
  {
    // 가마니 2개를 눕혀 얹는다
    resource: 'rice', container: 'none', pattern: 'brick', capacity: 4,
    slots: [
      { piece: 'sack', pos: [0, 0.1, -0.24] },
      { piece: 'sack', pos: [0, 0.32, -0.22], rot: [0, 0, 0.05] },
    ],
    rope: { axis: 'x', at: [-0.14, 0.14], pad: 0.015 },
    bounds: JIGE_BOUNDS,
    jitter: { scale: 0.05, rot: 0.05 },
  },
];
