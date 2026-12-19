import type { Sex } from '../appearance/types';
import type { ResourceId } from '../resources';
import { ARMS_LAYOUTS, HEAD_LAYOUTS } from './head';
import { JIGE_LAYOUTS } from './jige';
import { CART_LAYOUTS } from './cart';
import { filledCount, type CarryLayout, type CarryStyle } from './types';

export * from './types';

const BY_STYLE: Record<CarryStyle, CarryLayout[]> = { jige: JIGE_LAYOUTS, head: HEAD_LAYOUTS, arms: ARMS_LAYOUTS, cart: CART_LAYOUTS };

/** 레이아웃 (없으면 같은 방식의 석재 레이아웃으로) */
export function carryLayout(style: CarryStyle, res: ResourceId): CarryLayout {
  const list = BY_STYLE[style];
  return list.find((l) => l.resource === res) ?? list.find((l) => l.resource === 'stone') ?? list[0];
}

/** 남자는 지게, 여자는 머리에 인다 — 함지에 못 담는 긴 목재만 안는다 */
export function carryStyleOf(sex: Sex | undefined, res: ResourceId): CarryStyle {
  if (sex !== 'f') return 'jige';
  return res === 'wood' ? 'arms' : 'head';
}

/** 나르는 양 → 싣고 내리는 조각 수 */
export function carryItems(style: CarryStyle, res: ResourceId, amt: number): number {
  return filledCount(carryLayout(style, res), amt);
}
