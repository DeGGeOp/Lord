import type { System } from '../core/Game';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { BuildingState } from '../entities/Building';
import { Registry } from '../core/Registry';
import { ADVICE, type AdviceDef } from '../data/advice';
import { CAMPAIGN } from '../data/campaign';
import { FOOD_KINDS } from '../data/food';
import { RESOURCES, type ResourceId } from '../data/resources';
import type { FoodSystem } from './FoodSystem';
import type { LaborSystem } from './Labor';
import type { Stockpile } from './Stockpile';

/** 막힘 살피기: 조건이 맞으면 'advice' 이벤트를 낸다. 게임 상태는 바꾸지 않는다 (알림만) */
export class AdviceSystem implements System {
  readonly name = 'advice';
  private next = 0;
  private start = -1;
  private told = new Map<string, number>();
  season: () => number = () => 0;

  constructor(private state: GameState, private bus: EventBus, private stock: Stockpile, private food: FoodSystem, private labor: LaborSystem) {}

  /** 며칠치 먹을 것 (창고 + 가구 곳간) */
  foodDays(): number {
    let n = Object.values(this.food.stored()).reduce((a, v) => a + v, 0);
    for (const h of this.state.households) if (h.store) for (const k of FOOD_KINDS) n += h.store[k] ?? 0;
    return n / Math.max(0.1, this.food.dailyNeed());
  }

  private lacks(res: ResourceId, maker: string) {
    return this.stock.total(res) < ADVICE.low && !this.state.buildings.some((b) => b.defId === maker && !b.faction);
  }

  /** 지금 단계를 할 수 있는 사람이 마을에 하나도 없는 공사 */
  private nobodyFor(b: BuildingState): boolean {
    const kind = this.labor.stageKind(b);
    return !!kind && !this.state.units.some((u) => u.household != null && !this.labor.reserved(u) && this.labor.can(u, kind));
  }

  /** 맞으면 글에 넣을 값(없으면 빈 글자), 아니면 null */
  private readonly rules: Record<string, () => string | null> = {
    food: () => { const d = this.foodDays(); return d < ADVICE.foodDays ? d.toFixed(0) : null; },
    winter: () => {
      if (this.season() !== CAMPAIGN.winterSeason - 1 || this.state.time % CAMPAIGN.season < ADVICE.winter.from) return null;
      const d = this.foodDays(); return d < ADVICE.winter.days ? d.toFixed(0) : null;
    },
    men: () => (this.state.buildings.some((b) => b.status !== 'complete' && !b.faction && this.nobodyFor(b)) ? '' : null),
    wood: () => (this.lacks('wood', 'lumber_camp') ? '' : null),
    stone: () => (this.lacks('stone', 'quarry') ? '' : null),
    clay: () => (this.lacks('clay', 'clay_pit') ? '' : null),
    full: () => {
      for (const b of this.state.buildings) {
        const role = Registry.building(b.defId).role;
        if (b.faction || b.status !== 'complete' || role.type !== 'gather') continue;
        const res = role.output as ResourceId;
        if ((b.buffer?.[res] ?? 0) >= 1 && !this.stock.anySpace(res)) return RESOURCES.find((r) => r.id === res)?.name ?? '';
      }
      return null;
    },
  };

  /** 지금 맞는 조언 모두 (시험·도움말) */
  list(): { def: AdviceDef; n: string }[] {
    const out: { def: AdviceDef; n: string }[] = [];
    for (const def of ADVICE.list) { const n = this.rules[def.id]?.(); if (n != null) out.push({ def, n }); }
    return out;
  }

  update(): void {
    const t = this.state.time;
    if (this.start < 0 || t < this.start) { this.start = t; this.told.clear(); this.next = 0; }
    if (t < this.next || t - this.start < ADVICE.quiet || !this.state.households.length) return;
    this.next = t + ADVICE.every;
    // 한 번에 하나 (목록 앞쪽이 급하다)
    for (const { def, n } of this.list()) {
      if (t - (this.told.get(def.id) ?? -1e9) < ADVICE.again) continue;
      this.told.set(def.id, t);
      this.bus.emit('advice', { id: def.id, title: def.title.replace('{n}', n), text: def.text.replace('{n}', n), urgent: !!def.urgent });
      return;
    }
  }
  reset() { this.start = -1; this.told.clear(); this.next = 0; }
}
