/** 경제 설정값 */
export const ECONOMY = {
  /** 건설 현장이 채석장 같은 임시 저장 건물에서 자재를 바로 가져갈 수 있는가 (false면 창고에서만) */
  allowDirectPickup: false,
  /** 일꾼 걷는 속도 (m/s) */
  walkSpeed: 2.4,
  /** 자원 노드 크기가 작아지는 단계 수 (다 캐면 사라짐) */
  nodeShrinkSteps: 4,
  /**
   * 싣고 내리기 시간 (초, 게임 시간 → 배속을 올리면 함께 빨라진다).
   * 싣기: 지게 받치기(set) → 하나씩 올리기(perItem × 개수) → 묶기(tie, 지게만) → 지기(lift)
   * 내리기: 내려 받치기(set) → 위에서부터 하나씩 내리기 → 빈 지게 지기(lift)
   */
  carryAnim: { set: 0.6, perItem: 0.4, tie: 0.6, lift: 0.7 },

  /**
   * 시작 자원: 처음 완공된 창고에 한 번 넣어 준다 (흙채취장·벌목장·채석장을 자동 공급 없이도 지을 수 있게).
   * 볏짚·기와는 아직 만드는 곳이 없어(경제 단계) 시작 자원으로만 얻는다.
   */
  startStock: { wood: 40, stone: 30, clay: 16, straw: 30, tile: 24, rice: 40 } as Partial<Record<import('./resources').ResourceId, number>>,

  /**
   * 운반 우선순위 (창고 운반 일꾼): 일 종류마다 기본 점수 — 높은 것부터.
   * construction = 건설 현장에 자재 나르기, input = 생산 건물 투입 (아직 생산 건물 없음), buffer = 생산 건물 임시 저장소를 창고로 비우기
   */
  // tidy: 맞지 않는 창고(관아 임시 보관·예전 창고의 식량)에 남은 자원을 맞는 창고로 옮기기 — 낮음
  haulPriority: { construction: 300, input: 200, buffer: 100, tidy: 20 },
  /** 건물 패널 우선순위 (높음/보통/낮음) → 점수에 더함 */
  priorityBonus: { high: 150, normal: 0, low: -150 },
  /** 거리 1m당 깎는 점수 */
  haulDistCost: 0.6,
  /** 운반 일꾼이 건설 현장으로 나르는 한 짐 (창고 → 현장) */
  siteCarry: 4,

  /** 자원 장부: 매 틱 총량 검사 (디버그 모드에서만), 이보다 크게 어긋나면 콘솔 경고 */
  ledgerTolerance: 0.05,
  /** HUD 하루 증감을 재는 구간 (날) */
  ledgerWindow: 1,
};
