import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import type { ResourceId } from '../data/resources';
import type { ConstructionSystem } from './ConstructionSystem';
import type { Stockpile } from './Stockpile';

/**
 * 2단계 임시 시스템: 가상 인부.
 * 실제 일꾼(3단계)이 붙기 전까지, 건설 현장마다 자재를 조금씩 반입하고 노동을 투입한다.
 * 노동은 ConstructionSystem 규칙을 그대로 따르므로 자재가 없으면 멈춘다.
 */
export class DebugCrewSystem implements System {
  readonly name = 'debugCrew';
  /** 건설 배속 (1×, 5×, 20×) */
  speed = 1;
  /** 자재 자동 공급 (끄면 창고 재고에서 꺼내 쓴다 — 임시 저장 건물은 ECONOMY.allowDirectPickup일 때만) */
  autoSupply = true;
  /** 인부 1명의 초당 노동량 */
  workRate = 1;
  /** 인부 1명이 초당 나르는 자재량 */
  carryRate = 0.9;

  constructor(private state: GameState, private construction: ConstructionSystem, private stock: Stockpile) {}

  update(dt: number): void {
    for (const b of this.state.buildings) {
      if (b.status === 'complete' || b.crew <= 0) continue;
      const k = dt * this.speed;
      const missing = this.construction.missing(b);
      let budget = b.crew * this.carryRate * k;
      for (const res of Object.keys(missing) as ResourceId[]) {
        if (budget <= 0) break;
        const want = Math.min(budget, missing[res]!);
        const got = this.autoSupply ? want : this.stock.withdraw(res, want);
        budget -= this.construction.deliver(b, res, got);
      }
      this.construction.applyWork(b, b.crew * this.workRate * k, dt);
    }
  }
}
