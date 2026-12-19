import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { bufferOf } from '../data/buildings/types';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './GatherSystem';
import { doorPoint, type Stockpile } from './Stockpile';
import { newPerson } from './People';
import { startAct, stepAct } from './Carry';

/**
 * 운반: 창고에 딸린 운반 일꾼이 임시 저장 건물(채석장 헛간 등)에서 창고로 나른다.
 * idle → (가장 많이 쌓인 곳, 이미 가는 사람 몫은 뺀다) → toPickup → 싣기 → toStore → 창고에 넣기 → 반복
 * 나를 곳이 없으면 창고 앞에서 대기.
 */
export class HaulSystem implements System {
  readonly name = 'haul';
  /** 끄면 운반 일꾼이 나오지 않는다 (건물 갤러리에서 저장량 슬라이더를 그대로 보이게) */
  enabled = true;

  constructor(private state: GameState, private stock: Stockpile) {}

  update(dt: number): void {
    const homes = new Map<number, { b: BuildingState; n: number; carry: number }>();
    for (const b of this.enabled ? this.stock.stores() : []) {
      const role = Registry.building(b.defId).role;
      if (role.type === 'storage' && role.haulers) homes.set(b.uid, { b, n: role.haulers, carry: role.haulCarry ?? 4 });
    }
    this.sync(homes);

    // 이미 가지러 가는 양 (같은 곳에 몰리지 않게)
    const claimed = new Map<number, number>();
    for (const u of this.state.units) {
      if (u.role === 'haul' && u.state === 'toPickup' && u.target !== undefined) {
        const h = homes.get(u.home);
        claimed.set(u.target, (claimed.get(u.target) ?? 0) + (h?.carry ?? 4));
      }
    }
    for (const u of this.state.units) {
      if (u.role !== 'haul') continue;
      const h = homes.get(u.home);
      if (h) this.step(u, h.b, h.carry, dt, claimed);
    }
  }

  private sync(homes: Map<number, { b: BuildingState; n: number }>) {
    const st = this.state;
    st.units = st.units.filter((u) => u.role !== 'haul' || homes.has(u.home));
    for (const { b, n } of homes.values()) {
      const mine = st.units.filter((u) => u.role === 'haul' && u.home === b.uid).length;
      const [x, z] = doorPoint(b);
      for (let i = mine; i < n; i++) st.units.push({ id: st.nextUnitId++, role: 'haul', home: b.uid, x: x + i * 0.7, z, state: 'idle', timer: 0, ...newPerson('migrant') });
    }
  }

  private step(u: UnitStateData, home: BuildingState, carry: number, dt: number, claimed: Map<number, number>) {
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { u.state = 'toStore'; return; }
        if (this.stock.space(home) <= 0) { this.idleAt(u, home, dt, 'storeFull'); return; }
        const src = this.pickSource(u, claimed);
        if (!src) { this.idleAt(u, home, dt, 'noWork'); return; }
        u.state = 'toPickup';
        u.target = src.uid;
        u.waitReason = undefined;
        claimed.set(src.uid, (claimed.get(src.uid) ?? 0) + carry);
        return;
      }
      case 'toPickup': {
        const src = u.target !== undefined ? this.state.building(u.target) : undefined;
        const buf = src && bufferOf(Registry.building(src.defId));
        if (!src || !buf) { u.state = 'idle'; u.target = undefined; return; }
        const [tx, tz] = doorPoint(src, 2.3);
        if (!walk(u, tx + ((u.id % 3) - 1) * 0.5, tz, dt)) return;
        const have = src.buffer?.[buf.resource] ?? 0;
        const amt = Math.min(have, carry, this.stock.space(home));
        u.target = undefined;
        if (amt <= 0) { u.state = 'idle'; return; }
        src.buffer = { ...src.buffer, [buf.resource]: have - amt };
        u.carry = { res: buf.resource, amt };
        startAct(u, 'load', buf.resource, amt);
        return;
      }
      case 'load': {
        if (stepAct(u, dt)) u.state = 'toStore';
        return;
      }
      case 'toStore': {
        const [tx, tz] = doorPoint(home);
        if (!walk(u, tx, tz, dt)) return;
        if (u.carry && this.stock.space(home) > 0) { startAct(u, 'unload', u.carry.res, Math.min(u.carry.amt, this.stock.space(home))); return; }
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

  private idleAt(u: UnitStateData, home: BuildingState, dt: number, why: 'noWork' | 'storeFull') {
    u.state = 'wait';
    u.waitReason = why;
    const [x, z] = doorPoint(home);
    walk(u, x + ((u.id % 3) - 1) * 0.8, z + 0.5, dt);
  }

  /** 남은 양(이미 가는 사람 몫 제외)이 가장 많은 임시 저장 건물 */
  private pickSource(u: UnitStateData, claimed: Map<number, number>): BuildingState | null {
    let best: BuildingState | null = null, bs = 0;
    for (const b of this.state.buildings) {
      if (b.status !== 'complete') continue;
      const buf = bufferOf(Registry.building(b.defId));
      if (!buf) continue;
      const left = (b.buffer?.[buf.resource] ?? 0) - (claimed.get(b.uid) ?? 0);
      if (left < 1) continue;
      // 많이 쌓인 곳 우선, 비슷하면 가까운 곳
      const score = left - Math.hypot(b.x - u.x, b.z - u.z) * 0.02;
      if (score > bs) { bs = score; best = b; }
    }
    return best;
  }
}
