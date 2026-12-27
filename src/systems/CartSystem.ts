import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { bufferOf, storageOf } from '../data/buildings/types';
import { CART_RULES, vehicle } from '../data/vehicles';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { startAct, stepAct } from './Carry';
import { reachable, stranded, walk } from './Movement';
import { newPerson } from './People';
import { doorPoint, storePoint, type Stockpile } from './Stockpile';

/**
 * 수레 운반: 창고가 가진 탈것(role.vehicles, 지금은 소달구지)이 생산 건물의 임시 저장을 한꺼번에 나른다.
 * 임시 저장이 CART_RULES.minLoadFraction × 수레 용량 이상 쌓인 곳만 간다 (조금씩은 지게 운반 일꾼 몫).
 * 이동은 수레 모드 — 중로 이상에서 빠르고 맨땅은 느리며 소로는 못 탄다.
 * 수레 일꾼 = 소를 모는 사람 한 명 (unit 하나, vehicle 필드).
 */
export class CartSystem implements System {
  readonly name = 'cart';
  enabled = true;

  constructor(private state: GameState, private stock: Stockpile) {}
  /** 수레 짐 배율 (수정자 cart.capacity — main이 잇는다) */
  capMul: () => number = () => 1;

  update(dt: number): void {
    const homes = new Map<number, { b: BuildingState; want: [string, number][] }>();
    for (const b of this.enabled ? this.stock.stores() : []) {
      const role = storageOf(Registry.building(b.defId));
      if (role?.vehicles) homes.set(b.uid, { b, want: Object.entries(role.vehicles) });
    }
    this.sync(homes);
    for (const u of this.state.units) {
      if (u.role !== 'cart') continue;
      const h = homes.get(u.home);
      if (h) this.step(u, h.b, dt);
    }
  }

  private sync(homes: Map<number, { b: BuildingState; want: [string, number][] }>) {
    const st = this.state;
    st.units = st.units.filter((u) => u.role !== 'cart' || homes.has(u.home));
    for (const { b, want } of homes.values()) {
      for (const [vid, n] of want) {
        const mine = st.units.filter((u) => u.role === 'cart' && u.home === b.uid && u.vehicle === vid).length;
        const [x, z] = doorPoint(b, CART_RULES.stopOut);
        for (let i = mine; i < n; i++) {
          st.units.push({ id: st.nextUnitId++, role: 'cart', vehicle: vid, home: b.uid, x: x + i * 2.5, z, state: 'idle', timer: 0, ...newPerson('migrant'), sex: 'm' });
        }
      }
    }
  }

  private step(u: UnitStateData, home: BuildingState, dt: number) {
    const R = this.stock.resv;
    const cap = Math.round(vehicle(u.vehicle!).capacity * this.capMul());
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { u.state = 'toStore'; return; }
        if (this.stock.space(home) < cap * CART_RULES.minLoadFraction) { this.park(u, home, dt, 'storeFull'); return; }
        const pk = this.pick(u, cap, home);
        if (!pk) { this.park(u, home, dt, 'noWork'); return; }
        // 임시 저장 자원과 창고 자리를 함께 예약
        R.take(u, pk.b.uid, pk.res, pk.amt);
        R.put(u, home.uid, pk.res, pk.amt);
        u.state = 'toPickup';
        u.target = pk.b.uid;
        u.dest = home.uid;
        u.waitReason = undefined;
        return;
      }
      case 'toPickup': {
        const src = u.target !== undefined ? this.state.building(u.target) : undefined;
        const buf = src && bufferOf(Registry.building(src.defId), src.variantId);
        const r = R.of(u);
        if (!src || !buf || !r?.take) { R.release(u); u.state = 'idle'; u.target = undefined; return; }
        const [tx, tz] = doorPoint(src, CART_RULES.stopOut);
        if (!walk(u, tx, tz, dt)) { if (stranded(u)) { R.release(u); u.state = 'idle'; u.target = undefined; } return; }
        const amt = this.stock.takeBuffer(src, buf.resource, r.take.amt, u);
        u.target = undefined;
        if (amt < 1e-6) { R.release(u); u.state = 'idle'; return; }
        R.put(u, home.uid, buf.resource, amt);
        u.carry = { res: buf.resource, amt };
        startAct(u, 'load', buf.resource, amt, false, 'cart');
        return;
      }
      case 'load': {
        if (stepAct(u, dt)) u.state = 'toStore';
        return;
      }
      case 'toStore': {
        const [tx, tz] = storePoint(home, u.carry?.res, CART_RULES.stopOut);
        if (!walk(u, tx, tz, dt)) return;
        if (u.carry && this.stock.space(home, u.carry.res, u.id) > 0) { startAct(u, 'unload', u.carry.res, Math.min(u.carry.amt, this.stock.space(home, u.carry.res, u.id)), false, 'cart'); return; }
        u.state = u.carry ? 'wait' : 'idle';
        if (u.carry) u.waitReason = 'storeFull';
        return;
      }
      case 'unload': {
        if (!stepAct(u, dt)) return;
        if (u.carry) {
          u.carry.amt -= this.stock.deposit(home, u.carry.res, u.carry.amt, u);
          if (u.carry.amt <= 1e-6) { u.carry = undefined; u.dest = undefined; }
          else R.put(u, home.uid, u.carry.res, u.carry.amt);
        }
        u.state = u.carry ? 'wait' : 'idle';
        if (u.carry) u.waitReason = 'storeFull';
        return;
      }
      default:
        u.state = 'idle';
    }
  }

  private park(u: UnitStateData, home: BuildingState, dt: number, why: 'noWork' | 'storeFull') {
    u.state = 'wait';
    u.waitReason = why;
    const [x, z] = doorPoint(home, CART_RULES.stopOut);
    walk(u, x, z, dt);
  }

  /** 수레 반 이상 찰 만큼 쌓인 곳 중 가장 많은 곳 (예약 빼고, 이 창고에 자리 있는 자원만) */
  private pick(u: UnitStateData, cap: number, home: BuildingState): { b: BuildingState; res: import('../data/resources').ResourceId; amt: number } | null {
    let best: { b: BuildingState; res: import('../data/resources').ResourceId; amt: number } | null = null, bs = 0;
    for (const b of this.state.buildings) {
      if (b.status !== 'complete') continue;
      const buf = bufferOf(Registry.building(b.defId), b.variantId);
      if (!buf) continue;
      const left = this.stock.bufferAvailable(b, buf.resource);
      const amt = Math.min(left, cap, this.stock.space(home, buf.resource));
      if (left < cap * CART_RULES.minLoadFraction || amt < cap * CART_RULES.minLoadFraction) continue;
      if (!reachable(u, ...doorPoint(b, CART_RULES.stopOut))) continue;
      const score = left - Math.hypot(b.x - u.x, b.z - u.z) * 0.02;
      if (score > bs) { bs = score; best = { b, res: buf.resource, amt }; }
    }
    return best;
  }

}
