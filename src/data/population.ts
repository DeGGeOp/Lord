import { CAMPAIGN } from './campaign';

/** 주민 나이·성별 설정 (인구 시스템은 4단계 — 지금은 일꾼·아이 생성과 성장에만 쓴다) */
export const POPULATION = {
  /** 이 나이가 되면 어린이 → 성인 외형 (남자는 댕기머리 → 상투) */
  adultAge: 15,
  /** 남자 비율 */
  maleRatio: 0.5,
  /** 이주해 오는 사람 나이 범위 (일꾼) */
  migrantAge: [16, 48] as [number, number],
  /** 갓 태어난 아이 나이 */
  newbornAge: 0,
  /** 집이 처음 생길 때 함께 사는 아이 나이 범위 */
  childAge: [3, 12] as [number, number],
  /** 완공된 초가집 한 채의 아이 수 범위 (임시: 인구 시스템 전) */
  childrenPerHouse: [0, 2] as [number, number],
  /** 하루에 먹는 나이 (년): 달력 한 해(120일)에 한 살. 나이만 이 값을 따르고, 혼인·출산·이주는 data/households의 날수를 따른다 */
  yearsPerDay: 1 / CAMPAIGN.year,
  /** 늙어 죽음: from살부터 해마다 perYear 확률, 한 살 더할 때마다 grow씩 는다 (하루마다 나눠 본다) */
  oldAge: { from: 60, perYear: 0.05, grow: 0.02 },
  /** 아이·쉬는 주민이 집 둘레를 돌아다니는 반경 (m) */
  wanderRadius: 9,
  /** 아이 뛰는 속도 (m/s) */
  runSpeed: 3.4,
  /**
   * 일 없는 성인의 기본 행동 (systems/VillagerSystem) — 아이는 집 근처를 뛰어다닌다 (wanderRadius)
   * loiter 집 부지 안·집 앞 서성이기 / sit 자기 집 마루에 걸터앉기 / stroll 이웃 부지 근처를 천천히 걷기
   */
  idle: {
    weights: { loiter: 5, sit: 2, stroll: 1 },
    /** 서성이는 반경 (집 앞 기준, m)과 멈춰 서 있는 시간 */
    loiterRadius: 4.5,
    loiterPause: [3, 8] as [number, number],
    /** 걸터앉아 있는 시간 */
    sitTime: [10, 25] as [number, number],
    /** 걸터앉을 수 있는 마루 높이 범위 (땅 기준, m) — 너무 낮거나 높으면 서성인다 */
    seatRange: [0.3, 0.95] as [number, number],
    /** 이웃을 찾는 반경과 이웃 집 앞에서 머무는 반경, 걷는 속도 배율 */
    strollRadius: 30,
    strollNear: 3,
    strollSpeed: 0.7,
  },
  /** 성별·나이대별 외형 (data/appearance의 id) */
  looks: {
    adult: { m: 'commoner_m', f: 'commoner_f' },
    child: { m: 'commoner_m_child', f: 'commoner_f_child' },
  },
};
