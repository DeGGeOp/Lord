import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { FOOD, FOOD_KINDS } from '../data/food';
import type { ResourceId } from '../data/resources';
import type { Household } from '../entities/Household';
import type { FactionController } from './FactionController';
import { isChild } from './People';
import type { Stockpile } from './Stockpile';

/**
 * 가구 식사 (data/food FOOD):
 * - FOOD.interval(날)마다 한 끼: 식구 수(어른·아이) × 하루 양 × 끼니 길이 × 수정자 food.need
 * - 창고에 있는 식량 종류에서 골고루 나눠 가져가고, 모자란 종류 몫은 남은 종류로 채운다 (장부: '가구 식사')
 * - 다 못 먹으면 배고픔(h.hunger, 날)이 쌓이고, 다 먹으면 줄어든다 → 만족도 식량 배율
 * - 최근 FOOD.varietyDays 안에 먹은 종류 수(h.ate: 종류 → 마지막으로 먹은 날)가 많을수록 만족도 보너스
 * 새 게임·예전 세이브는 처음 FOOD.graceDays 동안 배고픔 벌칙 없음 (state.foodGrace).
 */
export class FoodSystem implements System {
  readonly name = 'food';
  /** 마지막 끼니 시각 (날) */
  private last = -1;

  constructor(private state: GameState, private stock: Stockpile, private faction: FactionController) {}
  /** 곳간 쌀 절약 배율 (디딜방아 — main: AddonSystem) */
  riceSaving: (h: Household) => number = () => 1;
  /** 식단 더하기 (장독대 — main: AddonSystem) */
  varietyBonus: (h: Household) => number = () => 0;

  /** 가구 하루 먹는 양 */
  needPerDay(h: Household): number {
    let n = 0;
    for (const id of h.members) {
      const u = this.state.units.find((q) => q.id === id);
      if (u) n += isChild(u) ? FOOD.perDay.child : FOOD.perDay.adult;
    }
    return this.faction.apply('food.need', n);
  }

  /** 마을 하루 먹는 양 */
  dailyNeed(): number {
    return this.state.households.reduce((a, h) => a + this.needPerDay(h), 0);
  }

  /** 창고에 있는 식량 (종류별) */
  stored(): Record<string, number> {
    const o: Record<string, number> = {};
    for (const k of FOOD_KINDS) o[k] = this.stock.total(k);
    return o;
  }

  /** 식량 배율 (0~1, 배고픔 — 수정자 satisfaction.food) */
  factor(h: Household): number {
    if (this.state.time < this.state.foodGrace || !this.state.startGiven) return 1;
    const H = FOOD.hunger;
    const k = Math.min(1, (h.hunger ?? 0) / H.days);
    return Math.max(0, Math.min(1, this.faction.apply('satisfaction.food', 1 - (1 - H.floor) * k)));
  }

  /** 최근 먹은 식량 종류 */
  recentKinds(h: Household): ResourceId[] {
    const t = this.state.time;
    return FOOD_KINDS.filter((k) => (h.ate?.[k] ?? -1e9) >= t - FOOD.varietyDays);
  }

  /** 식단 배율: base + 종류 수별 보너스 (수정자 satisfaction.variety) */
  variety(h: Household): number {
    const n = this.recentKinds(h).length;
    const bonus = FOOD.variety[Math.min(n, FOOD.variety.length - 1)] ?? 0;
    return FOOD.base + this.faction.apply('satisfaction.variety', bonus) + this.varietyBonus(h);
  }

  update(_dt: number): void {
    const t = this.state.time;
    if (this.last < 0 || t < this.last) { this.last = t; return; }
    // 끼니가 여러 번 밀렸으면 (빨리 감기) 한 번에 몰아서
    const span = t - this.last;
    if (span < FOOD.interval) return;
    this.last = t;
    const grace = t < this.state.foodGrace || !this.state.startGiven;
    for (const h of this.state.households) {
      const need = this.needPerDay(h) * span;
      if (need <= 0) continue;
      const got = this.eat(h, need);
      const short = need > 0 ? 1 - got / need : 0;
      if (short > 0.01 && !grace) h.hunger = (h.hunger ?? 0) + span * short;
      else if (h.hunger) h.hunger = Math.max(0, h.hunger - span * FOOD.hunger.recover);
      if (h.hunger !== undefined && h.hunger <= 1e-6) h.hunger = undefined;
    }
  }

  /** 골고루 가져가기: 있는 종류에 똑같이 나누고, 모자란 몫은 남은 종류로 다시 나눈다 */
  private eat(h: Household, need: number): number {
    let left = need - this.eatOwn(h, need);
    if (left <= 1e-6) return need;
    // 가구 집(부지 가운데)에서 가까운 창고부터 꺼낸다
    const p = this.state.plots.find((q) => q.id === h.plot);
    const near: [number, number] | undefined = p ? [p.poly.reduce((a, v) => a + v[0], 0) / p.poly.length, p.poly.reduce((a, v) => a + v[1], 0) / p.poly.length] : undefined;
    let kinds = FOOD_KINDS.filter((k) => this.stock.availableTotal(k) > 1e-3);
    for (let round = 0; round < 3 && left > 1e-6 && kinds.length; round++) {
      const share = left / kinds.length;
      const next: ResourceId[] = [];
      for (const k of kinds) {
        const got = this.stock.withdraw(k, share, -1, '가구 식사', near);
        if (got > 1e-6) (h.ate ??= {})[k] = this.state.time;
        left -= got;
        if (got >= share - 1e-6) next.push(k);
      }
      kinds = next;
    }
    return need - left;
  }

  /**
   * 가구 곳간부터 (자작지 쌀·텃밭 채소·닭장 달걀): 있는 종류에 골고루. 곳간 쌀은 디딜방아가 있으면 덜 든다.
   * 먹은 양 (필요량 기준)
   */
  private eatOwn(h: Household, need: number): number {
    const st = h.store;
    if (!st) return 0;
    let left = need;
    let kinds = FOOD_KINDS.filter((k) => (st[k] ?? 0) > 1e-3);
    for (let round = 0; round < 3 && left > 1e-6 && kinds.length; round++) {
      const share = left / kinds.length;
      const next: ResourceId[] = [];
      for (const k of kinds) {
        const mul = k === 'rice' ? Math.max(0.1, this.riceSaving(h)) : 1;
        const have = st[k] ?? 0;
        const use = Math.min(have, share * mul);
        st[k] = have - use;
        const got = use / mul;
        if (got > 1e-6) (h.ate ??= {})[k] = this.state.time;
        left -= got;
        if (got >= share - 1e-6) next.push(k);
      }
      kinds = next;
    }
    return need - left;
  }

  reset() { this.last = -1; }
}
