import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { bufferOf, storageOf } from '../data/buildings/types';
import { ECONOMY } from '../data/economy';
import type { ResourceId } from '../data/resources';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './GatherSystem';
import { reachable, stranded } from './Movement';
import { doorPoint, storePoint, type Stockpile } from './Stockpile';
import { startAct, stepAct } from './Carry';
import type { ConstructionSystem } from './ConstructionSystem';

/** 운반 일 하나 (점수가 높은 것부터) */
interface HaulTask { kind: 'construction' | 'buffer' | 'tidy'; from: BuildingState; to: BuildingState; res: ResourceId; amt: number; score: number }

/**
 * 운반: 창고에 딸린 운반 일꾼(role 'haul', home = 창고).
 * 할 일을 모두 모아 점수가 가장 높은 것을 한다 (data/economy haulPriority + 건물 우선순위 높음/보통/낮음 − 거리).
 *  - construction: 자재가 모자란 건설 현장으로 창고 자재를 나른다 (창고 → 현장 자재 더미)
 *  - input: 생산 건물 투입 (생산 건물이 생기면 — 지금은 없음)
 *  - buffer: 생산 건물 임시 저장소를 창고로 비운다 (임시 저장 → 이 창고, 창고 자원별 상한까지)
 *  - tidy: 받지 않는 분류를 들고 있는 창고(식량 창고가 생긴 뒤의 관아 식량, 예전 세이브 자재 창고의 식량)에서 이 창고로 (낮음)
 * 일을 고르면 출발지 자원과 도착지 자리를 예약한다(Stockpile.resv). 내리면 풀린다.
 */
export class HaulSystem implements System {
  readonly name = 'haul';
  /** 끄면 운반 일꾼이 나오지 않는다 (건물 갤러리에서 저장량 슬라이더를 그대로 보이게) */
  enabled = true;
  /** 건설 현장 자재 내려놓는 자리 (main이 BuildCrewSystem으로 잇는다) */
  sitePoint: (b: BuildingState) => [number, number] = (b) => doorPoint(b, 2.5);
  /** 현장에 자재 넣기 (main이 BuildCrewSystem.deliverSite로 잇는다) */
  deliverSite: (b: BuildingState, res: ResourceId, amt: number) => number = () => 0;
  /** 자동 공급 중이면 현장 운반은 하지 않는다 */
  autoSupply: () => boolean = () => false;

  constructor(private state: GameState, private stock: Stockpile, private construction: ConstructionSystem) {}

  update(dt: number): void {
    const homes = new Map<number, { b: BuildingState; carry: number }>();
    for (const b of this.enabled ? this.stock.stores() : []) {
      const role = storageOf(Registry.building(b.defId));
      if (role?.haulers) homes.set(b.uid, { b, carry: role.haulCarry ?? 4 });
    }
    this.stock.resv.prune(this.state.units);
    this.returnSurplus();
    for (const u of this.state.units) {
      if (u.role !== 'haul') continue;
      const h = homes.get(u.home);
      if (h) this.step(u, h.b, h.carry, dt);
    }
  }

  /** 완공된 현장에 남은 자재는 가장 가까운 창고로 돌려보낸다 (자리 없으면 기다림) */
  private returnSurplus() {
    for (const b of this.state.buildings) {
      if (b.status !== 'complete' || !b.surplus) continue;
      for (const [res, v] of Object.entries(b.surplus) as [ResourceId, number][]) {
        if (!(v > 1e-9)) continue;
        const s = this.stock.nearestSpace(b.x, b.z, res);
        if (!s) continue;
        b.surplus[res] = v - this.stock.deposit(s, res, v);
      }
      if (Object.values(b.surplus).every((v) => !(v! > 1e-9))) b.surplus = undefined;
    }
  }

  private prio(b: BuildingState) { return ECONOMY.priorityBonus[b.priority ?? 'normal']; }

  /** 이 사람이 할 수 있는 운반 일 중 가장 점수가 높은 것 */
  private pickTask(u: UnitStateData, home: BuildingState, carry: number): HaulTask | null {
    const P = ECONOMY.haulPriority, D = ECONOMY.haulDistCost;
    let best: HaulTask | null = null;
    const consider = (t: HaulTask) => { if ((!best || t.score > best.score) && reachable(u, ...doorPoint(t.from, 2.3)) && reachable(u, ...doorPoint(t.to, 2.3))) best = t; };
    // 1) 건설 현장
    if (!this.autoSupply()) {
      for (const b of this.state.buildings) {
        if (b.status === 'complete' && !b.repair) continue;
        const miss = this.construction.missing(b);
        for (const [res, m] of Object.entries(miss) as [ResourceId, number][]) {
          const left = m - this.stock.resv.incoming(b.uid, res) - (b.surplus?.[res] ?? 0);
          if (left < 0.5) continue;
          const src = this.stock.nearestWith(b.x, b.z, res);
          if (!src) continue;
          const amt = Math.min(left, carry, ECONOMY.siteCarry, this.stock.available(src, res));
          if (amt < 0.5) continue;
          const dist = Math.hypot(u.x - src.x, u.z - src.z) + Math.hypot(src.x - b.x, src.z - b.z);
          consider({ kind: 'construction', from: src, to: b, res, amt, score: P.construction + this.prio(b) + amt - dist * D });
        }
      }
    }
    // 3) 임시 저장 비우기 → 이 창고
    for (const b of this.state.buildings) {
      if (b.status !== 'complete') continue;
      const buf = bufferOf(Registry.building(b.defId), b.variantId);
      if (!buf) continue;
      const left = this.stock.bufferAvailable(b, buf.resource);
      if (left < 1) continue;
      const amt = Math.min(left, carry, this.stock.space(home, buf.resource));
      if (amt < 1) continue;
      const dist = Math.hypot(u.x - b.x, u.z - b.z) + Math.hypot(b.x - home.x, b.z - home.z);
      // 많이 쌓인 곳 우선 (가득 찬 곳은 일꾼이 멈춰 있다)
      consider({ kind: 'buffer', from: b, to: home, res: buf.resource, amt, score: P.buffer + this.prio(b) + (left / buf.capacity) * 40 - dist * D });
    }
    // 4) 정리: 다른 창고에 남은, 그 창고가 받지 않는 자원 → 이 창고 (이 창고가 받는 것만)
    for (const s of this.stock.stores()) {
      if (s.uid === home.uid) continue;
      for (const [res, v] of Object.entries(s.store ?? {}) as [ResourceId, number][]) {
        if (!(v >= 1) || this.stock.takes(s, res)) continue;
        const left = this.stock.available(s, res);
        if (left < 1) continue;
        const amt = Math.min(left, carry, this.stock.space(home, res));
        if (amt < 1) continue;
        const dist = Math.hypot(u.x - s.x, u.z - s.z) + Math.hypot(s.x - home.x, s.z - home.z);
        consider({ kind: 'tidy', from: s, to: home, res, amt, score: P.tidy + amt - dist * D * 0.2 });
      }
    }
    return best;
  }

  private step(u: UnitStateData, home: BuildingState, carry: number, dt: number) {
    const R = this.stock.resv;
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { u.state = 'toStore'; return; }
        const t = this.pickTask(u, home, carry);
        if (!t) {
          const full = this.state.buildings.some((b) => b.status === 'complete' && (b.buffer && Object.values(b.buffer).some((v) => (v ?? 0) >= 1))) && this.stock.space(home) < 1;
          this.idleAt(u, home, dt, full ? 'storeFull' : 'noWork');
          return;
        }
        R.take(u, t.from.uid, t.res, t.amt);
        R.put(u, t.to.uid, t.res, t.amt);
        u.state = 'toPickup';
        u.target = t.from.uid;
        u.dest = t.to.uid;
        u.haulKind = t.kind;
        u.waitReason = undefined;
        return;
      }
      case 'toPickup': {
        const src = u.target !== undefined ? this.state.building(u.target) : undefined;
        const r = R.of(u);
        if (!src || !r?.take) { this.drop(u); return; }
        const { res, amt } = r.take;
        const [tx, tz] = u.haulKind === 'buffer' ? doorPoint(src, 2.3) : storePoint(src, res, 2.3);
        if (!walk(u, tx + ((u.id % 3) - 1) * 0.5, tz, dt)) { if (stranded(u)) this.drop(u); return; }
        const got = u.haulKind === 'buffer' ? this.stock.takeBuffer(src, res, amt, u) : this.stock.takeFrom(src, res, amt, u);
        u.target = undefined;
        if (got <= 1e-6) { this.drop(u); return; }
        R.put(u, u.dest!, res, got);
        u.carry = { res, amt: got };
        startAct(u, 'load', res, got);
        return;
      }
      case 'load': {
        if (stepAct(u, dt)) u.state = 'toStore';
        return;
      }
      case 'toStore': {
        // 짐을 내릴 곳: 예약한 도착지 (현장이면 자재 더미, 창고면 그 자원 칸 앞 / 문 앞)
        let dst = u.dest !== undefined ? this.state.building(u.dest) : undefined;
        if (!dst || (u.haulKind === 'construction' && dst.status === 'complete' && !dst.repair)) { u.dest = home.uid; u.haulKind = 'buffer'; dst = home; if (u.carry) R.put(u, home.uid, u.carry.res, u.carry.amt); }
        const site = u.haulKind === 'construction';
        const [tx, tz] = site ? this.sitePoint(dst) : storePoint(dst, u.carry?.res);
        if (!walk(u, tx, tz, dt)) return;
        if (!u.carry) { this.drop(u); return; }
        if (site) { startAct(u, 'unload', u.carry.res, u.carry.amt); return; }
        const sp = this.stock.space(dst, u.carry.res, u.id);
        if (sp > 0) { startAct(u, 'unload', u.carry.res, Math.min(u.carry.amt, sp)); return; }
        u.state = 'wait';
        u.waitReason = 'storeFull';
        return;
      }
      case 'unload': {
        if (!stepAct(u, dt)) return;
        const dst = u.dest !== undefined ? this.state.building(u.dest) : undefined;
        if (u.carry && dst) {
          if (u.haulKind === 'construction') { this.deliverSite(dst, u.carry.res, u.carry.amt); u.carry.amt = 0; R.donePut(u); }
          else u.carry.amt -= this.stock.deposit(dst, u.carry.res, u.carry.amt, u);
          if (u.carry.amt <= 1e-6) u.carry = undefined;
        }
        if (!u.carry) { u.dest = undefined; u.haulKind = undefined; u.state = 'idle'; return; }
        // 다 못 넣었으면 이 창고(또는 다른 창고)에 자리가 날 때까지
        u.dest = home.uid; u.haulKind = 'buffer';
        R.put(u, home.uid, u.carry.res, u.carry.amt);
        u.state = 'wait';
        u.waitReason = 'storeFull';
        return;
      }
      default:
        u.state = 'idle';
    }
  }

  private drop(u: UnitStateData) {
    this.stock.resv.release(u);
    u.state = 'idle';
    u.target = undefined;
    if (!u.carry) { u.dest = undefined; u.haulKind = undefined; }
  }

  private idleAt(u: UnitStateData, home: BuildingState, dt: number, why: 'noWork' | 'storeFull') {
    u.state = 'wait';
    u.waitReason = why;
    const [x, z] = doorPoint(home);
    walk(u, x + ((u.id % 3) - 1) * 0.8, z + 0.5, dt);
  }
}
