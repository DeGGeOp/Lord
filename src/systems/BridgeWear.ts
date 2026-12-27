import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { mulberry32 } from '../core/rng';
import { bridgeDef } from '../data/bridges';
import { BRIDGE_WAR } from '../data/bridgeWar';
import { BRIDGE_WEAR as W } from '../data/bridgeWear';
import { CALENDAR, seasonOf } from '../data/calendar';
import { WATERWAYS } from '../data/waterways';
import type { Waterways } from '../world/Waterways';
import type { BridgeSystem } from './BridgeSystem';

/** 이 다리가 이 큰물(끝나는 날)에 겪을 일: 언제(든 뒤 며칠) · 얼마나 — 시드와 다리와 큰물로 정해져 다시 불러와도 같다 */
export function floodHit(seed: number, id: number, until: number, kind: keyof typeof W.flood): { at: number; loss: number } {
  const F = W.flood[kind], r = mulberry32((seed ^ (id * 7349)) + Math.round(until * 97)), at = W.floodDelay[0] + r() * (W.floodDelay[1] - W.floodDelay[0]);
  return { at, loss: r() < F.chance ? F.loss[0] + r() * (F.loss[1] - F.loss[0]) : 0 };
}

/**
 * 다리의 세월과 철 (data/bridgeWear): 나무 다리가 썩고, 큰물에 다치거나 떠내려가고, 낡으면 저절로 고치게 하고,
 * 섶다리를 걷거나 다시 놓을 때를 알린다. 큰물이 언제인지는 world/Waterways 한 곳에서 정한다.
 */
export class BridgeWear implements System {
  readonly name = 'bridgeWear';
  /** 지난번에 본 때 (날) */
  private last = -1;
  constructor(private state: GameState, private bridges: BridgeSystem, private water: Waterways | null, private bus: EventBus) {}

  /** 불러온 뒤 · 새 세상: 그때부터 다시 잰다 */
  reset() { this.last = -1; }

  update() {
    const t = this.state.time;
    if (this.last < 0 || t < this.last) { this.last = t; return; }
    const days = t - this.last;
    if (days < 0.02) return;
    const day0 = Math.floor(this.last), day = Math.floor(t);
    this.last = t;
    const wet = this.water?.flood ?? 0;
    for (const b of [...this.bridges.list]) {
      if (!this.bridges.done(b)) continue;
      const d = bridgeDef(b.kind);
      if (d.rot && !this.bridges.hurt(b.id, (this.bridges.apply('bridge.decay', d.rot) / CALENDAR.yearDays) * days * (b.temp ? BRIDGE_WAR.temp.rot : 1), 'fall')) continue;
      if (wet && b.flood !== wet) {
        const hit = floodHit(this.state.seed, b.id, wet, d.flood);
        if (t >= this.water!.floodFrom + hit.at) {
          b.flood = wet;
          // 돌은 떠내려가지 않고 무너져 물에 잠긴다 (건져 다시 쓴다)
          if (hit.loss && !this.bridges.hurt(b.id, this.bridges.apply('bridge.flood', hit.loss), d.fire ? 'wash' : 'fall')) continue;
        }
      }
      if (!b.fix && !b.noFix && !b.take && !b.burn && !b.faction && !wet && this.bridges.ratio(b) < W.repair.at) b.fix = true;
    }
    for (let k = day0 + 1; k <= day; k++) this.season(k);
  }

  /** 하루에 한 번: 섶다리 철 알림 */
  private season(day: number) {
    const F = WATERWAYS.flood, d = day % CALENDAR.yearDays, first = F.season * CALENDAR.seasonDays + F.from, L = this.bridges.list.filter((b) => bridgeDef(b.kind).flood === 'wash' && !b.temp && !b.faction);
    if (!L.length || !this.water) return;
    if (d === first - W.warnDays) { const ids = L.filter((b) => this.bridges.open(b)).map((b) => b.id); if (ids.length) this.bus.emit('bridge:season', { what: 'stow', ids }); }
    if (d % CALENDAR.seasonDays === 0 && seasonOf(day) === W.relaySeason) { const ids = L.filter((b) => b.down).map((b) => b.id); if (ids.length) this.bus.emit('bridge:season', { what: 'relay', ids }); }
  }
}
