import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { System } from '../core/Game';
import { floodSpan, type Waterways } from '../world/Waterways';
import type { Pathfinder } from './Pathfinder';

/** 큰물이 들고 나는 때를 보고 여울을 막고 연다. 날짜와 시드로 정해지므로 저장하지 않는다 */
export class FloodSystem implements System {
  readonly name = 'flood';
  /** 시험: 켜면 날짜와 상관없이 큰물 (null = 날짜대로) */
  force: boolean | null = null;
  /** 큰물 날을 정하는 시드 — 팔도가 있으면 팔도의 시드 (지역을 옮겨도, 행군 셈과도 같은 날에 든다) */
  seed: () => number = () => this.state.seed;
  constructor(private state: GameState, private bus: EventBus, private water: Waterways, private pf: Pathfinder) {}
  update(): void { this.sync(true); }
  /** 지금 날짜에 맞춘다. tell = 바뀌면 알린다 (불러온 직후에는 알리지 않는다) */
  sync(tell: boolean) {
    const t = this.state.time, was = this.water.flood;
    // 시험으로 켠 큰물은 켠 때 들어 하루 뒤까지로 친다 (켜 둔 동안 계속)
    const span = this.force === null ? floodSpan(t, this.seed()) : this.force ? [was ? this.water.floodFrom : t, was && was > t ? was : t + 1] as const : null;
    const until = span?.[1] ?? 0;
    this.water.flood = until; this.water.floodFrom = span?.[0] ?? 0;
    if (!!was === !!until) return;
    this.pf.setFlood(!!until);
    if (tell) this.bus.emit('water:flood', { until });
  }
}
