import type { ResourceId } from './resources';

/**
 * 손 채집: 일자리가 없는 어른이 마을 둘레에서 줍는 것 (삭정이·잔돌·흙·풀·나물).
 * 자재나 먹을 것이 바닥나도 다시 일어설 수 있게 하는 안전망이라, 쌓인 양이 below 아래일 때만 줍는다.
 * 간추린 셈(data/ai/abstract forage)도 같은 양을 쓴다.
 */
export const FORAGE = {
  /** 몇 날마다 모아 넣는가 */
  everyDays: 0.25,
  /** 어른 한 명이 하루에 줍는 양 (모자란 것끼리 나눠 줍는다) */
  perDay: { wood: 1.2, stone: 0.6, clay: 0.6, straw: 0.4 } as Partial<Record<ResourceId, number>>,
  /** 먹을 것: 나물 (마을 식량이 foodDays일치 아래일 때) */
  veg: 0.35,
  foodDays: 3,
  /** 이만큼 있으면 줍지 않는다 — 벌목장·초가집 한 채를 지을 만큼 */
  below: { wood: 24, stone: 14, clay: 12, straw: 20 } as Partial<Record<ResourceId, number>>,
};
