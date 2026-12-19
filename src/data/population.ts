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
  /** 임시 시간 배율: 달력이 붙기 전까지 실제 1초에 지나는 햇수 (1/60 → 1분에 한 살) */
  yearsPerSecond: 1 / 60,
  /** 아이·쉬는 주민이 집 둘레를 돌아다니는 반경 (m) */
  wanderRadius: 9,
  /** 아이 뛰는 속도 (m/s) */
  runSpeed: 3.4,
  /** 성별·나이대별 외형 (data/appearance의 id) */
  looks: {
    adult: { m: 'commoner_m', f: 'commoner_f' },
    child: { m: 'commoner_m_child', f: 'commoner_f_child' },
  },
};
