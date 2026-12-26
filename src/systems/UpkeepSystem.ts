import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { CLAY } from '../data/clayPit';
import { FORAGE } from '../data/forage';
import type { ResourceId } from '../data/resources';
import type { UnitStateData } from '../entities/Unit';
import type { FactionController } from './FactionController';
import { isChild } from './People';
import type { Stockpile } from './Stockpile';

/** 마을 살림 가운데 걷는 사람 없이 셈만 하는 것: 손 채집(data/forage) · 기와 굽기(data/clayPit kiln) */
export class UpkeepSystem implements System {
  readonly name = 'upkeep';
  /** 마지막으로 본 때 (저장하지 않는다 — 간격은 게임 시간의 칸으로 센다) */
  private last = -1;
  /** 마을이 하루 먹는 양 (main: FoodSystem.dailyNeed) */
  dailyNeed: () => number = () => 0;
  /** 마을 식량 합계 (main) */
  food: () => number = () => 0;

  constructor(private state: GameState, private stock: Stockpile, private faction: FactionController) {}

  update(): void {
    const t = this.state.time, was = this.last;
    this.last = t;
    if (was < 0 || t < was) return;
    const steps = (every: number) => Math.min(8, Math.floor(t / every) - Math.floor(was / every));
    const f = steps(FORAGE.everyDays), k = steps(CLAY.kiln.everyDays);
    if (f > 0) this.forage(f * FORAGE.everyDays);
    for (let i = 0; i < k; i++) this.kiln();
  }

  /** 일자리가 없는 어른 */
  private idle(u: UnitStateData) {
    // 자재가 없어 멈춘 공사장 일꾼도 기다리는 동안 줍는다
    const waits = u.role === 'build' && !u.carry && this.state.building(u.home)?.status === 'stalled';
    return (u.role === 'villager' || waits) && u.household != null && !isChild(u) && !u.unitType && !u.fallen && u.wounded == null && u.duty == null && u.office == null && u.ownFarm == null;
  }

  private forage(days: number) {
    if (!this.stock.stores().length) return;
    const hands = this.state.units.reduce((n, u) => n + (this.idle(u) ? 1 : 0), 0);
    if (!hands) return;
    const want = (Object.keys(FORAGE.perDay) as ResourceId[]).filter((r) => this.stock.total(r) < (FORAGE.below[r] ?? 0));
    for (const r of want) this.put(r, (hands / want.length) * 2 * (FORAGE.perDay[r] ?? 0) * days);
    if (this.food() < this.dailyNeed() * FORAGE.foodDays) this.put('veg', hands * FORAGE.veg * days);
  }

  private put(res: ResourceId, amt: number) {
    const v = this.faction.apply('yield.forage', amt), hall = this.state.buildings.find((b) => b.defId === 'gwana' && !b.faction);
    const s = this.stock.nearestSpace(hall?.x ?? 0, hall?.z ?? 0, res);
    if (!s) return;
    const got = this.stock.deposit(s, res, v);
    if (got > 0) this.stock.ledger.produce(res, got, s.uid, '손 채집');
  }

  /** 가마 한 번: 일꾼이 있는 흙채취장마다 */
  private kiln() {
    const K = CLAY.kiln, S = this.stock;
    for (const b of this.state.buildings) {
      if (b.defId !== 'clay_pit' || b.status !== 'complete' || b.faction || !this.state.units.some((u) => u.home === b.uid && u.role === 'gather')) continue;
      if (S.total('tile') >= K.keep || S.availableTotal('clay') < K.clay + K.spare.clay || S.availableTotal('wood') < K.wood + K.spare.wood) return;
      const to = S.nearestSpace(b.x, b.z, 'tile');
      if (!to) return;
      const near: [number, number] = [b.x, b.z];
      S.withdraw('clay', K.clay, b.uid, '기와 굽기', near);
      S.withdraw('wood', K.wood, b.uid, '기와 굽기', near);
      const got = S.deposit(to, 'tile', this.faction.apply('yield.tile', K.tile));
      if (got > 0) S.ledger.produce('tile', got, b.uid, '기와 굽기');
    }
  }
}
