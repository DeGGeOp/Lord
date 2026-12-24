import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import type { EventBus } from '../core/EventBus';
import { COMBAT, hostile } from '../data/combat';
import { DAY } from '../data/daynight';
import type { UnitStateData } from '../entities/Unit';

/**
 * 경보 (data/combat alarm). 적 병사가 우리 마을 건물(다 지은 것) radius 안에 들어오면 울린다 → state.alarm.
 * 울리는 동안: 백성은 일을 놓고(onRaise → main이 노동에서 풀어 줌) 집 / 피신처로 뛰어 들어간다 (VillagerSystem.alarm).
 * 적이 clearSec 동안 안 보이면 풀린다 → 일터로 (노동 배정이 다시 채운다).
 */
export class AlarmSystem implements System {
  readonly name = 'alarm';
  private acc = 0;
  /** 지금 마을 안의 적 병사 수 (HUD) */
  intruders = 0;
  /** 내 세력 */
  mine = 'player';
  onRaise: () => void = () => {};
  onClear: () => void = () => {};

  constructor(private state: GameState, private bus: EventBus) {}

  get on() { return !!this.state.alarm; }

  update(dt: number): void {
    this.acc += dt;
    if (this.acc < COMBAT.alarm.check) return;
    this.acc = 0;
    const A = COMBAT.alarm;
    const blds = this.state.buildings.filter((b) => b.status === 'complete' && !hostile(b.faction, this.mine));
    let n = 0;
    if (blds.length) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const b of blds) { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); z0 = Math.min(z0, b.z); z1 = Math.max(z1, b.z); }
      for (const u of this.state.units) {
        if (!this.foe(u)) continue;
        if (u.x < x0 - A.radius || u.x > x1 + A.radius || u.z < z0 - A.radius || u.z > z1 + A.radius) continue;
        if (blds.some((b) => Math.hypot(b.x - u.x, b.z - u.z) <= A.radius)) n++;
      }
    }
    this.intruders = n;
    const t = this.state.time;
    if (n > 0) {
      if (!this.state.alarm) { this.state.alarm = { since: t, seen: t }; this.bus.emit('alarm:raised', { count: n }); this.onRaise(); }
      else this.state.alarm.seen = t;
    } else if (this.state.alarm && (t - this.state.alarm.seen) * DAY.length >= A.clearSec) {
      this.state.alarm = null;
      this.bus.emit('alarm:cleared', {});
      this.onClear();
    }
  }

  private foe(u: UnitStateData) { return !!u.soldier && !u.fallen && hostile(u.faction, this.mine); }

  /** 개발 도구: 지금 울리기 / 풀기 */
  force(on: boolean) {
    if (on && !this.state.alarm) { this.state.alarm = { since: this.state.time, seen: this.state.time }; this.bus.emit('alarm:raised', { count: 0 }); this.onRaise(); }
    if (!on && this.state.alarm) { this.state.alarm = null; this.bus.emit('alarm:cleared', {}); this.onClear(); }
  }
}
