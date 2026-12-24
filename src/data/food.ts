import { RESOURCES, type ResourceId } from './resources';

/**
 * 식량 (식량 연결 단계). 쌀·생선·고기 = 식량 (data/resources의 category 'food').
 * 가구는 FOOD.interval(날)마다 한 끼씩 창고에서 식량을 가져간다 — 있는 종류에서 골고루 나눠 가져가고,
 * 한 가지가 모자라면 다른 것으로 채운다. 길을 걸어 나르지는 않는다 (장부에서 '가구 식사'로 빠진다).
 * 수정자: food.need(먹는 양 배율), satisfaction.food(배고픔 배율), satisfaction.variety(식단 보너스 배율).
 */
export const FOOD = {
  /** 하루에 먹는 양 (어른 · 아이) */
  perDay: { adult: 0.6, child: 0.35 },
  /** 한 끼 간격 (날) */
  interval: 0.25,
  /** 배고픔: 못 먹은 날이 이만큼 쌓이면 만족도가 floor까지 떨어진다 · 먹으면 이 배속으로 회복 */
  hunger: { days: 3, floor: 0.55, recover: 2 },
  /** 새 게임·예전 세이브: 처음 이 날 동안은 배고픔 벌칙 없음 */
  graceDays: 2,
  /** 식단: 최근 이 날 안에 먹은 식량 종류 수 → 만족도 (기본 base + 종류 수별 보너스) */
  varietyDays: 3,
  base: 0.85,
  variety: [0, 0, 0.08, 0.15, 0.2, 0.24] as readonly number[],
};

/** 식량인 자원 (HUD 식량 합계·가구 식사) */
export const FOOD_KINDS: readonly ResourceId[] = RESOURCES.filter((r) => r.category === 'food').map((r) => r.id);
