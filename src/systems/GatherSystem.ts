import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { gatherOf, type GatherRole } from '../data/buildings/types';
import { FOREST } from '../data/forestry';
import { PIT } from '../data/quarryPit';
import type { BuildingState } from '../entities/Building';
import { pitDepleted, PIT_DONE, type PitState } from '../entities/Pit';
import type { ResourceNode } from '../entities/ResourceNode';
import type { UnitStateData } from '../entities/Unit';
import type { FactionController } from './FactionController';
import { doorPoint } from './Stockpile';
import { actPhase, startAct, stepAct } from './Carry';
import { chooseFall, cutsOf, cutSpot, fellSpot, logSpot, mature } from './Forest';
import type { Occupancy } from './Occupancy';
import type { PitSpot, PitSystem } from './PitSystem';

/** 채집 거점 상태 (패널 표시용) */
export type GatherStatus = 'none' | 'working' | 'hauling' | 'full' | 'noNode' | 'noPit' | 'pitBuild' | 'pitWood' | 'depleted';

export { walk } from './Movement';
import { walk } from './Movement';

/** 사람 하나의 작업 조각 (u.action) */
type Act =
  | 'fell' | 'cut' | 'logs'          // (벌목) 가는 목적 / 하는 일
  | 'draw' | 'holster' | 'back'      // 도구 꺼내기·넣기, 쓰러질 때 물러서기
  | 'mine' | 'pick' | 'dig';         // (채석) 벽 깨기 / 돌 챙기기 / 구덩이 공사

/**
 * 채집: 벌목장·채석장에 배정된 일꾼(성인 남자, LaborSystem)의 행동.
 *
 * 벌목 (data/forestry): 구역 안 다 자란 나무를 예약 → 도끼를 꺼내 들고 나무 앞에 선다 → 도끼질(몇 번 찍고 멈춤)
 *  → 쓰러진다(건물·길·사람이 없는 쪽, 일꾼은 한두 걸음 물러섬) → 줄기를 따라 자르며 가지치기·토막내기 → 도끼를 메고
 *  → 원목을 지게에 싣고 묶어 → 벌목장 헛간에 내려 쌓는다. 남은 토막은 다음에 먼저 가져간다. 다 가져가면 그루터기.
 *  - 저장 공간이 가득 차면: 쓰러진 나무 정리(자르기)까지만 하고 대기 / 구역에 나무가 없으면: 남은 원목만 나르고 대기.
 * 채석 (data/quarryPit): 채석장에 딸린 구덩이가 공사 중이면 둘레에서 공사(곡괭이·맨손), 다 지었으면
 *  계단으로 내려가 벽 앞 빈 채굴 자리를 예약 → 곡괭이질 → 쪼그려 돌 챙기기 → 바지게에 담아 지고 → 계단으로 올라와 헛간에 쌓는다.
 */
export class GatherSystem implements System {
  readonly name = 'gather';
  private status = new Map<number, GatherStatus>();
  /** 생산 효율 배율 (길과 연결되지 않은 건물은 낮다 — RoadLink가 채운다) */
  efficiency: (uid: number) => number = () => 1;
  /** 구덩이 (main이 넣는다) */
  pits: PitSystem | null = null;
  occ: Occupancy | null = null;

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController) {}

  statusOf(uid: number): GatherStatus {
    return this.status.get(uid) ?? 'none';
  }

  /** 일꾼 한 사람의 일 속도 배율 (노동 자격 효율 — main이 LaborSystem으로 채운다) */
  effOf: (u: UnitStateData, b: BuildingState) => number = () => 1;

  /** 생산 속도 배율 (수정자 yield.<자원> × 길 연결) */
  private rate(g: GatherRole, uid: number) {
    return this.faction.apply(`yield.${g.output}`, 1) * this.efficiency(uid);
  }

  carry(g: GatherRole) {
    return Math.max(1, Math.round(this.faction.apply(`carry.${g.output}`, g.node === 'tree' ? FOREST.carryLogs : PIT.carry)));
  }

  update(dt: number): void {
    const homes = new Map<number, { b: BuildingState; g: GatherRole }>();
    for (const b of this.state.buildings) {
      const g = gatherOf(Registry.building(b.defId));
      if (g && b.status === 'complete') homes.set(b.uid, { b, g });
    }
    // 나무 예약 (가는 중·일하는 중·싣는 중)
    const claims = new Map<number, number>();
    for (const u of this.state.units) if (u.role === 'gather' && u.target !== undefined && u.state !== 'toHome' && u.state !== 'unload' && u.state !== 'wait') claims.set(u.target, u.id);
    for (const u of this.state.units) {
      if (u.role !== 'gather') continue;
      const h = homes.get(u.home);
      if (!h) continue;
      if (h.g.node === 'tree') this.lumber(u, h.b, h.g, dt, claims);
      else this.quarry(u, h.b, h.g, dt);
    }
    this.status.clear();
    for (const { b, g } of homes.values()) this.status.set(b.uid, this.computeStatus(b, g));
  }

  private computeStatus(b: BuildingState, g: GatherRole): GatherStatus {
    const mine = this.state.units.filter((u) => u.role === 'gather' && u.home === b.uid);
    if (!mine.length) return g.node === 'rock' && !this.pitOf(b) ? 'noPit' : 'none';
    if (g.node === 'rock') {
      const p = this.pitOf(b);
      if (!p) return 'noPit';
      if (p.stage < PIT_DONE) return mine.some((u) => u.waitReason === 'noWork') ? 'pitWood' : 'pitBuild';
      if (pitDepleted(p) && !mine.some((u) => u.carry)) return 'depleted';
    }
    if (mine.every((u) => u.state === 'wait')) {
      if (mine.some((u) => u.waitReason === 'full')) return 'full';
      return g.node === 'tree' ? 'noNode' : 'depleted';
    }
    if (mine.some((u) => u.state === 'work')) return 'working';
    return 'hauling';
  }

  private bufferAmt(b: BuildingState, g: GatherRole) {
    return b.buffer?.[g.buffer.resource] ?? 0;
  }

  /** 지금 들고 오는 중이거나 싣는 중인 양 (가득 찰 자리 예약) */
  private pending(b: BuildingState) {
    let p = 0;
    for (const u of this.state.units) if (u.role === 'gather' && u.home === b.uid && u.carry) p += u.carry.amt;
    return p;
  }

  /** 한 짐 더 들일 자리가 있는가 */
  private room(b: BuildingState, g: GatherRole, extra = 1) {
    return this.bufferAmt(b, g) + this.pending(b) + extra <= g.buffer.capacity + 1e-6;
  }

  // ── 벌목 ───────────────────────────

  private area(b: BuildingState, g: GatherRole) {
    const wa = b.workArea ?? { center: [b.x, b.z] as [number, number], radius: g.workArea?.defaultRadius ?? 25 };
    return { cx: wa.center[0], cz: wa.center[1], r: wa.radius };
  }

  /** 구역 안 벨 수 있는 (다 자란) 나무 */
  nodesIn(b: BuildingState, g: GatherRole): ResourceNode[] {
    if (g.node !== 'tree') return [];
    const { cx, cz, r } = this.area(b, g);
    return this.state.nodes.filter((n) => mature(n) && Math.abs(n.x - cx) <= r && Math.abs(n.z - cz) <= r && Math.hypot(n.x - cx, n.z - cz) <= r);
  }

  /** 구역 안(+줄기 길이) 쓰러진 나무 */
  private felledIn(b: BuildingState, g: GatherRole) {
    const { cx, cz, r } = this.area(b, g);
    return this.state.nodes.filter((n) => n.kind === 'tree' && n.state === 'felled' && Math.hypot(n.x - cx, n.z - cz) <= r + 5);
  }

  private lumber(u: UnitStateData, b: BuildingState, g: GatherRole, dt: number, claims: Map<number, number>) {
    const home = doorPoint(b);
    const n = u.target !== undefined ? this.state.node(u.target) : undefined;
    const eff = this.effOf(u, b) * this.rate(g, b.uid);
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { if (!this.tryUnload(u, b, g)) this.waitAt(u, home, dt, 'full'); return; }
        const next = this.pickTree(u, b, g, claims);
        if (!next) {
          // 도구는 메고 기다린다
          if (u.hold) { this.toolAct(u, 'holster'); return; }
          this.waitAt(u, home, dt, this.room(b, g) ? 'noNode' : 'full');
          return;
        }
        u.target = next.n.id;
        claims.set(next.n.id, u.id);
        u.waitReason = undefined;
        if (next.what === 'fell') n0Fall(next.n, u, this);
        u.state = 'toNode';
        u.action = next.what;
        return;
      }
      case 'toNode': {
        if (!n || !this.stillValid(n, u.action as Act)) { this.drop(u); return; }
        const s = u.action === 'fell' ? fellSpot(n) : u.action === 'cut' ? cutSpot(n, n.cuts ?? 0) : logSpot(n);
        u.fx = s.fx; u.fz = s.fz;
        if (!walk(u, s.x, s.z, dt)) return;
        // 닿음: 자르기 → 도끼를 손에, 싣기 → 도끼를 등에
        if (u.action === 'logs') {
          if (u.hold) { this.toolAct(u, 'holster', 'logs'); return; }
          this.startLoad(u, n, g);
          return;
        }
        if (!u.hold) { this.toolAct(u, 'draw', u.action as Act); return; }
        this.beginWork(u, u.action as Act);
        return;
      }
      case 'work': {
        // 도구 꺼내기·넣기
        if (u.action === 'draw' || u.action === 'holster') {
          u.timer += dt;
          if (u.timer < FOREST.draw) return;
          u.hold = u.action === 'draw';
          const next = (u.task ?? '') as Act | '';
          u.task = undefined;
          if (!n) { u.state = 'idle'; return; }
          if (next === 'logs') { if (this.stillValid(n, 'logs')) this.startLoad(u, n, g); else this.drop(u); return; }
          if (next === 'fell' || next === 'cut') { if (this.stillValid(n, next)) this.beginWork(u, next); else this.drop(u); return; }
          u.state = 'idle';
          return;
        }
        if (!n) { this.drop(u); return; }
        if (u.action === 'fell') {
          if (!this.stillValid(n, 'fell')) { this.drop(u); return; }
          u.timer += dt * eff;
          if (u.timer < FOREST.fellWork) return;
          // 쓰러진다 — 일꾼은 쓰러지는 쪽 반대로 물러선다
          n.state = 'felled';
          n.cuts = 0;
          n.logs = 0;
          n.amount = cutsOf(n) * FOREST.woodPerLog;
          this.bus.emit('tree:changed', { id: n.id, what: 'fell' });
          u.action = 'back';
          u.timer = 0;
          const [dx, dz] = [Math.cos(n.fall ?? 0), Math.sin(n.fall ?? 0)];
          u.tx = u.x - dx * FOREST.fall.backStep;
          u.tz = u.z - dz * FOREST.fall.backStep;
          return;
        }
        if (u.action === 'back') {
          u.timer += dt;
          const sp = (FOREST.fall.backStep / (FOREST.fall.dur * 0.6)) * dt;
          if (u.tx !== undefined && u.tz !== undefined) stepTo(u, u.tx, u.tz, sp);
          if (u.timer < FOREST.fall.dur) return;
          u.tx = u.tz = undefined;
          u.state = 'toNode';
          u.action = 'cut';
          return;
        }
        if (u.action === 'cut') {
          if (!this.stillValid(n, 'cut')) { this.drop(u); return; }
          u.timer += dt * eff;
          if (u.timer < FOREST.cutWork) return;
          n.cuts = (n.cuts ?? 0) + 1;
          if (n.cuts >= cutsOf(n)) n.logs = cutsOf(n);
          this.bus.emit('tree:changed', { id: n.id, what: 'cut' });
          u.timer = 0;
          // 다음 자를 곳 / 다 잘랐으면 싣기 (가득 찼으면 정리까지만)
          u.state = 'toNode';
          if (n.cuts < cutsOf(n)) { u.action = 'cut'; return; }
          if (this.room(b, g)) { u.action = 'logs'; return; }
          this.drop(u);
          return;
        }
        this.drop(u);
        return;
      }
      case 'load': {
        // 땅의 토막이 하나씩 지게로 올라간다
        if (n && u.act) {
          const ph = actPhase(u.act, u.timer);
          const lifted = ph.phase === 'set' ? 0 : ph.phase === 'items' ? ph.item + (ph.itemF > 0.5 ? 1 : 0) : u.act.items;
          const left = Math.max(0, (u.spot ?? 0) - Math.round((lifted / Math.max(1, u.act.items)) * u.act.amt));
          if (left !== n.logs) { n.logs = left; this.bus.emit('tree:changed', { id: n.id, what: 'take' }); }
        }
        if (!stepAct(u, dt)) return;
        if (n && (n.logs ?? 0) <= 0) {
          n.state = 'stump';
          n.amount = 0;
          n.logs = 0;
          this.bus.emit('tree:changed', { id: n.id, what: 'stump' });
        } else if (n) n.amount = (n.logs ?? 0) * FOREST.woodPerLog;
        u.target = undefined;
        u.spot = undefined;
        u.action = undefined;
        u.state = 'toHome';
        return;
      }
      case 'toHome': {
        if (walk(u, home[0], home[1], dt) && !this.tryUnload(u, b, g)) this.waitAt(u, home, dt, 'full');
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

  /** 다음에 할 나무: 내가 맡은 것 → 남은 원목 → 자를 나무 → 벨 나무 */
  private pickTree(u: UnitStateData, b: BuildingState, g: GatherRole, claims: Map<number, number>): { n: ResourceNode; what: Act } | null {
    const free = (n: ResourceNode) => { const c = claims.get(n.id); return c === undefined || c === u.id; };
    const near = (list: ResourceNode[]) => list.reduce<ResourceNode | null>((a, n) => (!a || Math.hypot(n.x - u.x, n.z - u.z) < Math.hypot(a.x - u.x, a.z - u.z) ? n : a), null);
    const felled = this.felledIn(b, g).filter(free);
    const room = this.room(b, g);
    const logs = room ? near(felled.filter((n) => (n.cuts ?? 0) >= cutsOf(n) && (n.logs ?? 0) > 0)) : null;
    if (logs) return { n: logs, what: 'logs' };
    const cut = near(felled.filter((n) => (n.cuts ?? 0) < cutsOf(n)));
    if (cut) return { n: cut, what: 'cut' };
    if (!room) return null;
    const tree = near(this.nodesIn(b, g).filter(free));
    return tree ? { n: tree, what: 'fell' } : null;
  }

  private stillValid(n: ResourceNode, a: Act) {
    if (a === 'fell') return mature(n);
    if (a === 'cut') return n.state === 'felled' && (n.cuts ?? 0) < cutsOf(n);
    if (a === 'logs') return n.state === 'felled' && (n.cuts ?? 0) >= cutsOf(n) && (n.logs ?? 0) > 0;
    return false;
  }

  /** 맡은 나무를 놓는다 (도구는 손에 든 채로 — 다음 일에서 정한다) */
  private drop(u: UnitStateData) {
    u.target = undefined;
    u.action = undefined;
    u.task = undefined;
    u.state = 'idle';
    u.timer = 0;
  }

  private toolAct(u: UnitStateData, a: 'draw' | 'holster', then?: Act) {
    u.state = 'work';
    u.action = a;
    u.task = then as UnitStateData['task'];
    u.timer = 0;
  }

  private beginWork(u: UnitStateData, a: Act) {
    u.state = 'work';
    u.action = a;
    u.timer = 0;
    u.dur = Math.random() * 1000;
  }

  private startLoad(u: UnitStateData, n: ResourceNode, g: GatherRole) {
    const amt = Math.min(n.logs ?? 0, this.carry(g));
    if (amt <= 0) { this.drop(u); return; }
    u.carry = { res: 'wood', amt: amt * FOREST.woodPerLog };
    u.spot = n.logs;
    startAct(u, 'load', 'wood', amt * FOREST.woodPerLog, true, 'jige');
  }

  /** 쓰러질 방향을 미리 정한다 (베러 설 자리가 그 반대편) */
  planFall(n: ResourceNode, u: UnitStateData) {
    if (!this.occ) { n.fall = Math.atan2(n.z - u.z, n.x - u.x); return; }
    const others = this.state.units.filter((o) => o !== u);
    n.fall = chooseFall(n, [u.x, u.z], this.occ, others, this.state.nodes);
  }

  // ── 채석 ───────────────────────────

  pitOf(b: BuildingState): PitState | undefined {
    const p = b.pit !== undefined ? this.state.pit(b.pit) : undefined;
    return p && p.quarry === b.uid ? p : undefined;
  }

  /** 채굴 자리 예약: 구덩이 uid → 자리 번호 → 사람 */
  private spotOwner(p: PitState, k: number, me: UnitStateData) {
    for (const o of this.state.units) if (o !== me && o.role === 'gather' && o.target === p.uid && o.spot === k) return o.id;
    return undefined;
  }

  private quarry(u: UnitStateData, b: BuildingState, g: GatherRole, dt: number) {
    const home = doorPoint(b);
    const P = this.pits;
    const p = this.pitOf(b);
    const eff = this.effOf(u, b) * this.rate(g, b.uid);
    // 예전 세이브: 바위 노드를 캐던 일꾼 → 대기
    if (u.target !== undefined && (!p || u.target !== p.uid) && u.state !== 'toHome' && u.state !== 'unload') { this.drop(u); u.spot = undefined; }
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { if (!this.tryUnload(u, b, g)) this.waitAt(u, home, dt, 'full'); return; }
        if (!p || !P) { this.waitAt(u, home, dt, 'noNode'); return; }
        if (p.stage < PIT_DONE) {
          // 구덩이 공사: 둘레 자리 하나씩
          if (!P.pay(p)) { this.waitAt(u, home, dt, 'noWork'); return; }
          const spots = P.rimSpots(p);
          const k = this.freeSpot(p, spots.length, u);
          if (k < 0) { this.waitAt(u, home, dt, 'noWork'); return; }
          u.target = p.uid; u.spot = k; u.state = 'toNode'; u.action = 'dig'; u.waitReason = undefined;
          return;
        }
        if (pitDepleted(p)) { if (u.hold) { this.toolAct(u, 'holster'); return; } this.waitAt(u, home, dt, 'noNode'); return; }
        if (!this.room(b, g, this.carry(g))) { if (u.hold) { this.toolAct(u, 'holster'); return; } this.waitAt(u, home, dt, 'full'); return; }
        const spots = P.mineSpots(p);
        const k = this.freeSpot(p, spots.length, u);
        if (k < 0) { this.waitAt(u, home, dt, 'noWork'); return; }
        u.target = p.uid; u.spot = k; u.state = 'toNode'; u.action = 'mine'; u.waitReason = undefined;
        return;
      }
      case 'toNode': {
        if (!p || !P) { this.drop(u); return; }
        const s = this.spotAt(p, u);
        if (!s) { this.drop(u); u.spot = undefined; return; }
        u.fx = s.fx; u.fz = s.fz;
        if (!walk(u, s.x, s.z, dt)) return;
        if (!u.hold) { this.toolAct(u, 'draw', u.action as Act); return; }
        this.beginWork(u, u.action as Act);
        return;
      }
      case 'work': {
        if (!p || !P) { this.drop(u); return; }
        if (u.action === 'draw' || u.action === 'holster') {
          u.timer += dt;
          if (u.timer < FOREST.draw) return;
          u.hold = u.action === 'draw';
          const next = (u.task ?? '') as Act | '';
          u.task = undefined;
          if (next === 'mine' || next === 'dig') { this.beginWork(u, next); return; }
          if (next === 'pick') { this.beginWork(u, 'pick'); return; }
          u.state = 'idle';
          return;
        }
        if (u.action === 'dig') {
          if (p.stage >= PIT_DONE) { this.drop(u); u.spot = undefined; return; }
          P.addWork(p, dt * eff);
          u.timer += dt;
          // 몇 초씩 공사 자리를 옮긴다
          if (u.timer > 9 + (u.id % 5)) { this.drop(u); u.spot = undefined; }
          return;
        }
        if (u.action === 'mine') {
          u.timer += dt * eff;
          if (u.timer < PIT.mineWork) return;
          // 곡괭이를 메고 쪼그려 돌을 챙긴다
          this.toolAct(u, 'holster', 'pick');
          return;
        }
        if (u.action === 'pick') {
          u.timer += dt * eff;
          if (u.timer < PIT.gatherWork) return;
          const amt = Math.min(this.carry(g), p.reserve - p.mined);
          if (amt <= 0) { this.drop(u); return; }
          u.carry = { res: 'stone', amt };
          P.mine(p, amt);
          startAct(u, 'load', 'stone', amt, true, 'jige');
          return;
        }
        this.drop(u);
        return;
      }
      case 'load': {
        if (!stepAct(u, dt)) return;
        u.target = undefined; u.spot = undefined; u.action = undefined;
        u.state = 'toHome';
        return;
      }
      case 'toHome': {
        if (walk(u, home[0], home[1], dt) && !this.tryUnload(u, b, g)) this.waitAt(u, home, dt, 'full');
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

  private spotAt(p: PitState, u: UnitStateData): PitSpot | undefined {
    if (u.spot === undefined || !this.pits) return undefined;
    const list = u.action === 'dig' ? this.pits.rimSpots(p) : this.pits.mineSpots(p);
    return list[u.spot];
  }

  /** 비어 있는 자리 (내 자리와 가까운 순 — 일꾼끼리 겹치지 않게) */
  private freeSpot(p: PitState, n: number, u: UnitStateData) {
    const order = [...Array(n).keys()].sort(() => Math.random() - 0.5);
    for (const k of order) if (this.spotOwner(p, k, u) === undefined) return k;
    return -1;
  }

  // ── 공통 ───────────────────────────

  /** 헛간에 자리가 있으면 내리기 시작 (들어갈 만큼만) */
  private tryUnload(u: UnitStateData, b: BuildingState, g: GatherRole): boolean {
    if (!u.carry) return false;
    const put = Math.min(u.carry.amt, g.buffer.capacity - this.bufferAmt(b, g));
    if (put <= 1e-6) return false;
    startAct(u, 'unload', u.carry.res, put, true, 'jige');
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
  private waitAt(u: UnitStateData, home: [number, number], dt: number, why: 'full' | 'noNode' | 'noWork') {
    u.state = 'wait';
    u.waitReason = why;
    u.target = undefined;
    u.spot = undefined;
    u.action = undefined;
    // 문 앞에 옆으로 늘어선다
    const k = (u.id % 5) - 2;
    walk(u, home[0] + k * 0.7, home[1] + 0.4 * (u.id % 2), dt);
  }
}

function n0Fall(n: ResourceNode, u: UnitStateData, g: GatherSystem) { g.planFall(n, u); }

/** 짧은 직선 걸음 (물러서기) */
function stepTo(u: UnitStateData, tx: number, tz: number, step: number) {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return; }
  u.x += (dx / d) * step; u.z += (dz / d) * step;
}
