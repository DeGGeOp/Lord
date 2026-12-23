import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { System } from '../core/Game';
import type { SquadState } from '../entities/Squad';
import type { FactionController } from './FactionController';

/**
 * 전투 자리 (군사 1단계 — 아직 비어 있다). 계획: docs/COMBAT_PLAN.md
 * - 부대(state.squads) 단위로 교전을 찾고, 사람 단위로 피해·사기를 계산한다
 * - 능력치는 data/units + 수정자 unit.<능력치> · unit.<병종>.<능력치> (MilitarySystem.stat)
 * - 결과는 EventBus combat:* 로만 알린다 (그림·소리·패널은 그것을 듣는다)
 * 지금은 함수 자리만 두고 아무것도 하지 않는다 — 포졸은 훈련·대열·이동까지만.
 */
export class CombatSystem implements System {
  readonly name = 'combat';
  /** 전투 판정을 켤지 (2단계에서 켠다) */
  enabled = false;

  constructor(private state: GameState, readonly bus: EventBus, readonly faction: FactionController) {}

  update(_dt: number): void {
    if (!this.enabled) return;
    for (const a of this.state.squads) {
      const b = this.findEnemy(a);
      if (b) this.engage(a, b);
    }
  }

  /** 닿는 거리 안의 적 부대 (2단계: 세력 구분 · 시야) */
  findEnemy(_s: SquadState): SquadState | null { return null; }
  /** 두 부대가 맞붙음 → combat:started (2단계: 앞줄끼리 짝짓기) */
  engage(_a: SquadState, _b: SquadState): void {}
  /** 한 사람이 한 번 찌름: 공격 − 방어 → 체력 (2단계) */
  strike(_attacker: number, _target: number): number { return 0; }
  /** 사기: 피해·옆 부대 패주·지휘관 → combat:morale, 0이면 combat:routed (2단계) */
  morale(_s: SquadState, _delta: number): void {}
  /** 교전 끝 → combat:ended (2단계) */
  end(_a: SquadState, _b: SquadState): void {}
}
