import type { System } from '../core/Game';

/**
 * 건설 개발자 설정: 배속·자재 자동 공급, 담장 공사의 가상 인부 수치.
 * 건물 공사는 이제 실제 일꾼(BuildCrewSystem)이 한다 — 이 값들(speed, autoSupply)을 함께 쓴다.
 * 담장(WallSystem)은 아직 가상 인부(workRate, carryRate)로 짓는다.
 */
export class DebugCrewSystem implements System {
  readonly name = 'debugCrew';
  /** 건설 배속 (1×, 5×, 20×) — 노동량에 곱한다 */
  speed = 1;
  /** 자재 자동 공급 (시험용, 기본 끔. 켜면 일꾼이 현장 앞 길가에서 자재를 받아 오고, 끄면 창고 재고를 지고 온다) */
  autoSupply = false;
  /** (담장) 가상 인부 1명의 초당 노동량 */
  workRate = 1;
  /** (담장) 가상 인부 1명이 초당 나르는 자재량 */
  carryRate = 0.9;

  update(): void {}
}
