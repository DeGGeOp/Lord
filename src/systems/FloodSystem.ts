import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { System } from '../core/Game';
import { floodAt, type Waterways } from '../world/Waterways';
import type { Pathfinder } from './Pathfinder';

/** 큰물이 들고 나는 때를 보고 여울을 막고 연다. 날짜와 시드로 정해지므로 저장하지 않는다 */
export class FloodSystem implements System {
  readonly name = 'flood';
  /** 시험: 켜면 날짜와 상관없이 큰물 (null = 날짜대로) */
  force: boolean | null = null;
  constructor(private state: GameState, private bus: EventBus, private water: Waterways, private pf: Pathfinder) {}
  update(): void { this.sync(true); }
  /** 지금 날짜에 맞춘다. tell = 바뀌면 알린다 (불러온 직후에는 알리지 않는다) */
  sync(tell: boolean) {
    const until = this.force === null ? floodAt(this.state.time, this.state.seed) : this.force ? this.state.time + 1 : 0;
    const was = this.water.flood;
    this.water.flood = until;
    if (!!was === !!until) return;
    this.pf.setFlood(!!until);
    if (tell) this.bus.emit('water:flood', { until });
  }
}
