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
};
