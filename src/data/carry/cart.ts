import { brickSlots, type CarryLayout, type CarrySlot } from './types';

/**
 * 수레 짐칸 레이아웃 (지게와 같은 슬롯 규칙 — 아래부터 차례로 채운다).
 * 원점 = 짐칸 바닥 가운데, +X 오른쪽, +Z 앞(소 쪽). 짐칸 안쪽 1.2 × 1.7m, 옆널 높이 0.3m.
 */
const CART_BOUNDS = { min: [-0.62, -0.02, -0.9] as [number, number, number], max: [0.62, 0.95, 0.9] as [number, number, number] };

/** 큰 돌을 바닥에 격자로, 그 위에 작은 돌 */
function stonePile(): CarrySlot[] {
  const out: CarrySlot[] = [];
  for (const z of [-0.6, -0.2, 0.2, 0.6]) for (const x of [-0.36, 0, 0.36]) out.push({ piece: 'stoneL', pos: [x, 0.12, z], scale: 1.6 });
  for (const z of [-0.45, 0, 0.45]) for (const x of [-0.2, 0.2]) out.push({ piece: 'stoneM', pos: [x, 0.33, z], scale: 1.7 });
  return out;
}

export const CART_LAYOUTS: CarryLayout[] = [
  {
    resource: 'stone', container: 'none', pattern: 'pile', capacity: 12,
    slots: stonePile(),
    bounds: CART_BOUNDS,
    jitter: { scale: 0.12, rot: 3.14 },
  },
  {
    // 통나무를 길이 방향으로 눕혀 5 → 4 → 3
    resource: 'wood', container: 'none', pattern: 'brick', capacity: 12,
    slots: brickSlots('log', [5, 4, 3], { gap: 0.2, rise: 0.17, z: 0, y0: 0.1, rot: [0, Math.PI / 2, 0] })
      .map((s) => ({ ...s, pos: [s.pos[2], s.pos[1], 0] as [number, number, number], scale: 2.2 })),
    bounds: CART_BOUNDS,
    jitter: { scale: 0.08, rot: 0.04 },
  },
  {
    resource: 'straw', container: 'none', pattern: 'bundle', capacity: 12,
    slots: [-0.55, -0.18, 0.18, 0.55].flatMap((z) => [-0.3, 0, 0.3].map((x) => ({ piece: 'sheaf' as const, pos: [x, 0, z] as [number, number, number], scale: 1.3 }))),
    bounds: CART_BOUNDS,
    jitter: { scale: 0.06, rot: 0.08 },
  },
  {
    resource: 'rice', container: 'none', pattern: 'brick', capacity: 12,
    slots: [0.1, 0.27, 0.44].flatMap((y, r) => [-0.5, 0, 0.5].slice(0, 3 - (r === 2 ? 1 : 0)).flatMap((z) => [-0.25, 0.25].map((x) => ({ piece: 'sack' as const, pos: [x, y, z] as [number, number, number], rot: [0, Math.PI / 2, 0] as [number, number, number], scale: 1.4 })))),
    bounds: CART_BOUNDS,
    jitter: { scale: 0.05, rot: 0.1 },
  },
];
