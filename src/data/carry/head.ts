import type { ResourceId } from '../resources';
import type { CarryLayout, PieceKind } from './types';

/**
 * 여성 운반: 머리에 똬리 + 함지(넓은 나무 그릇)/광주리를 이고 그 안에 담는다.
 * 함지에 담을 수 없는 긴 목재는 두 팔로 안는다 (container 'none', 좌표는 가슴 앞 기준).
 * 머리 좌표: 원점 = 정수리, 똬리 위 그릇 바닥 ≈ y 0.05.
 */
const HEAD_BOUNDS = { min: [-0.3, 0, -0.3] as [number, number, number], max: [0.3, 0.42, 0.3] as [number, number, number] };

/** 함지에 광석 (큰 덩이 아래, 작은 덩이 위) */
const oreHead = (res: ResourceId, L: PieceKind, S: PieceKind): CarryLayout => ({
  resource: res, container: 'hamji', pattern: 'pile', capacity: 3,
  slots: [
    { piece: L, pos: [-0.08, 0.12, 0.02] }, { piece: L, pos: [0.08, 0.12, -0.03] },
    { piece: S, pos: [0.0, 0.13, 0.1] }, { piece: S, pos: [0.01, 0.21, -0.01] },
  ],
  bounds: HEAD_BOUNDS,
  jitter: { scale: 0.12, rot: 3.14 },
});

export const HEAD_LAYOUTS: CarryLayout[] = [
  oreHead('ore_copper', 'oreCuL', 'oreCuS'),
  oreHead('ore_iron', 'oreFeL', 'oreFeS'),
  oreHead('ore_gold', 'oreAuL', 'oreAuS'),
  {
    resource: 'stone', container: 'hamji', pattern: 'pile', capacity: 3,
    slots: [
      { piece: 'stoneL', pos: [-0.08, 0.12, 0.02] },
      { piece: 'stoneL', pos: [0.08, 0.12, -0.03] },
      { piece: 'stoneM', pos: [0.0, 0.13, 0.1] },
      { piece: 'stoneM', pos: [0.01, 0.22, -0.01] },
      { piece: 'stoneS', pos: [-0.07, 0.23, 0.06], small: true },
    ],
    bounds: HEAD_BOUNDS,
    jitter: { scale: 0.12, rot: 3.14 },
  },
  {
    resource: 'clay', container: 'samtaegi', pattern: 'mound', capacity: 3,
    slots: [0, 1, 2].map(() => ({ piece: 'clayLump' as const, pos: [0, 0.1, 0] as [number, number, number] })),
    bounds: HEAD_BOUNDS,
  },
  {
    resource: 'straw', container: 'gwangju', pattern: 'bundle', capacity: 4,
    slots: [
      // 볏단을 눕혀 엇갈리게 (밑동이 서로 반대쪽)
      { piece: 'sheaf', pos: [0.19, 0.1, -0.05], rot: [0, 0, 1.57], scale: 0.6 },
      { piece: 'sheaf', pos: [-0.19, 0.17, 0.05], rot: [0, 0, -1.57], scale: 0.6 },
    ],
    bounds: { min: [-0.36, 0, -0.3], max: [0.36, 0.42, 0.3] },
    jitter: { scale: 0.05, rot: 0.08 },
  },
  {
    resource: 'fish', container: 'gwangju', pattern: 'pile', capacity: 6,
    slots: [
      { piece: 'fish', pos: [-0.06, 0.1, 0] },
      { piece: 'fish', pos: [0.06, 0.1, 0.04] },
      { piece: 'fish', pos: [0, 0.15, -0.03] },
      { piece: 'fish', pos: [0.02, 0.19, 0.02], small: true },
    ],
    bounds: HEAD_BOUNDS,
    jitter: { scale: 0.08, rot: 0.9 },
  },
  {
    resource: 'meat', container: 'gwangju', pattern: 'pile', capacity: 6,
    slots: [
      { piece: 'meat', pos: [-0.07, 0.12, 0], scale: 0.8 },
      { piece: 'meat', pos: [0.08, 0.12, 0.03], scale: 0.8 },
      { piece: 'meat', pos: [0, 0.2, -0.02], scale: 0.75 },
    ],
    bounds: HEAD_BOUNDS,
    jitter: { scale: 0.08, rot: 0.6 },
  },
  {
    resource: 'rice', container: 'gwangju', pattern: 'pile', capacity: 2,
    slots: [{ piece: 'sack', pos: [0, 0.13, 0], scale: 0.75 }],
    bounds: { min: [-0.36, 0, -0.3], max: [0.36, 0.42, 0.3] },
  },
  {
    resource: 'tile', container: 'gwangju', pattern: 'stack', capacity: 4,
    slots: [
      { piece: 'tileRow', pos: [0, 0.03, 0.05], scale: 0.8 },
      { piece: 'tileRow', pos: [0, 0.03, -0.08], scale: 0.8 },
    ],
    bounds: HEAD_BOUNDS,
  },
];

/** 안아 나르기 (긴 목재) */
export const ARMS_LAYOUTS: CarryLayout[] = [
  {
    resource: 'wood', container: 'none', pattern: 'brick', capacity: 2,
    slots: [
      { piece: 'log', pos: [0, -0.02, 0.0], rot: [0, 0.25, 0], scale: 0.85 },
      { piece: 'log', pos: [0, 0.08, -0.03], rot: [0, 0.2, 0], scale: 0.85 },
    ],
    bounds: { min: [-0.45, -0.15, -0.2], max: [0.45, 0.25, 0.2] },
    jitter: { scale: 0.08, rot: 0.05 },
  },
];
