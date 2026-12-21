import type { ResourceId } from './resources';

/**
 * 새 게임 시작 조건. 지역(data/regions startBonus)이 자원을 더한다.
 * version은 저장 파일에 적힌다 — 시작 규칙이 바뀌면 올린다 (예전 판은 예전 규칙으로 시작한 그대로 불러온다).
 *
 * 시작 자원 계산 (2026-12-21):
 * - 초가집 1채 = 돌 10 · 나무 19 · 흙 8 · 볏짚 16 / 벌목장 = 돌 5 · 나무 12 · 흙 3 · 볏짚 10
 * - 초가집 2채 + 벌목장 = 돌 25 · 나무 50 · 흙 19 · 볏짚 42 → 볏짚 30으로는 모자라 45로 올림 (남는 3 = 길·수리 여유)
 * - 식량: 어른 10 × 0.6 + 아이 5 × 0.35 = 하루 7.75 (data/food). 쌀 60 + 생선 20 + 고기 20 = 100 → 약 12일.
 *   첫 사냥막·낚시터를 세우고 첫 소출이 날 때까지 넉넉하다.
 */
export const START_CONDITIONS = {
  version: 1,
  /** 시작 가구 수 (가구마다 부부 + 아이 하나) */
  households: 5,
  /** 시작 부부 나이 (남, 여) */
  adultAge: { m: [22, 36] as [number, number], f: [19, 32] as [number, number] },
  /** 아이 나이 — 일하지 않는 나이 (data/population 어른 나이 아래) */
  childAge: [3, 11] as [number, number],
  /** 아이 수 (가구마다) */
  kids: 1,
  /** 임시 거처 (움막) */
  hut: {
    building: 'umak',
    /** 움막살이 만족도 배율 (작은 벌칙) */
    satisfaction: 0.9,
    /**
     * 움막 자리: 관아 앞 소로 기준 [길 따라 (관아 왼쪽 방향 +), 길에서 떨어진 거리 (+ 바깥쪽, − 관아 쪽)] (m).
     * 길 바깥쪽 셋 + 관아 쪽 둘. 자리가 막히면(바위·비탈) 둘레를 돌며 가까운 빈자리를 찾는다.
     */
    slots: [[8, 5.5], [15, 5.5], [22, 5.5], [13, -5.5], [20, -5.5]] as [number, number][],
  },
  /** 관아가 창고 노릇 (창고가 완공되면 더 받지 않고, 있는 자원은 꺼내 쓴다) */
  gwanaStore: {
    type: 'storage' as const, capacity: 320, haulers: 1, haulCarry: 4,
    caps: { wood: 80, stone: 50, clay: 50, straw: 60, tile: 20, rice: 80, fish: 30, meat: 30 } as Partial<Record<ResourceId, number>>,
  },
  /** 시작 자원 (관아 옆 더미) */
  stock: { wood: 60, stone: 30, clay: 40, straw: 45, tile: 10, rice: 60, fish: 20, meat: 20 } as Partial<Record<ResourceId, number>>,
};
