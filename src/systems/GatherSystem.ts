import { simRandom } from '../core/simRng';
import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { bufferOf, gatherOf, type GatherRole } from '../data/buildings/types';
import { MINE } from '../data/mine';
import { ORES, type OreId } from '../data/ores';
import { localToWorld } from '../entities/BuildingLayout';
import { mineSpots } from '../entities/MineGeom';
import { FOREST } from '../data/forestry';
import { PIT } from '../data/quarryPit';
import { CLAY } from '../data/clayPit';
import { HUNT } from '../data/hunting';
import { FISH } from '../data/fishing';
import { onDeck, type Dock } from '../entities/DockGeom';
import { speciesOf } from '../data/species';
import { pointInPoly } from '../core/geom';
import type { HabitatZone } from '../entities/Habitat';
import type { EcologySystem } from './EcologySystem';
import type { Terrain } from '../world/Terrain';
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
export type GatherStatus = 'none' | 'working' | 'hauling' | 'full' | 'storeFull' | 'noNode' | 'noPit' | 'pitBuild' | 'pitWood' | 'depleted' | 'noSoil' | 'noGame' | 'noFish' | 'veinOut' | 'noVein';

export { walk } from './Movement';
import { reachable, stranded, walk } from './Movement';

/** 사람 하나의 작업 조각 (u.action) */
type Act =
  | 'fell' | 'cut' | 'logs'          // (벌목) 가는 목적 / 하는 일
  | 'draw' | 'holster' | 'back'      // 도구 꺼내기·넣기, 쓰러질 때 물러서기
  | 'mine' | 'pick' | 'dig'          // (채석) 벽 깨기 / 돌 챙기기 / 구덩이 공사
  | 'shovel'                         // (흙채취) 삽질
  | 'search' | 'spot' | 'stalk' | 'aim' | 'shoot' | 'regroup' | 'dress' // (사냥)
  | 'settle' | 'cast' | 'wait' | 'bite' | 'hook' | 'land' | 'droop'      // (낚시)
  | 'enter' | 'delve' | 'exit' | 'sort';                               // (광산) 갱도에 들어감 / 안에서 캠 / 나옴 / 선별대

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
  /** 생산 기록 (main이 Stockpile.produceTo로 잇는다) */
  produce: (b: BuildingState, res: import('../data/resources').ResourceId, amt: number) => void = (b, res, amt) => { b.buffer = { ...b.buffer, [res]: (b.buffer?.[res] ?? 0) + amt }; };
  /** 창고 어디에든 이 자원 자리가 있는가 (main이 Stockpile.anySpace로 잇는다) */
  storeSpace: (res: import('../data/resources').ResourceId) => boolean = () => true;

  /** 흙채취: 지형 (main이 넣는다) · 이 점이 길·건물·부지·물·구덩이 가까이라 못 파는가 */
  terrain: Terrain | null = null;
  blocked: (x: number, z: number, b: BuildingState) => boolean = () => false;
  /** 지형 갱신을 모은 범위 (flushEvery마다 terrain:changed로 내보낸다) */
  private dirty = new Map<number, { x0: number; z0: number; x1: number; z1: number; look: boolean }>();
  private flushT = 0;
  private regrowT = 0;
  /** 구역 칸 캐시: 건물 uid → { key, ok, bad, t } */
  private cellCache = new Map<number, { key: string; ok: number[]; bad: number[]; t: number }>();

  /** 사냥: 생태 (개체 수) · 사냥감 그리기 (main이 넣는다) */
  eco: EcologySystem | null = null;
  game: HuntView | null = null;
  /** 광산: 갱구 먼지 (안에서 캐는 동안 가끔 — main이 Dust로 잇는다) */
  mineDust: (b: BuildingState) => void = () => {};
  /** 낚시: 낚시터 부두 (main이 넣는다) */
  dockOf: (b: BuildingState) => Dock | null = () => null;

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController) {}

  /** 광맥 (패널) · 게임 시각 */
  veinOf(id: number) { return this.state.vein(id); }
  now() { return this.state.time; }

  /** 광부마다 상태 (패널): 갱도 안 / 운반 중 / 대기: 가득 참 / 고갈 */
  minersOf(uid: number): { text: string; cls: string }[] {
    return this.state.units.filter((u) => u.role === 'gather' && u.home === uid).map((u) => {
      if (u.tunnel !== undefined) return { text: u.tunnel >= 0.999 ? '갱도 안' : u.action === 'exit' ? '나오는 중' : '들어가는 중', cls: 'in' };
      if (u.state === 'wait') return u.waitReason === 'full' ? { text: '대기: 가득 참', cls: 'full' } : { text: '고갈', cls: 'out' };
      if (u.carry) return { text: '운반 중', cls: '' };
      if (u.action === 'sort' || u.action === 'pick') return { text: '선별 중', cls: '' };
      return { text: '갱구로 가는 중', cls: '' };
    });
  }

  statusOf(uid: number): GatherStatus {
    return this.status.get(uid) ?? 'none';
  }

  /** 일꾼 한 사람의 일 속도 배율 (노동 자격 효율 — main이 LaborSystem으로 채운다) */
  effOf: (u: UnitStateData, b: BuildingState) => number = () => 1;

  /** 생산 속도 배율 (수정자 yield.<자원> × 길 연결) */
  private rate(g: GatherRole, uid: number) {
    return this.faction.apply(`yield.${g.output}`, 1) * this.efficiency(uid);
  }

  carry(g: GatherRole, u?: UnitStateData, ore?: OreId) {
    if (g.node === 'ore') return Math.max(1, Math.round(this.faction.apply(`carry.${g.output}`, ORES[ore ?? 'copper'].carry)));
    if (g.node === 'soil') return Math.max(1, Math.round(this.faction.apply('carry.clay', CLAY.carry[u?.sex === 'f' ? 'f' : 'm'])));
    if (g.node === 'game') return Math.max(1, Math.round(this.faction.apply('carry.meat', HUNT.carryMax)));
    if (g.node === 'fish') return Math.max(1, Math.round(this.faction.apply('carry.fish', FISH.carryMax)));
    return Math.max(1, Math.round(this.faction.apply(`carry.${g.output}`, g.node === 'tree' ? FOREST.carryLogs : PIT.carry)));
  }

  update(dt: number): void {
    const homes = new Map<number, { b: BuildingState; g: GatherRole }>();
    for (const b of this.state.buildings) {
      const def = Registry.building(b.defId);
      let g = gatherOf(def);
      // 변형마다 다른 저장 자원 (광산: 광맥 종류) — 이 건물의 값으로 바꿔 쓴다
      if (g?.buffer.byVariant) { const buf = bufferOf(def, b.variantId)!; g = { ...g, output: buf.resource, buffer: buf }; }
      if (g && b.status === 'complete') homes.set(b.uid, { b, g });
    }
    // 나무 예약 (가는 중·일하는 중·싣는 중)
    const claims = new Map<number, number>();
    for (const u of this.state.units) if (u.role === 'gather' && homes.get(u.home)?.g.node === 'tree' && u.target !== undefined && u.state !== 'toHome' && u.state !== 'unload' && u.state !== 'wait') claims.set(u.target, u.id);
    for (const u of this.state.units) {
      if (u.role !== 'gather') continue;
      const h = homes.get(u.home);
      if (!h) continue;
      if (h.g.node === 'tree') this.lumber(u, h.b, h.g, dt, claims);
      else if (h.g.node === 'soil') this.soil(u, h.b, h.g, dt);
      else if (h.g.node === 'game') this.hunt(u, h.b, h.g, dt);
      else if (h.g.node === 'fish') this.fish(u, h.b, h.g, dt);
      else if (h.g.node === 'ore') this.ore(u, h.b, h.g, dt);
      else this.quarry(u, h.b, h.g, dt);
    }
    this.soilTick(dt);
    this.status.clear();
    for (const { b, g } of homes.values()) this.status.set(b.uid, this.computeStatus(b, g));
  }

  private computeStatus(b: BuildingState, g: GatherRole): GatherStatus {
    const mine = this.state.units.filter((u) => u.role === 'gather' && u.home === b.uid);
    if (g.node === 'ore') {
      const v = b.mine ? this.state.vein(b.mine.vein) : undefined;
      if (!v) return 'noVein';
      if (v.left <= 1e-6 && !mine.some((u) => u.carry)) return 'veinOut';
    }
    if (!mine.length) return g.node === 'rock' && !this.pitOf(b) ? 'noPit' : 'none';
    if (g.node === 'rock') {
      const p = this.pitOf(b);
      if (!p) return 'noPit';
      if (p.stage < PIT_DONE) return mine.some((u) => u.waitReason === 'noWork') ? 'pitWood' : 'pitBuild';
      if (pitDepleted(p) && !mine.some((u) => u.carry)) return 'depleted';
    }
    if (mine.every((u) => u.state === 'wait')) {
      if (mine.some((u) => u.waitReason === 'full')) return this.storeSpace(g.buffer.resource) ? 'full' : 'storeFull';
      return g.node === 'tree' ? 'noNode' : g.node === 'soil' ? 'noSoil' : g.node === 'game' ? 'noGame' : g.node === 'fish' ? 'noFish' : 'depleted';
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

  /** 구역 둘레의 나무 (상태는 묻지 않는다 — 나무 목록이나 구역이 바뀔 때만 다시 훑는다) */
  private treeSets = new Map<number, { nodes: ResourceNode[]; n: number; key: string; list: ResourceNode[] }>();
  private treesAt(b: BuildingState, cx: number, cz: number, r: number): ResourceNode[] {
    const all = this.state.nodes, key = `${cx}|${cz}|${r}`, e = this.treeSets.get(b.uid);
    if (e && e.nodes === all && e.n === all.length && e.key === key) return e.list;
    const list = all.filter((n) => n.kind === 'tree' && Math.abs(n.x - cx) <= r + 5 && Math.abs(n.z - cz) <= r + 5);
    this.treeSets.set(b.uid, { nodes: all, n: all.length, key, list });
    return list;
  }

  /** 구역 안 벨 수 있는 (다 자란) 나무 */
  nodesIn(b: BuildingState, g: GatherRole): ResourceNode[] {
    if (g.node !== 'tree') return [];
    const { cx, cz, r } = this.area(b, g);
    return this.treesAt(b, cx, cz, r).filter((n) => mature(n) && Math.abs(n.x - cx) <= r && Math.abs(n.z - cz) <= r && Math.hypot(n.x - cx, n.z - cz) <= r);
  }

  /** 구역 안(+줄기 길이) 쓰러진 나무 */
  private felledIn(b: BuildingState, g: GatherRole) {
    const { cx, cz, r } = this.area(b, g);
    return this.treesAt(b, cx, cz, r).filter((n) => n.state === 'felled' && Math.hypot(n.x - cx, n.z - cz) <= r + 5);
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
        if (!walk(u, s.x, s.z, dt)) { if (stranded(u)) this.drop(u); return; }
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
    const free = (n: ResourceNode) => { const c = claims.get(n.id); return (c === undefined || c === u.id) && reachable(u, n.x, n.z); };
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
    u.dur = simRandom() * 1000;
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
        if (!walk(u, s.x, s.z, dt)) { if (stranded(u)) this.drop(u); return; }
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
    const order = [...Array(n).keys()].sort(() => simRandom() - 0.5);
    for (const k of order) if (this.spotOwner(p, k, u) === undefined) return k;
    return -1;
  }

  // ── 흙채취 ───────────────────────────

  /** 구역 안 칸 (지형 정점): 팔 수 있는 칸 / 제외된 칸 (길·건물·부지·물·구덩이) */
  soilCells(b: BuildingState, cx: number, cz: number, r: number): { ok: number[]; bad: number[] } {
    const t = this.terrain;
    if (!t) return { ok: [], bad: [] };
    const ok: number[] = [], bad: number[] = [];
    const c = t.cell, h = t.half;
    const i0 = Math.max(1, Math.ceil((cx - r + h) / c)), i1 = Math.min(t.res - 2, Math.floor((cx + r + h) / c));
    const j0 = Math.max(1, Math.ceil((cz - r + h) / c)), j1 = Math.min(t.res - 2, Math.floor((cz + r + h) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * c - h, z = j * c - h;
      if (Math.hypot(x - cx, z - cz) > r) continue;
      const k = j * t.res + i;
      // 이미 파던 칸은 물가 판정에서 빼고 (판 만큼 낮아졌으므로) 원래 높이로 본다
      const water = t.vertexY(k) + t.dugAt(k) < 0.6;
      (water || this.blocked(x, z, b) ? bad : ok).push(k);
    }
    return { ok, bad };
  }

  /** 건물의 구역 칸 (몇 초마다 다시 — 새로 지은 건물·길 반영) */
  private cellsOf(b: BuildingState, g: GatherRole) {
    const { cx, cz, r } = this.area(b, g);
    const key = `${cx.toFixed(2)},${cz.toFixed(2)},${r}`;
    const now = this.state.time;
    let e = this.cellCache.get(b.uid);
    if (!e || e.key !== key || now - e.t > 0.02) {
      const s = this.soilCells(b, cx, cz, r);
      e = { key, ok: s.ok, bad: s.bad, t: now };
      this.cellCache.set(b.uid, e);
    }
    return e;
  }

  /** 흙 캐는 곳의 칸 표를 미리 (불러오기 화면 뒤에서 — 첫 틱이 길어지지 않게) */
  prepare() { for (const b of this.state.buildings) { const g = gatherOf(Registry.building(b.defId)); if (g?.node === 'soil' && b.status === 'complete') this.cellsOf(b, g); } }

  /** 칸에 남은 흙 */
  soilLeft(b: BuildingState, k: number) {
    return b.dig?.[k]?.[0] ?? CLAY.perCell;
  }

  /** 구역 안 남은 흙 (패널) */
  soilInfo(b: BuildingState, g: GatherRole): { cells: number; left: number; bad: number; dug: number } {
    const e = this.cellsOf(b, g);
    let left = 0, cells = 0, dug = 0;
    for (const k of e.ok) { const l = this.soilLeft(b, k); left += l; if (l > 0) cells++; if (l < CLAY.perCell) dug++; }
    return { cells, left, bad: e.bad.length, dug };
  }

  private soilClaim(b: BuildingState, k: number, me: UnitStateData) {
    for (const o of this.state.units) if (o !== me && o.role === 'gather' && o.home === b.uid && o.target === k && o.state !== 'toHome' && o.state !== 'unload' && o.state !== 'wait') return true;
    return false;
  }

  /** 다음에 팔 칸: 파던 칸 먼저 (구덩이가 한 곳에서 넓어진다), 그다음 헛간에서 가까운 칸 */
  private pickCell(u: UnitStateData, b: BuildingState, g: GatherRole): number | undefined {
    const t = this.terrain!;
    let best: number | undefined, bs = Infinity;
    for (const k of this.cellsOf(b, g).ok) {
      const left = this.soilLeft(b, k);
      if (left <= 1e-6 || this.soilClaim(b, k, u)) continue;
      const [x, z] = t.vertexPos(k);
      if (!reachable(u, x, z)) continue;
      const s = Math.hypot(x - b.x, z - b.z) * 0.6 + Math.hypot(x - u.x, z - u.z) * 0.4 - (left < CLAY.perCell ? 6 : 0);
      if (s < bs) { bs = s; best = k; }
    }
    return best;
  }

  /** 칸 앞 설 자리 (헛간 쪽에서 칸을 바라본다) */
  private cellSpot(b: BuildingState, k: number, u: UnitStateData) {
    const [x, z] = this.terrain!.vertexPos(k);
    let a = Math.atan2(b.z - z, b.x - x) + ((u.id % 3) - 1) * 0.5;
    if (Math.hypot(b.x - x, b.z - z) < 0.5) a = 0;
    return { x: x + Math.cos(a) * CLAY.standOff, z: z + Math.sin(a) * CLAY.standOff, fx: x, fz: z };
  }

  /** 칸을 판 만큼 지형을 낮추고 흙빛을 드러낸다 (dug = 지금까지 판 흙) */
  private digCell(k: number, dug: number, expose: number) {
    const t = this.terrain;
    if (!t) return;
    const depth = Math.min(CLAY.maxDepth, (dug / CLAY.perCell) * CLAY.maxDepth);
    if (Math.abs(depth - t.dugAt(k)) < 1e-3 && t.soilAt(k) >= expose) return;
    t.setDug(k, depth);
    t.setSoil(k, Math.max(t.soilAt(k), expose));
    this.markDirty(k);
  }

  /** 바뀐 칸을 16m 칸끼리 모은다 (한 상자로 합치면 멀리 떨어진 흙채취장 사이 땅까지 다시 셈한다) · look = 흙빛만 바뀜 */
  private markDirty(k: number, look = false) {
    const [x, z] = this.terrain!.vertexPos(k), key = Math.floor(x / 16) * 65536 + Math.floor(z / 16), d = this.dirty.get(key);
    if (!d) this.dirty.set(key, { x0: x - 2, z0: z - 2, x1: x + 2, z1: z + 2, look });
    else { d.x0 = Math.min(d.x0, x - 2); d.z0 = Math.min(d.z0, z - 2); d.x1 = Math.max(d.x1, x + 2); d.z1 = Math.max(d.z1, z + 2); d.look &&= look; }
  }

  /** 모은 지형 갱신 내보내기 + 풀이 다시 자람 (보기만) */
  private soilTick(dt: number) {
    this.flushT += dt;
    if (this.dirty.size && this.flushT >= CLAY.flushEvery) {
      const l = [...this.dirty.values()];
      this.dirty.clear();
      this.flushT = 0;
      for (const d of l) this.bus.emit('terrain:changed', d);
    }
    this.regrowT += dt;
    if (this.regrowT < 2 || !this.terrain) return;
    this.regrowT = 0;
    const t = this.terrain, now = this.state.time;
    for (const b of this.state.buildings) {
      if (!b.dig) continue;
      for (const key in b.dig) {
        const k = +key, e = b.dig[k];
        const since = now - (e[2] ?? now);
        // 흙이 다시 차는 규칙 (기본 끔)
        if (CLAY.regrowClay && e[0] <= 0 && since > CLAY.regrowClayDays) { delete b.dig[k]; t.setDug(k, 0); t.setSoil(k, 0); this.markDirty(k); continue; }
        const want = Math.max(0, 1 - since / CLAY.regrowDays);
        if (Math.abs(want - t.soilAt(k)) > 0.04) { t.setSoil(k, want); this.markDirty(k, true); }
      }
    }
  }

  /** 불러온 뒤: 판 자리를 지형에 다시 (먼저 terrain.clearDug) */
  applyDig() {
    const t = this.terrain;
    if (!t) return;
    const now = this.state.time;
    for (const b of this.state.buildings) {
      if (!b.dig) continue;
      for (const key in b.dig) {
        const k = +key, e = b.dig[k];
        t.setDug(k, Math.min(CLAY.maxDepth, ((CLAY.perCell - e[0]) / CLAY.perCell) * CLAY.maxDepth));
        t.setSoil(k, Math.max(0, 1 - (now - (e[2] ?? now)) / CLAY.regrowDays));
        this.markDirty(k);
      }
    }
    this.flushT = CLAY.flushEvery;
  }

  private soil(u: UnitStateData, b: BuildingState, g: GatherRole, dt: number) {
    const home = doorPoint(b);
    const eff = this.effOf(u, b) * this.rate(g, b.uid);
    if (!this.terrain) { this.waitAt(u, home, dt, 'noNode'); return; }
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { if (!this.tryUnload(u, b, g)) this.waitAt(u, home, dt, 'full'); return; }
        if (!this.room(b, g, this.carry(g, u))) { if (u.hold) { this.toolAct(u, 'holster'); return; } this.waitAt(u, home, dt, 'full'); return; }
        const k = this.pickCell(u, b, g);
        if (k === undefined) { if (u.hold) { this.toolAct(u, 'holster'); return; } this.waitAt(u, home, dt, 'noNode'); return; }
        u.target = k; u.state = 'toNode'; u.action = 'shovel'; u.waitReason = undefined;
        return;
      }
      case 'toNode': {
        const k = u.target;
        if (k === undefined || this.soilLeft(b, k) <= 1e-6) { this.drop(u); return; }
        const s = this.cellSpot(b, k, u);
        u.fx = s.fx; u.fz = s.fz;
        if (!walk(u, s.x, s.z, dt)) { if (stranded(u)) this.drop(u); return; }
        if (!u.hold) { this.toolAct(u, 'draw', 'shovel'); return; }
        this.beginWork(u, 'shovel');
        return;
      }
      case 'work': {
        const k = u.target;
        if (u.action === 'draw' || u.action === 'holster') {
          u.timer += dt;
          if (u.timer < FOREST.draw) return;
          u.hold = u.action === 'draw';
          const next = (u.task ?? '') as Act | '';
          u.task = undefined;
          if (next === 'shovel' && k !== undefined) { this.beginWork(u, 'shovel'); return; }
          if (next === 'pick' && u.carry) { startAct(u, 'load', 'clay', u.carry.amt, true); return; }
          u.state = 'idle';
          return;
        }
        if (k === undefined) { this.drop(u); return; }
        if (u.action === 'shovel') {
          const left = this.soilLeft(b, k);
          const amt = Math.min(this.carry(g, u), left);
          if (amt <= 1e-6) { this.drop(u); return; }
          u.timer += dt * eff;
          const f = Math.min(1, u.timer / (CLAY.digWork * (amt / Math.max(1, this.carry(g, u))) + 0.5));
          // 파는 동안 조금씩 꺼진다
          this.digCell(k, CLAY.perCell - left + amt * f, Math.min(1, 0.3 + f));
          if (f < 1) return;
          // 다 팠다: 칸 기록, 삽을 메고 흙을 담는다
          b.dig = b.dig ?? {};
          b.dig[k] = [Math.max(0, left - amt), b.dig[k]?.[1] ?? 0, this.state.time];
          b.dig[k][1] = this.terrain.dugAt(k);
          u.carry = { res: 'clay', amt };
          this.toolAct(u, 'holster', 'pick');
          return;
        }
        this.drop(u);
        return;
      }
      case 'load': {
        if (!stepAct(u, dt)) return;
        u.target = undefined; u.action = undefined;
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

  // ── 사냥 ───────────────────────────

  /** 사냥 구역(원)과 겹치는 짐승 서식 구역 (없으면 maxTravel 안 가장 가까운 구역) — 잡을 짐승이 있는 것만 */
  huntZones(b: BuildingState, g: GatherRole): HabitatZone[] {
    const eco = this.eco;
    if (!eco) return [];
    const { cx, cz, r } = this.area(b, g);
    const live = eco.zones.filter((z) => z.kind === 'land' && Object.keys(z.pop).some((sp) => this.huntable(z, sp)));
    const inArea = live.filter((z) => pointInPoly(cx, cz, z.poly) || Math.hypot(z.cx - cx, z.cz - cz) < r + Math.sqrt(z.area / Math.PI) * 0.8);
    if (inArea.length) return inArea;
    const near = live.filter((z) => Math.hypot(z.cx - b.x, z.cz - b.z) < HUNT.maxTravel).sort((p, q) => Math.hypot(p.cx - cx, p.cz - cz) - Math.hypot(q.cx - cx, q.cz - cz));
    return near.slice(0, 1);
  }

  private huntable(z: HabitatZone, sp: string) {
    return !!this.eco?.canTake(z, sp) && z.pop[sp].n >= 1 + HUNT.spare;
  }

  /** 다음에 갈 구역: 사냥꾼이 덜 몰린 가까운 구역 */
  private pickZone(u: UnitStateData, b: BuildingState, g: GatherRole): HabitatZone | undefined {
    const zs = this.huntZones(b, g);
    let best: HabitatZone | undefined, bs = Infinity;
    for (const z of zs) {
      if (!reachable(u, z.cx, z.cz)) continue;
      const crowd = this.state.units.filter((o) => o !== u && o.role === 'gather' && o.home === b.uid && o.target === z.id).length;
      const s = Math.hypot(z.cx - b.x, z.cz - b.z) + crowd * 40 + simRandom() * 10;
      if (s < bs) { bs = s; best = z; }
    }
    return best;
  }

  /** 구역 가장자리 안쪽, 사냥꾼에게 가까운 들어갈 자리 */
  private zoneEntry(z: HabitatZone, x: number, zz: number): [number, number] | null {
    const t = this.terrain;
    const vs = [...z.poly].sort((p, q) => Math.hypot(p[0] - x, p[1] - zz) - Math.hypot(q[0] - x, q[1] - zz)).slice(0, 4);
    const pick = vs[Math.floor(simRandom() * vs.length)];
    for (const f of [0.15, 0.25, 0.35, 0.5, 0.7]) {
      const px = pick[0] + (z.cx - pick[0]) * f, pz = pick[1] + (z.cz - pick[1]) * f;
      if (pointInPoly(px, pz, z.poly) && !(t?.isWater(px, pz))) return [px, pz];
    }
    return [z.cx, z.cz];
  }

  /** 종 고르기: 잡을 수 있는 종 중 개체 수에 비례 */
  private pickSpecies(z: HabitatZone): string | undefined {
    const list = Object.keys(z.pop).filter((sp) => this.huntable(z, sp));
    const sum = list.reduce((a, sp) => a + z.pop[sp].n, 0);
    let r = simRandom() * sum;
    for (const sp of list) { r -= z.pop[sp].n; if (r <= 0) return sp; }
    return list[0];
  }

  /** 맞힐 확률 */
  hitChance(u: UnitStateData, b: BuildingState, sp: string) {
    const H = HUNT.hit;
    const p = H.base * (1 - speciesOf(sp).difficulty * H.diffWeight) * this.effOf(u, b) * this.faction.apply('hunt.hit', 1);
    return Math.max(H.min, Math.min(H.max, p));
  }

  private hunt(u: UnitStateData, b: BuildingState, g: GatherRole, dt: number) {
    const home = doorPoint(b);
    const eco = this.eco, view = this.game;
    if (!eco || !view) { this.waitAt(u, home, dt, 'noNode'); return; }
    const eff = this.effOf(u, b);
    const z = u.target !== undefined ? eco.zone(u.target) : undefined;
    const tg = view.target(u.id);
    // 사냥감을 잃었으면 (불러오기·구역 없어짐) 다시 찾는다
    const lost = () => { view.remove(u.id, true); u.state = 'toNode'; u.action = 'search'; u.timer = 0; };
    switch (u.state) {
      case 'idle':
      case 'wait': {
        view.remove(u.id, true);
        if (u.carry) { if (!this.tryUnload(u, b, g)) this.waitAt(u, home, dt, 'full'); return; }
        if (!this.room(b, g, 2)) { if (u.hold) { this.toolAct(u, 'holster'); return; } this.waitAt(u, home, dt, 'full'); return; }
        const nz = this.pickZone(u, b, g);
        if (!nz) { if (u.hold) { this.toolAct(u, 'holster'); return; } this.waitAt(u, home, dt, 'noNode'); return; }
        const e = this.zoneEntry(nz, u.x, u.z);
        if (!e) { this.waitAt(u, home, dt, 'noNode'); return; }
        u.target = nz.id; u.tx = e[0]; u.tz = e[1];
        u.state = 'toNode'; u.action = 'search'; u.waitReason = undefined; u.timer = 0;
        return;
      }
      case 'toNode': {
        if (!z) { this.drop(u); return; }
        if (u.tx === undefined || u.tz === undefined) { const e = this.zoneEntry(z, u.x, u.z); if (!e) { this.drop(u); return; } u.tx = e[0]; u.tz = e[1]; }
        u.fx = z.cx; u.fz = z.cz;
        if (!walk(u, u.tx, u.tz, dt)) { if (stranded(u)) this.drop(u); return; }
        u.tx = u.tz = undefined;
        // 멈춰 둘러본다
        u.state = 'work'; u.action = 'search'; u.timer = 0;
        u.dur = HUNT.search[0] + simRandom() * (HUNT.search[1] - HUNT.search[0]);
        return;
      }
      case 'work': {
        if (!z && u.action !== 'dress') { view.remove(u.id, true); this.drop(u); return; }
        switch (u.action as Act) {
          case 'draw': case 'holster': {
            u.timer += dt;
            if (u.timer < FOREST.draw) return;
            u.hold = u.action === 'draw';
            const next = (u.task ?? '') as Act | '';
            u.task = undefined;
            if (next === 'stalk') { if (!tg) { lost(); return; } u.action = 'stalk'; u.timer = 0; return; }
            if (next === 'dress') { u.action = 'dress'; u.timer = 0; return; }
            u.state = 'idle';
            return;
          }
          case 'search': {
            u.timer += dt;
            if (u.timer < (u.dur ?? 4)) return;
            const sp = z ? this.pickSpecies(z) : undefined;
            if (!z || !sp) { this.drop(u); return; }
            const t = view.spawn(u.id, z.id, sp, u.x, u.z);
            if (!t) {
              // 자리가 없다: 구역 안쪽으로 몇 걸음 더
              const e = this.zoneEntry(z, z.cx, z.cz);
              if (e) { u.state = 'toNode'; u.tx = (u.x + e[0]) / 2; u.tz = (u.z + e[1]) / 2; }
              else this.drop(u);
              return;
            }
            u.action = 'spot'; u.timer = 0;
            return;
          }
          case 'spot': {
            if (!tg) { lost(); return; }
            u.fx = tg.x; u.fz = tg.z;
            u.timer += dt;
            if (u.timer < HUNT.spot) return;
            tg.alert = true;
            u.dur = HUNT.shootDist[0] + simRandom() * (HUNT.shootDist[1] - HUNT.shootDist[0]);
            if (!u.hold) { this.toolAct(u, 'draw', 'stalk'); return; }
            u.action = 'stalk'; u.timer = 0;
            return;
          }
          case 'stalk': {
            if (!tg || tg.mode === 'flee') { lost(); return; }
            u.fx = tg.x; u.fz = tg.z;
            const d = Math.hypot(tg.x - u.x, tg.z - u.z);
            u.timer += dt;
            if (d > (u.dur ?? 9) && u.timer < 25) { stepTo(u, tg.x, tg.z, HUNT.stalkSpeed * dt); return; }
            u.action = 'aim'; u.timer = 0;
            return;
          }
          case 'aim': {
            if (!tg || tg.mode === 'flee') { lost(); return; }
            u.fx = tg.x; u.fz = tg.z;
            u.timer += dt;
            if (u.timer < HUNT.aim) return;
            // 쏜다: 맞을지 미리 정하고 화살이 닿을 때 결과
            const hit = simRandom() < this.hitChance(u, b, tg.sp);
            const dist = Math.hypot(tg.x - u.x, tg.z - u.z);
            view.shoot(u, tg, hit);
            u.action = 'shoot'; u.timer = 0; u.spot = hit ? 1 : 0; u.dur = dist / HUNT.arrowSpeed;
            return;
          }
          case 'shoot': {
            u.timer += dt;
            const arrived = u.timer >= (u.dur ?? 0.4);
            if (arrived && (u.spot === 0 || u.spot === 1)) {
              if (!tg) { u.spot = -1; }
              else if (u.spot === 1 && eco.take(tg.zone, tg.sp, 1) > 0) { view.hit(u.id); u.spot = 2; }
              else { view.miss(u.id, u.x, u.z); u.spot = -1; }
            }
            if (u.timer < (u.dur ?? 0.4) + HUNT.release) return;
            if (u.spot === 2) {
              // 쓰러진 짐승에게 다가가 손질 (활은 등에)
              u.spot = undefined;
              u.state = 'toNode';
              const at = view.bodyAt(u.id);
              if (!at) { lost(); return; }
              u.action = 'dress';
              this.toolAct(u, 'holster', 'dress');
              return;
            }
            u.spot = undefined;
            u.action = 'regroup'; u.timer = 0; u.dur = HUNT.regroup[0] + simRandom() * (HUNT.regroup[1] - HUNT.regroup[0]);
            return;
          }
          case 'regroup': {
            u.timer += dt;
            if (u.timer < (u.dur ?? 4)) return;
            // 같은 구역에서 다시 찾는다 (잡을 짐승이 없으면 다른 구역)
            if (!z || !Object.keys(z.pop).some((sp) => this.huntable(z, sp))) { this.drop(u); return; }
            u.action = 'search'; u.timer = 0; u.dur = HUNT.search[0] + simRandom() * (HUNT.search[1] - HUNT.search[0]);
            return;
          }
          case 'dress': {
            const at = view.bodyAt(u.id);
            if (at) {
              u.fx = at[0]; u.fz = at[1];
              // 누운 짐승 옆으로 다가가 쪼그려 앉는다
              const d = Math.hypot(at[0] - u.x, at[1] - u.z);
              if (d > 1.1 && u.timer === 0) { stepTo(u, at[0], at[1], 1.2 * dt); if (d > 1.1) return; }
            }
            u.timer += dt * eff;
            if (u.timer < HUNT.dress) return;
            const sp = tg?.sp ?? 'roe';
            const amt = Math.min(this.carry(g, u), speciesOf(sp).yield * eco.yieldMul() * this.faction.apply('yield.meat', 1));
            view.remove(u.id);
            u.carry = { res: 'meat', amt: Math.max(0.5, Math.round(amt * 10) / 10) };
            u.hide = (u.hide ?? 0) + (speciesOf(sp).hide ?? 0) * this.faction.apply('yield.hide', 1);
            startAct(u, 'load', 'meat', u.carry.amt, true, 'jige');
            return;
          }
          default:
            this.drop(u);
        }
        return;
      }
      case 'load': {
        if (!stepAct(u, dt)) return;
        u.target = undefined; u.action = undefined;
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

  // ── 낚시 ───────────────────────────

  /** 낚시 구간: 고른 구간(b.fishZone) 또는 부두 끝이 닿는 강 구간 (없으면 가장 가까운 물 구역) */
  fishZone(b: BuildingState): HabitatZone | undefined {
    const eco = this.eco;
    if (!eco) return undefined;
    const pick = b.fishZone !== undefined ? eco.zone(b.fishZone) : undefined;
    if (pick && pick.kind === 'water') return pick;
    return this.homeZone(b);
  }

  /** 부두 끝이 닿는 강 구간 */
  homeZone(b: BuildingState): HabitatZone | undefined {
    const eco = this.eco, d = this.dockOf(b);
    if (!eco) return undefined;
    const ws = eco.zones.filter((z) => z.kind === 'water');
    const x = d ? d.ex : b.x, z = d ? d.ez : b.z;
    return ws.find((w) => pointInPoly(x, z, w.poly)) ?? [...ws].sort((p, q) => Math.hypot(p.cx - x, p.cz - z) - Math.hypot(q.cx - x, q.cz - z))[0];
  }

  /** 고를 수 있는 구간: 기본 구간과 위·아래 이웃 구간 */
  fishChoices(b: BuildingState): HabitatZone[] {
    const eco = this.eco, h = this.homeZone(b);
    if (!eco || !h) return [];
    return eco.zones.filter((z) => z.kind === 'water' && z.seg !== undefined && h.seg !== undefined && Math.abs(z.seg - h.seg) <= 1).sort((p, q) => (p.seg ?? 0) - (q.seg ?? 0));
  }

  private fishable(z: HabitatZone) {
    return Object.keys(z.pop).some((sp) => !!this.eco?.canTake(z, sp));
  }

  /** 걸릴 확률 (종 catchChance × 철 배율 × 노동 효율 × 수정자 fish.catch) */
  catchChance(u: UnitStateData, b: BuildingState, sp: string) {
    const s = speciesOf(sp);
    const p = (s.catchChance ?? 0.5) * (this.eco?.catchMul() ?? 1) * this.effOf(u, b) * this.faction.apply('fish.catch', 1);
    return Math.max(FISH.hit.min, Math.min(FISH.hit.max, p));
  }

  /** 찌 던질 자리: 자리 앞 물 위 (뭍이면 가까이 당긴다) */
  private newCast(u: UnitStateData, d: Dock) {
    const sp = d.spots[u.spot ?? 0];
    const t = this.terrain;
    const a = sp.heading + (simRandom() - 0.5) * 0.6;
    let r = FISH.cast.dist[0] + simRandom() * (FISH.cast.dist[1] - FISH.cast.dist[0]);
    let x = sp.x + Math.sin(a) * r, z = sp.z + Math.cos(a) * r;
    while (r > 1.5 && t && !t.isWater(x, z)) { r -= 0.5; x = sp.x + Math.sin(a) * r; z = sp.z + Math.cos(a) * r; }
    u.fx = x; u.fz = z;
    u.state = 'work'; u.action = 'cast'; u.timer = 0; u.dur = FISH.cast.dur;
  }

  private fish(u: UnitStateData, b: BuildingState, g: GatherRole, dt: number) {
    const home = doorPoint(b);
    const eco = this.eco, d = this.dockOf(b);
    if (!eco || !d) { this.waitAt(u, home, dt, 'noNode'); return; }
    const eff = this.effOf(u, b);
    const zone = this.fishZone(b);
    const sp = u.spot !== undefined ? d.spots[u.spot] : undefined;
    const root: [number, number] = [d.sx + d.nx * 0.3, d.sz + d.nz * 0.3];
    const c = (u.creel ??= { n: 0, amt: 0 });
    // 자리를 떠나 집으로: 다래끼를 짐으로 (남자 지게·여자 광주리)
    const leave = () => {
      if (c.amt > 0) u.carry = { res: 'fish', amt: Math.round(c.amt * 10) / 10 };
      c.n = 0; c.amt = 0; c.sp = undefined;
      u.target = undefined; u.action = undefined; u.spot = undefined;
      u.state = 'toHome';
    };
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (c.amt > 0) { leave(); return; }
        if (u.carry) { if (!this.tryUnload(u, b, g)) this.waitAt(u, home, dt, 'full'); return; }
        if (!this.room(b, g, 1)) { this.waitAt(u, home, dt, 'full'); return; }
        if (!zone || !this.fishable(zone)) { this.waitAt(u, home, dt, 'noNode'); return; }
        // 빈 낚시 자리 (같은 낚시터 사람이 잡지 않은 곳)
        const used = new Set(this.state.units.filter((o) => o !== u && o.role === 'gather' && o.home === b.uid && o.spot !== undefined).map((o) => o.spot!));
        const free = d.spots.map((_, i) => i).filter((i) => !used.has(i));
        if (!free.length) { this.waitAt(u, home, dt, 'noNode'); return; }
        u.spot = free[0];
        u.target = zone.id;
        u.state = 'toNode'; u.action = undefined; u.waitReason = undefined; u.timer = 0;
        c.deck = false;
        return;
      }
      case 'toNode': {
        if (!sp) { this.drop(u); return; }
        if (sp.onDock) {
          // 부두 뿌리까지 걸어간 뒤 널빤지를 따라 곧장
          if (!c.deck) { if (!walk(u, root[0], root[1], dt)) return; c.deck = true; }
          const dd = Math.hypot(sp.x - u.x, sp.z - u.z);
          stepTo(u, sp.x, sp.z, 1.1 * dt);
          if (dd > 1.1 * dt) return;
        } else if (!walk(u, sp.x, sp.z, dt)) return;
        u.x = sp.x; u.z = sp.z;
        u.fx = sp.x + Math.sin(sp.heading) * 6; u.fz = sp.z + Math.cos(sp.heading) * 6;
        u.state = 'work'; u.action = 'settle'; u.timer = 0; u.dur = FISH.settle;
        return;
      }
      case 'work': {
        if (!sp) { this.drop(u); return; }
        u.timer += dt;
        switch (u.action as Act) {
          case 'settle':
            if (u.timer >= FISH.settle) this.newCast(u, d);
            return;
          case 'cast': {
            if (u.timer < FISH.cast.dur) return;
            // 기다림: 구간 개체 수 비율이 높을수록 짧다
            let ratio = 0;
            if (zone) { let n = 0, cap = 0; for (const p of Object.values(zone.pop)) if (p.extinctAt === undefined) { n += p.n; cap += p.cap; } ratio = cap > 0 ? n / cap : 0; }
            const w = FISH.wait[0] + simRandom() * (FISH.wait[1] - FISH.wait[0]);
            u.action = 'wait'; u.timer = 0;
            u.dur = w * (1 + FISH.waitSlow * (1 - ratio)) * this.faction.apply('fish.wait', 1) / Math.max(0.3, eff);
            return;
          }
          case 'wait': {
            if (u.timer < (u.dur ?? 10)) return;
            if (!zone || !this.fishable(zone)) { leave(); return; }
            u.action = 'bite'; u.timer = 0;
            return;
          }
          case 'bite': {
            if (u.timer < FISH.bite) return;
            // 챔질: 종을 개체 수에 비례해 고르고 확률로 걸린다 (걸릴 때만 구간 수가 준다)
            c.sp = undefined;
            if (zone) {
              const list = Object.keys(zone.pop).filter((s) => eco.canTake(zone, s));
              const sum = list.reduce((a, s) => a + zone.pop[s].n, 0);
              let r = simRandom() * sum, pick = list[0];
              for (const s of list) { r -= zone.pop[s].n; if (r <= 0) { pick = s; break; } }
              if (pick && simRandom() < this.catchChance(u, b, pick) && eco.take(zone.id, pick, 1) > 0) c.sp = pick;
            }
            u.action = 'hook'; u.timer = 0;
            return;
          }
          case 'hook':
            if (u.timer < FISH.hook) return;
            u.action = c.sp ? 'land' : 'droop'; u.timer = 0;
            return;
          case 'land': {
            if (u.timer < FISH.land) return;
            const s = c.sp ? speciesOf(c.sp) : undefined;
            c.n++;
            c.amt += (s?.yield ?? 1) * this.faction.apply('yield.fish', 1) * this.efficiency(b.uid);
            c.sp = undefined;
            if (c.n >= FISH.creel || c.amt >= this.carry(g, u)) { u.action = 'rise'; u.timer = 0; u.state = 'toHome'; leave(); return; }
            this.newCast(u, d);
            return;
          }
          case 'droop':
            if (u.timer < FISH.droop) return;
            this.newCast(u, d);
            return;
          default:
            this.newCast(u, d);
        }
        return;
      }
      case 'toHome': {
        // 부두 위면 뿌리까지 널빤지를 따라 먼저
        if (onDeck(d, u.x, u.z, 0.4) && Math.hypot(root[0] - u.x, root[1] - u.z) > 0.2) { stepTo(u, root[0], root[1], 1.1 * dt); return; }
        if (!u.carry) { u.state = 'idle'; return; }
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

  // ── 광산 ───────────────────────────

  /**
   * 광부 한 사람 (data/mine · data/ores): 곡괭이를 꺼내 들고 빈 바지게를 진 채 갱구로 → 어둠 속으로 걸어 들어가 사라진다
   * → 안에서 mineTime 동안 (가끔 갱구에서 먼지) → 광석을 지고 걸어 나온다 → 광석 더미에 내린다 → 가끔 선별대에 들른다 (꾸밈).
   * 광맥이 다하면 멈추고, 더미가 가득 차면 마당에서 기다린다 (운반 일꾼이 창고로 나른다).
   */
  private ore(u: UnitStateData, b: BuildingState, g: GatherRole, dt: number) {
    const S = mineSpots();
    const W = (p: [number, number]) => localToWorld(p[0], p[1], b.x, b.z, b.rot);
    const v = b.mine ? this.state.vein(b.mine.vein) : undefined;
    const oreId = (ORES[b.variantId as OreId] ? b.variantId : 'copper') as OreId;
    const ore = ORES[oreId];
    const eff = this.effOf(u, b) * this.rate(g, b.uid);
    const mouth = W(S.mouth), inside = W(S.inside);
    const idleAt = (why: 'full' | 'noNode') => {
      if (u.hold) { this.toolAct(u, 'holster'); return; }
      const p = W(S.wait(u.id % 5));
      u.state = 'wait'; u.waitReason = why; u.target = undefined; u.spot = undefined; u.action = undefined;
      walk(u, p[0], p[1], dt);
    };
    // 예전 상태로 갱도 밖에 남은 어둠 표시 정리
    if (u.tunnel !== undefined && !(u.state === 'work' && (u.action === 'enter' || u.action === 'delve' || u.action === 'exit'))) u.tunnel = undefined;
    switch (u.state) {
      case 'idle':
      case 'wait': {
        if (u.carry) { u.state = 'toHome'; return; }
        if (!v || v.left <= 1e-6) { idleAt('noNode'); return; }
        if (!this.room(b, g, this.carry(g, u, oreId))) { idleAt('full'); return; }
        u.state = 'toNode'; u.action = 'mine'; u.waitReason = undefined;
        return;
      }
      case 'toNode': {
        if (u.action === 'sort') {
          const t = W(S.table), at = W(S.tableAt);
          u.fx = at[0]; u.fz = at[1];
          if (!walk(u, t[0], t[1], dt)) return;
          // 쪼그려 주섬주섬 / 서서 두드리기 (꾸밈)
          const squat = simRandom() < 0.5;
          this.beginWork(u, squat ? 'pick' : 'sort');
          u.dur = MINE.sort.time[0] + simRandom() * (MINE.sort.time[1] - MINE.sort.time[0]);
          return;
        }
        u.fx = inside[0]; u.fz = inside[1];
        if (!walk(u, mouth[0], mouth[1], dt)) return;
        if (!u.hold) { this.toolAct(u, 'draw', 'enter'); return; }
        this.beginWork(u, 'enter');
        return;
      }
      case 'work': {
        if (u.action === 'draw' || u.action === 'holster') {
          u.timer += dt;
          if (u.timer < FOREST.draw) return;
          u.hold = u.action === 'draw';
          const next = (u.task ?? '') as Act | '';
          u.task = undefined;
          if (next === 'enter') { this.beginWork(u, 'enter'); return; }
          u.state = 'idle';
          return;
        }
        if (u.action === 'enter') {
          // 갱구에서 안쪽 끝까지 곧장 걸으며 어둠 속으로
          u.fx = inside[0]; u.fz = inside[1];
          stepTo(u, inside[0], inside[1], MINE.tunnelSpeed * dt);
          const d = Math.hypot(inside[0] - u.x, inside[1] - u.z);
          u.tunnel = Math.max(0, Math.min(1, 1 - d / MINE.tunnelWalk));
          if (d > 1e-3) return;
          u.tunnel = 1;
          u.action = 'delve'; u.timer = 0; u.dur = ore.mineTime * (1 - MINE.timeJitter + simRandom() * MINE.timeJitter * 2); u.spot = MINE.dust[0] + simRandom() * (MINE.dust[1] - MINE.dust[0]);
          return;
        }
        if (u.action === 'delve') {
          u.tunnel = 1;
          if (!v || v.left <= 1e-6) { u.action = 'exit'; return; }
          u.timer += dt * eff;
          // 가끔 갱구에서 먼지
          u.spot = (u.spot ?? 4) - dt;
          if (u.spot <= 0) { this.mineDust(b); u.spot = MINE.dust[0] + simRandom() * (MINE.dust[1] - MINE.dust[0]); }
          if (u.timer < (u.dur ?? ore.mineTime)) return;
          const amt = Math.min(this.carry(g, u, oreId), v.left);
          v.left = Math.max(0, v.left - amt);
          if (v.left < 1e-6) v.left = 0;
          // 곡괭이는 메고 (안에서) 광석을 지고 나온다
          u.hold = false;
          u.carry = { res: g.output, amt };
          u.action = 'exit'; u.timer = 0; u.spot = undefined;
          return;
        }
        if (u.action === 'exit') {
          u.fx = mouth[0] + (mouth[0] - inside[0]) * 3; u.fz = mouth[1] + (mouth[1] - inside[1]) * 3;
          stepTo(u, mouth[0], mouth[1], MINE.tunnelSpeed * dt);
          const d = Math.hypot(mouth[0] - u.x, mouth[1] - u.z);
          u.tunnel = Math.max(0, Math.min(1, d / MINE.tunnelWalk));
          if (d > 1e-3) return;
          u.tunnel = undefined;
          u.action = undefined;
          if (u.hold) u.hold = false;
          u.state = u.carry ? 'toHome' : 'idle';
          return;
        }
        if (u.action === 'pick' || u.action === 'sort') {
          u.timer += dt;
          if (u.timer < (u.dur ?? 4)) return;
          this.drop(u);
          return;
        }
        this.drop(u);
        return;
      }
      case 'toHome': {
        if (!u.carry) { u.state = 'idle'; return; }
        const dp = W(S.dump), hp = W(S.heap);
        u.fx = hp[0]; u.fz = hp[1];
        if (!walk(u, dp[0], dp[1], dt)) return;
        if (!this.tryUnload(u, b, g)) idleAt('full');
        return;
      }
      case 'unload': {
        if (!stepAct(u, dt)) return;
        const had = u.carry?.amt ?? 0;
        this.deposit(u, b, g);
        const put = had - (u.carry?.amt ?? 0);
        if (put > 0 && b.mine) {
          // 최근 하루 채광량 (패널)
          const day = Math.floor(this.state.time);
          const rec = b.mine.day;
          if (!rec || rec[0] !== day) { b.mine.last = rec && rec[0] === day - 1 ? rec[1] : rec ? 0 : b.mine.last; b.mine.day = [day, put]; }
          else rec[1] += put;
        }
        if (u.carry) { u.state = 'wait'; u.waitReason = 'full'; return; }
        // 가끔 선별대에 들른다 (꾸밈)
        if (simRandom() < MINE.sort.chance) { u.state = 'toNode'; u.action = 'sort'; return; }
        u.state = 'idle';
        return;
      }
      default:
        u.state = 'idle';
    }
  }

  // ── 공통 ───────────────────────────

  /** 헛간에 자리가 있으면 내리기 시작 (들어갈 만큼만) */
  private tryUnload(u: UnitStateData, b: BuildingState, g: GatherRole): boolean {
    if (!u.carry) return false;
    const put = Math.min(u.carry.amt, g.buffer.capacity - this.bufferAmt(b, g));
    if (put <= 1e-6) return false;
    if (g.node === 'soil') startAct(u, 'unload', u.carry.res, put, true);
    else if (g.node === 'game') startAct(u, 'unload', u.carry.res, put, true, 'jige');
    else if (g.node === 'fish') startAct(u, 'unload', u.carry.res, put, true);
    else startAct(u, 'unload', u.carry.res, put, true, 'jige');
    u.waitReason = undefined;
    return true;
  }

  private deposit(u: UnitStateData, b: BuildingState, g: GatherRole) {
    if (!u.carry) return;
    const res = g.buffer.resource;
    const have = b.buffer?.[res] ?? 0;
    const put = Math.min(u.carry.amt, g.buffer.capacity - have);
    // 생산: 임시 저장에 새로 쌓인다 (장부 +)
    if (put > 0) this.produce(b, res, put);
    // 부산물 (사냥막 가죽): 자리가 있는 만큼 같이 쌓는다 (넘치면 버린다)
    const bp = g.buffer.byproduct;
    if (bp && u.hide) {
      const h = Math.min(u.hide, bp.capacity - (b.buffer?.[bp.resource] ?? 0));
      if (h > 1e-6) this.produce(b, bp.resource, h);
      u.hide = undefined;
    }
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

/** 사냥감 그리기 (render/AnimalRenderer — main이 잇는다) */
export interface HuntView {
  target(hunter: number): { zone: number; sp: string; x: number; z: number; mode: string; alert: boolean } | undefined;
  spawn(hunter: number, zone: number, sp: string, hx: number, hz: number): { x: number; z: number } | null;
  hit(hunter: number): void;
  miss(hunter: number, hx: number, hz: number): void;
  remove(hunter: number, now?: boolean): void;
  bodyAt(hunter: number): [number, number] | undefined;
  shoot(u: UnitStateData, target: { x: number; z: number; sp: string }, hit: boolean): void;
}

function n0Fall(n: ResourceNode, u: UnitStateData, g: GatherSystem) { g.planFall(n, u); }

/** 짧은 직선 걸음 (물러서기) */
function stepTo(u: UnitStateData, tx: number, tz: number, step: number) {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return; }
  u.x += (dx / d) * step; u.z += (dz / d) * step;
}
