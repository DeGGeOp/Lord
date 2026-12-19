import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { bufferOf } from '../data/buildings/types';
import { CART_RULES, vehicle } from '../data/vehicles';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { startAct, stepAct } from './Carry';
import { walk } from './Movement';
import { newPerson } from './People';
import { doorPoint, type Stockpile } from './Stockpile';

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

  update(dt: number): void {
    const homes = new Map<number, { b: BuildingState; want: [string, number][] }>();
    for (const b of this.enabled ? this.stock.stores() : []) {
      const role = Registry.building(b.defId).role;
      if (role.type === 'storage' && role.vehicles) homes.set(b.uid, { b, want: Object.entries(role.vehicles) });
    }
    this.sync(homes);
    const claimed = new Map<number, number>();
    for (const u of this.state.units) {
      if (u.role === 'cart' && u.state === 'toPickup' && u.target !== undefined) claimed.set(u.target, (claimed.get(u.target) ?? 0) + vehicle(u.vehicle!).capacity);
    }
    for (const u of this.state.units) {
      if (u.role !== 'cart') continue;
      const h = homes.get(u.home);
      if (h) this.step(u, h.b, dt, claimed);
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

  private step(u: UnitStateData, home: BuildingState, dt: number, claimed: Map<number, number>) {
    const cap = vehicle(u.vehicle!).capacity;
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { u.state = 'toStore'; return; }
        if (this.stock.space(home) < cap * CART_RULES.minLoadFraction) { this.park(u, home, dt, 'storeFull'); return; }
        const src = this.pick(u, cap, claimed);
        if (!src) { this.park(u, home, dt, 'noWork'); return; }
        u.state = 'toPickup';
        u.target = src.uid;
        u.waitReason = undefined;
        claimed.set(src.uid, (claimed.get(src.uid) ?? 0) + cap);
        return;
      }
      case 'toPickup': {
        const src = u.target !== undefined ? this.state.building(u.target) : undefined;
        const buf = src && bufferOf(Registry.building(src.defId));
        if (!src || !buf) { u.state = 'idle'; u.target = undefined; return; }
        const [tx, tz] = doorPoint(src, CART_RULES.stopOut);
        if (!walk(u, tx, tz, dt)) return;
        const have = src.buffer?.[buf.resource] ?? 0;
        const amt = Math.min(have, cap, this.stock.space(home));
        u.target = undefined;
        if (amt < 1) { u.state = 'idle'; return; }
        src.buffer = { ...src.buffer, [buf.resource]: have - amt };
        u.carry = { res: buf.resource, amt };
        startAct(u, 'load', buf.resource, amt, false, 'cart');
        return;
      }
      case 'load': {
        if (stepAct(u, dt)) u.state = 'toStore';
        return;
      }
      case 'toStore': {
        const [tx, tz] = doorPoint(home, CART_RULES.stopOut);
        if (!walk(u, tx, tz, dt)) return;
        if (u.carry && this.stock.space(home) > 0) { startAct(u, 'unload', u.carry.res, Math.min(u.carry.amt, this.stock.space(home)), false, 'cart'); return; }
        u.state = u.carry ? 'wait' : 'idle';
        if (u.carry) u.waitReason = 'storeFull';
        return;
      }
      case 'unload': {
        if (!stepAct(u, dt)) return;
        if (u.carry) {
          u.carry.amt -= this.stock.deposit(home, u.carry.res, u.carry.amt);
          if (u.carry.amt <= 1e-6) u.carry = undefined;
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

  /** 수레 반 이상 찰 만큼 쌓인 곳 중 가장 많은 곳 */
  private pick(u: UnitStateData, cap: number, claimed: Map<number, number>): BuildingState | null {
    let best: BuildingState | null = null, bs = 0;
    for (const b of this.state.buildings) {
      if (b.status !== 'complete') continue;
      const buf = bufferOf(Registry.building(b.defId));
      if (!buf) continue;
      const left = (b.buffer?.[buf.resource] ?? 0) - (claimed.get(b.uid) ?? 0);
      if (left < cap * CART_RULES.minLoadFraction) continue;
      const score = left - Math.hypot(b.x - u.x, b.z - u.z) * 0.02;
      if (score > bs) { bs = score; best = b; }
    }
    return best;
  }
}
