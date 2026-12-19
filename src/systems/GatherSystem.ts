import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { gatherOf, type GatherRole } from '../data/buildings/types';
import { ECONOMY } from '../data/economy';
import type { BuildingState } from '../entities/Building';
import type { ResourceNode } from '../entities/ResourceNode';
import type { UnitStateData } from '../entities/Unit';
import type { FactionController } from './FactionController';
import { doorPoint } from './Stockpile';
import { newPerson } from './People';
import { startAct, stepAct } from './Carry';

/** 채집 거점 상태 (패널 표시용) */
export type GatherStatus = 'none' | 'working' | 'full' | 'noNode';

/** 노드 둘레에서 일하는 자리 (노드 크기 + 여유) */
export function workSpot(n: ResourceNode, slot: number): [number, number] {
  const a = n.rot + slot * 2.4;
  const r = (n.kind === 'rock' ? 0.95 : 0.55) * n.scale + 0.45;
  return [n.x + Math.cos(a) * r, n.z + Math.sin(a) * r];
}

/** 한 틱 동안 (x,z)를 목표 쪽으로 걷는다. 도착하면 true */
export function walk(u: UnitStateData, tx: number, tz: number, dt: number): boolean {
  const dx = tx - u.x, dz = tz - u.z;
  const d = Math.hypot(dx, dz);
  const step = ECONOMY.walkSpeed * dt;
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}

/**
 * 채집: 채집 거점(채석장 등)에 배정된 일꾼의 행동.
 * idle → (구역 안 가장 가까운 노드, 노드당 동시 인원 제한) → toNode → work(망치질) → toHome(지게) → 저장 → 반복
 * - 구역에 노드가 없으면 거점 앞에서 대기 (noNode)
 * - 저장 공간이 가득 차면 대기 (full) — 운반 일꾼이 창고로 나르면 다시 나간다
 * 걷기는 지형 위 직선 (길찾기는 나중).
 */
export class GatherSystem implements System {
  readonly name = 'gather';
  private status = new Map<number, GatherStatus>();

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController) {}

  statusOf(uid: number): GatherStatus {
    return this.status.get(uid) ?? 'none';
  }

  /** 배정 인원 바꾸기 (+/-) — 실제 일꾼 수는 다음 틱에 맞춘다 */
  assign(uid: number, delta: number) {
    const b = this.state.building(uid);
    const g = b && gatherOf(Registry.building(b.defId));
    if (!b || !g) return;
    b.assigned = Math.max(0, Math.min(g.maxWorkers, (b.assigned ?? 0) + delta));
  }

  /** 이 건물 일꾼이 한 번 일하는 시간 (수정자 yield.<자원>으로 빨라진다) */
  workTime(g: GatherRole) {
    return g.workTime / this.faction.apply(`yield.${g.output}`, 1);
  }

  carry(g: GatherRole) {
    return this.faction.apply(`carry.${g.output}`, g.carry);
  }

  update(dt: number): void {
    const homes = new Map<number, { b: BuildingState; g: GatherRole }>();
    for (const b of this.state.buildings) {
      const g = gatherOf(Registry.building(b.defId));
      if (g && b.status === 'complete') homes.set(b.uid, { b, g });
    }
    this.syncUnits(homes);

    // 노드별 현재 인원 (가는 중 + 일하는 중)
    const claims = new Map<number, number>();
    for (const u of this.state.units) {
      if (u.role === 'gather' && (u.state === 'toNode' || u.state === 'work') && u.target !== undefined) {
        claims.set(u.target, (claims.get(u.target) ?? 0) + 1);
      }
    }

    const busy = new Map<number, number>();
    for (const u of this.state.units) {
      if (u.role !== 'gather') continue;
      const h = homes.get(u.home);
      if (!h) continue;
      this.step(u, h.b, h.g, dt, claims);
      if (u.state !== 'wait') busy.set(u.home, (busy.get(u.home) ?? 0) + 1);
    }

    this.status.clear();
    for (const { b, g } of homes.values()) {
      const n = b.assigned ?? 0;
      let s: GatherStatus = 'none';
      if (n > 0) {
        if (this.bufferFull(b, g)) s = 'full';
        else if (!busy.get(b.uid) && !this.nodesIn(b, g).length) s = 'noNode';
        else s = 'working';
      }
      this.status.set(b.uid, s);
    }
  }

  /** 배정 인원만큼 일꾼을 만들고 없앤다 (인구와의 연결은 4단계) */
  private syncUnits(homes: Map<number, { b: BuildingState; g: GatherRole }>) {
    const st = this.state;
    // 집이 없어졌거나 완공 전이면 돌려보낸다
    st.units = st.units.filter((u) => u.role !== 'gather' || homes.has(u.home));
    for (const { b } of homes.values()) {
      const mine = st.units.filter((u) => u.role === 'gather' && u.home === b.uid);
      const want = b.assigned ?? 0;
      if (mine.length < want) {
        const [x, z] = doorPoint(b);
        for (let i = mine.length; i < want; i++) {
          st.units.push({ id: st.nextUnitId++, role: 'gather', home: b.uid, x: x + (i - 1.5) * 0.6, z, state: 'idle', timer: 0, ...newPerson('migrant') });
        }
      } else if (mine.length > want) {
        // 쉬는 일꾼부터 뺀다
        const order = [...mine].sort((p, q) => rank(p) - rank(q));
        const drop = new Set(order.slice(0, mine.length - want).map((u) => u.id));
        st.units = st.units.filter((u) => !drop.has(u.id));
      }
    }
  }

  private bufferAmt(b: BuildingState, g: GatherRole) {
    return b.buffer?.[g.buffer.resource] ?? 0;
  }

  private bufferFull(b: BuildingState, g: GatherRole) {
    return this.bufferAmt(b, g) >= g.buffer.capacity - 1e-6;
  }

  /** 지금 들고 오는 중이거나 캐는 중인 양 (가득 찰 자리 예약) */
  private pending(b: BuildingState, g: GatherRole) {
    let p = 0;
    for (const u of this.state.units) {
      if (u.role !== 'gather' || u.home !== b.uid) continue;
      if (u.carry) p += u.carry.amt;
      else if (u.state === 'toNode' || u.state === 'work') p += this.carry(g);
    }
    return p;
  }

  nodesIn(b: BuildingState, g: GatherRole): ResourceNode[] {
    const wa = b.workArea ?? { center: [b.x, b.z] as [number, number], radius: g.workArea.defaultRadius };
    const [cx, cz] = wa.center, r = wa.radius;
    return this.state.nodes.filter((n) => n.kind === g.node && n.amount > 0
      && Math.abs(n.x - cx) <= r && Math.abs(n.z - cz) <= r && Math.hypot(n.x - cx, n.z - cz) <= r);
  }

  private step(u: UnitStateData, b: BuildingState, g: GatherRole, dt: number, claims: Map<number, number>) {
    const home = doorPoint(b);
    switch (u.state) {
      case 'idle':
      case 'wait': {
        // 지고 온 돌이 남아 있으면 (가득 차서) 넣을 수 있을 때까지 기다린다
        if (u.carry) { if (!this.tryUnload(u, b, g)) { u.state = 'wait'; u.waitReason = 'full'; } return; }
        if (this.bufferAmt(b, g) + this.pending(b, g) + this.carry(g) > g.buffer.capacity + 1e-6) {
          this.waitAt(u, home, dt, 'full');
          return;
        }
        const n = this.pick(b, g, u, claims);
        if (!n) { this.waitAt(u, home, dt, 'noNode'); return; }
        u.state = 'toNode';
        u.target = n.id;
        u.waitReason = undefined;
        claims.set(n.id, (claims.get(n.id) ?? 0) + 1);
        return;
      }
      case 'toNode': {
        const n = u.target !== undefined ? this.state.node(u.target) : undefined;
        // 가는 사이에 다 캐였거나 구역 밖이 됐으면 다시 고른다
        if (!n || n.amount <= 0 || !this.inArea(b, g, n)) { u.state = 'idle'; u.target = undefined; return; }
        const [tx, tz] = workSpot(n, u.id);
        if (walk(u, tx, tz, dt)) { u.state = 'work'; u.timer = 0; }
        return;
      }
      case 'work': {
        const n = u.target !== undefined ? this.state.node(u.target) : undefined;
        // 다 캐였거나 구역이 줄어 밖이 됐으면 손을 놓고 다시 고른다
        if (!n || n.amount <= 0 || !this.inArea(b, g, n)) { u.state = 'idle'; u.target = undefined; u.timer = 0; return; }
        u.timer += dt;
        if (u.timer < this.workTime(g)) return;
        const amt = Math.min(n.amount, this.carry(g));
        n.amount = Math.max(0, n.amount - amt);
        this.bus.emit('node:changed', { id: n.id, amount: n.amount });
        u.carry = { res: g.output, amt };
        u.target = undefined;
        // 옆에 받쳐 둔 지게(그릇)에 하나씩 싣는다
        startAct(u, 'load', g.output, amt, false);
        return;
      }
      case 'load': {
        if (stepAct(u, dt)) u.state = 'toHome';
        return;
      }
      case 'toHome': {
        if (walk(u, home[0], home[1], dt) && !this.tryUnload(u, b, g)) {
          u.state = 'wait';
          u.waitReason = 'full';
        }
        return;
      }
      case 'unload': {
        if (!stepAct(u, dt)) return;
        this.deposit(u, b, g);
        u.state = u.carry ? 'wait' : 'idle';
        if (u.carry) u.waitReason = 'full';
        return;
      }
      default:
        u.state = 'idle';
    }
  }

  /** 헛간에 자리가 있으면 내리기 시작 (들어갈 만큼만) */
  private tryUnload(u: UnitStateData, b: BuildingState, g: GatherRole): boolean {
    if (!u.carry) return false;
    const put = Math.min(u.carry.amt, g.buffer.capacity - this.bufferAmt(b, g));
    if (put <= 1e-6) return false;
    startAct(u, 'unload', u.carry.res, put);
    u.waitReason = undefined;
    return true;
  }

  private deposit(u: UnitStateData, b: BuildingState, g: GatherRole) {
    if (!u.carry) return;
    const res = g.buffer.resource;
    const have = b.buffer?.[res] ?? 0;
    const put = Math.min(u.carry.amt, g.buffer.capacity - have);
    if (put > 0) b.buffer = { ...b.buffer, [res]: have + put };
    u.carry.amt -= put;
    if (u.carry.amt <= 1e-6) u.carry = undefined;
  }

  /** 거점 앞으로 돌아가 기다린다 */
  private waitAt(u: UnitStateData, home: [number, number], dt: number, why: 'full' | 'noNode') {
    u.state = 'wait';
    u.waitReason = why;
    u.target = undefined;
    // 문 앞에 옆으로 늘어선다
    const k = (u.id % 4) - 1.5;
    walk(u, home[0] + k * 0.7, home[1] + 0.4 * (u.id % 2), dt);
  }

  private inArea(b: BuildingState, g: GatherRole, n: ResourceNode) {
    const wa = b.workArea;
    const r = wa?.radius ?? g.workArea.defaultRadius;
    const [cx, cz] = wa?.center ?? [b.x, b.z];
    return Math.hypot(n.x - cx, n.z - cz) <= r;
  }

  /** 구역 안, 남은 양이 있고 동시 인원 제한에 걸리지 않은 가장 가까운 노드 */
  private pick(b: BuildingState, g: GatherRole, u: UnitStateData, claims: Map<number, number>): ResourceNode | null {
    let best: ResourceNode | null = null, bd = Infinity;
    for (const n of this.nodesIn(b, g)) {
      if ((claims.get(n.id) ?? 0) >= g.nodeLimit) continue;
      const d = Math.hypot(n.x - u.x, n.z - u.z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }
}

function rank(u: UnitStateData) {
  return u.state === 'wait' || u.state === 'idle' ? 0 : u.carry ? 2 : 1;
}
