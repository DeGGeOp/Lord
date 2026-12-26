/**
 * 가구·출생·분가·이주 수치. 간격·기다림은 모두 게임 '날', 나이는 '살' (나이는 한 해 120일에 한 살 — data/population).
 * 출산은 실제보다 잦다: 한 판이 몇 해뿐이라 아이가 느는 것이 보이게.
 */
export const HOUSEHOLD = {
  /** 혼인 나이 (이 나이 이상, 짝이 없는 남녀) */
  marriageAge: 17,
  /** 혼인 짝 찾기를 하는 간격 (날) */
  marriageInterval: 6,
  /** 짝 찾기 한 번에 혼인이 성사될 확률 */
  marriageChance: 0.5,
  /** 출산 확인 간격 (날) — 부부마다 따로 센다 */
  birthInterval: 40,
  /** 출산 확인 한 번에 아이가 생길 확률 (세력 수정자 'birth.chance', 식량·만족도 배율을 거친다) */
  birthChance: 0.5,
  /** 이 나이를 넘은 아내는 아이를 낳지 않는다 */
  maxMotherAge: 42,
  /** 혼인한 부부가 첫 출산 확인까지 기다리는 날수 */
  firstBirthWait: 30,

  /** 분가: 짝 없는 성인 자녀가 이 나이가 되면 빈 집으로 나가 새 가구를 꾸린다 */
  leaveAge: 22,
  /** 분가 확인 간격 (날) */
  moveInterval: 2,

  /** 이주: 만족도가 이 값 이상이고 빈 거주 부지(완공된 집)가 있으면 새 가구가 들어온다 */
  immigrationSatisfaction: 0.5,
  /** 이주 확인 간격 (날) */
  immigrationInterval: 1,
  /** 처음 이주까지 기다리는 날수 (집이 막 완공된 뒤) */
  immigrationWait: 0.25,
  /** 굶주림: 이 날수만큼 못 먹고 지내면 가구가 마을을 떠난다. minLeft가구는 끝까지 남는다 (다시 일어설 수 있게) */
  starve: { days: 10, minLeft: 3 },
  /** 이주 가구가 길에 이어진 부지에만 들어오는가 */
  immigrationNeedsRoad: true,
  /** 마을에 먹을 것이 며칠치 있어야 새 가구가 들어오나 (빈 창고를 보고 이사 오지 않는다) */
  immigrationFoodDays: 6,
  /** 이주 부부 나이 (남, 여) */
  coupleAge: { m: [22, 38] as [number, number], f: [19, 34] as [number, number] },
  /** 이주 가구가 데려오는 아이 수, 나이 */
  kids: [0, 3] as [number, number],
  kidAge: [1, 13] as [number, number],
  /** 성씨 (뽑는 비중이 높은 순으로 여러 번 적어도 된다) */
  surnames: ['김', '김', '김', '이', '이', '박', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '홍', '전'],
  /** 가구 이름 꼴: 성씨 + 이 말 */
  nameSuffix: '씨네',
  /** 백성 이름 (사람 번호로 정해진다 — 저장하지 않음). 조선 후기 서민 이름 느낌 */
  givenNames: {
    m: ['돌쇠', '마당쇠', '개똥', '삼돌', '만석', '덕배', '칠복', '억쇠', '봉구', '천석', '갑돌', '무쇠', '복동', '귀동', '쇠돌', '먹쇠', '판돌', '두꺼비', '바우', '오복'],
    f: ['언년', '간난', '섭섭', '분이', '순덕', '옥분', '말순', '삼월', '끝순', '복순', '점순', '꽃분', '갑순', '이쁜', '막례', '순이', '귀남', '또순', '봉순', '월선'],
  },
};

/** 사람 이름 (성 + 이름) — 정해 둔 이름(given)이 없으면 사람 번호로 정해진다 */
export function personName(id: number, sex: 'm' | 'f' | undefined, surname?: string, given?: string): string {
  const list = HOUSEHOLD.givenNames[sex === 'f' ? 'f' : 'm'];
  const g = given ?? list[Math.abs((id * 2654435761) >>> 0) % list.length];
  return (surname ?? '') + ' ' + g;
}

/**
 * 만족도 0~1. 항목별 배율을 곱한다:
 * - water: 물 (systems/WaterSystem.factor, 수정자 'satisfaction.water')
 * - food: 배고픔 (systems/FoodSystem.factor, 수정자 'satisfaction.food')
 * - variety: 식단 (FoodSystem.variety = FOOD.base + 종류 수 보너스, 수정자 'satisfaction.variety')
 * 항목이 늘면 여기에 더한다.
 */
export const satisfaction = (parts: { water?: number; food?: number; variety?: number } = {}) =>
  Math.max(0, Math.min(1, (parts.water ?? 1) * (parts.food ?? 1) * (parts.variety ?? 1)));
