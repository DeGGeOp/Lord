import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { ECONOMY } from '../data/economy';
import { CROSSINGS } from '../data/crossings';
import { MOVEMENT } from '../data/movement';
import type { TravelMode } from '../data/roads';
import { vehicle } from '../data/vehicles';
import type { UnitStateData } from '../entities/Unit';
import { speedMult, type Pathfinder, type Pt, type Search } from './Pathfinder';
import type { RoadNetwork } from './RoadNetwork';
import type { ColliderSystem } from './ColliderSystem';

interface PathState { gx: number; gz: number; pts: Pt[]; i: number; ver: number; stale: boolean; sx?: number; sz?: number; st?: number; shut?: boolean; /** 깊은 물에 막혀 물가까지만 가는 길 · 물가에 선 시간 (초) */ bank?: boolean; wait?: number; /** 비켜 섰다가 다시 간다 */ aside?: boolean }

/** 찾은 길: 목표까지 · 없으면 깊은 물 앞 물가까지(bank) */
interface Route { pts: Pt[] | null; bank?: Pt[] }
/** 여러 틱에 나눠 하는 긴 찾기 하나 */
interface SlowJob { id: number; tx: number; tz: number; g: Search<Route>; ver: number; from: Pt; out?: Route; age: number }

let mover: Mover | null = null;

/**
 * 한 틱 동안 목표 쪽으로 걷는다. 도착하면 true.
 * Mover가 있으면 길찾기 경로를 따라가고 속도는 발밑 지면(완성된 길) 배율을 따른다.
 */
/** 뱃길에서의 편: 이 고을 사람과 군사는 빈 글 */
const side = (u: UnitStateData) => (!u.faction || u.faction === 'player' ? '' : u.faction);
export function walk(u: UnitStateData, tx: number, tz: number, dt: number): boolean {
  return mover ? mover.walk(u, tx, tz, dt) : straight(u, tx, tz, ECONOMY.walkSpeed * dt);
}

/** 목표가 충돌체 안이면 가장 가까운 빈 자리 (BuildCrew 곧장 걷기 다리도 쓴다) */
export function freeTarget(u: UnitStateData, tx: number, tz: number): [number, number] {
  return mover ? mover.freeTarget(u, tx, tz) : [tx, tz];
}

/** 건널 길이 없는 물 앞에서 한참 서 있는가 → 하던 일을 내려놓고 다른 일을 찾는다 */
export const stranded = (u: UnitStateData) => !!mover && mover.strandedFor(u.id) > CROSSINGS.deep.giveUp;
/** 갈 수 있는 곳인가 (못 가는 것으로 이미 아는 곳만 거짓) */
export const reachable = (u: UnitStateData, x: number, z: number) => !mover || mover.reachable(u, x, z);

/** 두 자리가 물로 갈라져 있다고 이미 아는가 */
export const parted = (x0: number, z0: number, x1: number, z1: number) => !!mover && mover.parted(x0, z0, x1, z1);

function straight(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z;
  const d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}

/**
 * 이동: 경로 요청(한 틱 예산 MOVEMENT.path.maxPerTick)과 경로 따라가기.
 * 경로는 저장하지 않는다 (불러오면 다시 찾는다).
 */
export class Mover implements System {
  readonly name = 'movement';
  private paths = new Map<number, PathState>();
  private budget = 0;
  /** 이번 틱에 새 찾기가 더 펼칠 수 있는 칸 수 */
  private cells = 0;
  /** 나눠 하는 찾기 (한 번에 하나) · 제 차례를 기다리는 사람 */
  private job: SlowJob | null = null;
  private slow = new Set<number>();
  private sweep = 0;
  /** 이 일꾼이 길을 쓸 수 있는가 (소속 건물이 길과 연결됐는가) */
  useRoads: (u: UnitStateData) => boolean = () => true;
  /** 건물 충돌체 (있으면 곧장 걷기 전에 막힘을 보고, 충돌체 안 목표는 옆 빈 자리로) */
  colliders: ColliderSystem | null = null;
  /** 닫힌 성벽을 사이에 둔 목표: 대신 갈 자리 (systems/FortSystem redirect) — 거기 닿아도 도착은 아니다 */
  redirect: ((u: UnitStateData, x: number, z: number) => [number, number] | null) | null = null;
  /** 곧장 걷기를 막는 성벽 (systems/FortSystem crosses) */
  barrier: ((x0: number, z0: number, x1: number, z1: number) => boolean) | null = null;
  private targets = new Map<number, { tx: number; tz: number; fx: number; fz: number; ver: number }>();

  freeTarget(u: UnitStateData, tx: number, tz: number): [number, number] {
    const col = this.colliders;
    if (!col) return [tx, tz];
    const t = this.targets.get(u.id);
    if (t && t.tx === tx && t.tz === tz && t.ver === col.version) return [t.fx, t.fz];
    const [fx, fz] = col.freePoint(tx, tz, undefined, u);
    this.targets.set(u.id, { tx, tz, fx, fz, ver: col.version });
    return [fx, fz];
  }

  /** 걸어서 못 건너는 깊은 물인가 */
  private deep(x: number, z: number) { return this.wade(x, z) === 3; }
  /** 한 줄 다리에서 비켜 주기 (systems/BridgeTraffic) */
  traffic: { hold(u: UnitStateData, pts: Pt[], i: number): Pt | null } | null = null;
  /** 지금 헤엄쳐서라도 건널 사람인가 (waited = 물가에 선 시간) */
  swims: (u: UnitStateData, waited: number) => boolean = () => false;
  /** 닫힌 다리 위나 사라진 다리 자리의 물속에 있으면 나갈 곳 (systems/BridgeSystem refuge) */
  refuge: (u: UnitStateData) => [number, number] | null = () => null;
  /** 물가에 막혀 섰다 (한 번에 한 번) */
  onBank: (u: UnitStateData, tx: number, tz: number) => void = () => {};
  /** 못 간 곳 (4m 칸 → 그때의 길 판) */
  private noGo = new Map<string, number>();
  private goKey(u: UnitStateData, x: number, z: number) { return `${this.mode(u)}|${Math.floor(x / 4)}|${Math.floor(z / 4)}`; }
  parted(x0: number, z0: number, x1: number, z1: number) { return this.pf.parted(x0, z0, x1, z1, 'foot'); }
  strandedFor(id: number) { return this.paths.get(id)?.wait ?? 0; }
  reachable(u: UnitStateData, x: number, z: number) {
    return this.noGo.get(this.goKey(u, x, z)) !== this.pf.ver && !this.pf.parted(u.x, u.z, x, z, this.mode(u), side(u));
  }
  /** 깊은 물이 가로막으면 그 앞 물가 (막지 않으면 null). 처음부터 물속(부두 위)이거나 그리로 가는 길은 막지 않는다 */
  private shore(x0: number, z0: number, x1: number, z1: number): Pt | null {
    const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d);
    let at = -1;
    for (let i = 1; i < n && at < 0; i++) if (this.deep(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n)) at = i;
    if (at < 0 || this.wade(x0, z0) > 2 || this.wade(x1, z1) > 2) return null;
    const f = Math.max(0, (at * d) / n - 1 - CROSSINGS.deep.bank) / d;
    return [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f];
  }

  /** 곧장 가도 충돌체 칸을 지나지 않는가 */
  private lineClear(x0: number, z0: number, x1: number, z1: number): boolean {
    if (this.barrier?.(x0, z0, x1, z1) || this.shore(x0, z0, x1, z1)) return false;
    const col = this.colliders;
    if (!col) return true;
    const L = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.ceil(L / 0.25);
    const cs = this.pf.cellOf(x0, z0), ce = this.pf.cellOf(x1, z1);
    for (let i = 1; i < n; i++) {
      const c = this.pf.cellOf(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n);
      if (c < 0 || c === cs || c === ce) continue;
      if (col.block.get(c) && !col.portal.get(c)) return false;
    }
    return true;
  }

  /**
   * 나루 (systems/FerrySystem): hold = 줄 섰거나 배에 탄 사람 (걷지 않는다) · board = 이 두 점이 뱃길이면 줄을 세운다
   */
  ferry: { hold(u: UnitStateData, tx: number, tz: number): boolean; board(u: UnitStateData, p: Pt, q: Pt, tx: number, tz: number): boolean } | null = null;

  constructor(private state: GameState, private roads: RoadNetwork, private pf: Pathfinder) {
    // eslint-disable-next-line typescript/no-this-alias -- 다른 시스템이 쓰는 이동 창구를 한 번 잇는다
    mover = this;
  }

  mode(u: UnitStateData): TravelMode { return u.vehicle ? 'cart' : 'foot'; }

  /** 거듭 찾은 길 (사람 → 목표·횟수·언제까지, 틱) */
  private tries = new Map<number, { x: number; z: number; n: number; until: number }>();
  /** 기본 속도 (도보 / 탈것) */
  baseSpeed(u: UnitStateData) { return u.vehicle ? vehicle(u.vehicle).speed : ECONOMY.walkSpeed; }

  /** 발밑이 물인가 (0 아님 · 1 개울 · 2 여울 · 3 걸어서 못 건너는 깊은 물 · 4 깊은 물 위 부두) */
  wade: (x: number, z: number) => 0 | 1 | 2 | 3 | 4 = () => 0;

  /** 다리 위 걷는 빠르기 배율 (다리가 아니면 1) */
  deck: (x: number, z: number) => number = () => 1;

  /** 지금 발밑 속도 배율 */
  multAt(u: UnitStateData, x = u.x, z = u.z) { return this.groundMult(u, x, z) * this.deck(x, z); }
  private groundMult(u: UnitStateData, x: number, z: number) {
    const wade = this.wade(x, z);
    if (wade === 3) return CROSSINGS.deep.swim;
    if (wade && wade < 3 && !u.vehicle) return CROSSINGS.wade[wade === 1 ? 'stream' : 'ford'].speed;
    const mode = this.mode(u);
    const ground = speedMult(mode, 'ground');
    if (u.surface) return speedMult(mode, u.surface) || ground;
    if (!this.useRoads(u)) return ground;
    return speedMult(mode, this.roads.surfaceAt(x, z)) || ground;
  }

  update(): void {
    this.budget = MOVEMENT.path.maxPerTick;
    this.cells = MOVEMENT.path.tickCells;
    this.pf.sync();
    const J = this.job;
    if (J && !J.out) { const r = this.pf.resume(J.g, 1, MOVEMENT.path.slowCells); if (r.done) J.out = r.value; }
    // 찾아 달라던 사람이 떠났거나 갈 곳이 바뀌었다
    else if (J && ++J.age > 20) this.job = null;
    if (++this.sweep % 50 === 0) {
      const alive = new Set(this.state.units.map((u) => u.id));
      for (const id of this.paths.keys()) if (!alive.has(id)) this.paths.delete(id);
      for (const id of this.tries.keys()) if (!alive.has(id)) this.tries.delete(id);
      this.slow.clear();
    }
  }

  /** 경로 버리기 (순간이동 등) */
  forget(id: number) { this.paths.delete(id); this.cancel(id); }
  private cancel(id: number) { if (this.job?.id === id) { this.pf.drop(); this.job = null; } this.slow.delete(id); }

  /** 목표까지의 길, 없고 깊은 물이 가로막으면 물가까지의 길 */
  private *route(u: UnitStateData, tx: number, tz: number, wait: number): Search<Route> {
    const { x, z } = u, mode = this.mode(u), roads = this.useRoads(u), who = side(u), v = this.baseSpeed(u);
    const pts = yield* this.pf.search(x, z, tx, tz, mode, roads, who, v), shore = pts ? null : this.shore(x, z, tx, tz);
    if (!shore || this.swims(u, wait)) return { pts };
    return { pts, bank: (yield* this.pf.search(x, z, shore[0], shore[1], mode, roads, who, v)) ?? [[x, z]] };
  }
  /**
   * 길을 부탁한다. 이번 틱의 몫 안에서 끝나면 바로, 길면 다음 틱들에 이어서 — 그동안은 null.
   * 긴 찾기가 이미 도는 동안 새로 부탁한 것이 길면 버리고 제 차례를 기다린다.
   */
  private ask(u: UnitStateData, tx: number, tz: number, near: number, wait: number): { r: Route; ver: number; from: Pt } | null {
    const J = this.job;
    if (J && J.id === u.id) {
      if (Math.hypot(J.tx - tx, J.tz - tz) > near) this.cancel(u.id);
      else if (!J.out) return null;
      else { this.job = null; return { r: J.out, ver: J.ver, from: J.from }; }
    }
    if (this.budget <= 0 || this.cells <= 0 || (this.job && this.slow.has(u.id))) return null;
    this.budget--;
    const g = this.route(u, tx, tz, wait), ver = this.pf.ver, from: Pt = [u.x, u.z], q = this.pf.resume(g, this.job ? 0 : 1, this.cells);
    this.cells -= q.spent;
    if (q.done) { this.slow.delete(u.id); return { r: q.value!, ver, from }; }
    if (this.job) this.slow.add(u.id);
    else { this.job = { id: u.id, tx, tz, g, ver, from, age: 0 }; this.slow.delete(u.id); }
    return null;
  }

  /** 디버그: 일꾼의 남은 경로 */
  pathOf(id: number): Pt[] | null {
    const p = this.paths.get(id);
    return p ? p.pts.slice(p.i) : null;
  }

  walk(u: UnitStateData, tx0: number, tz0: number, dt: number): boolean {
    if (this.ferry?.hold(u, tx0, tz0)) return false;
    let step = this.baseSpeed(u) * this.multAt(u) * dt;
    const out = this.refuge(u);
    if (out) { this.paths.delete(u.id); straight(u, out[0], out[1], step); return false; }
    let [tx, tz] = u.direct || u.vehicle ? [tx0, tz0] : this.freeTarget(u, tx0, tz0);
    // 성문이 닫힌 성: 자기 쪽 성문 앞에서 기다린다
    const held = u.direct ? null : this.redirect?.(u, tx, tz) ?? null;
    if (held) [tx, tz] = held;
    const d = Math.hypot(tx - u.x, tz - u.z);
    if (d < 1e-4 || (d < 0.12 && (tx !== tx0 || tz !== tz0))) { this.paths.delete(u.id); return !held; }
    if (u.direct || (d < MOVEMENT.path.direct && this.lineClear(u.x, u.z, tx, tz))) { this.paths.delete(u.id); return straight(u, tx, tz, step) && !held; }

    let p = this.paths.get(u.id), late = false;
    const moved = !p || Math.hypot(p.gx - tx, p.gz - tz) > Math.max(0.6, d * MOVEMENT.path.retarget);
    // 길이 없어 곧장 가던 사람은 바뀔 때마다 다시, 길이 있던 사람은 그 길에 닿는 곳이 바뀐 때만 다시 찾는다
    if (p && !moved && p.ver !== this.pf.ver) { if (p.shut || p.bank || p.pts.length <= 2 || this.pf.crossesChange(p.pts, p.i, p.ver)) p.stale = true; else p.ver = this.pf.ver; }
    if (!p || moved || p.stale) {
      const r = this.tries.get(u.id);
      if (r && r.n >= MOVEMENT.retry.max && this.sweep < r.until && Math.hypot(r.x - tx0, r.z - tz0) < 1) {
        return this.lineClear(u.x, u.z, tx, tz) ? straight(u, tx, tz, step) && !held : false;
      }
      const waited = p && !moved ? p.wait : undefined, got = this.ask(u, tx, tz, Math.max(0.6, d * MOVEMENT.path.retarget), waited ?? 0);
      if (got) {
        const { pts, bank } = got.r, ver = got.ver;
        // 같은 사람이 같은 곳을 짧은 동안 거듭 찾으면 (못 가는 자리) 잠시 쉰다
        const r = this.tries.get(u.id);
        if (r && this.sweep < r.until && Math.hypot(r.x - tx0, r.z - tz0) < 1) r.n++;
        else this.tries.set(u.id, { x: tx0, z: tz0, n: 1, until: this.sweep + MOVEMENT.retry.window });
        if (bank) {
          // 건널 길이 없는 깊은 물: 물가까지만 가서 선다
          if (this.noGo.size > 4000) this.noGo.clear();
          this.noGo.set(this.goKey(u, tx0, tz0), ver);
          p = { gx: tx, gz: tz, pts: bank, i: 1, ver, stale: false, bank: true, wait: waited };
        } else p = { gx: tx, gz: tz, pts: pts ?? [got.from, [tx, tz]], i: 1, ver, stale: false, shut: !pts && !!this.barrier?.(u.x, u.z, tx, tz) };   // 길이 없고 성벽이 가로막으면 곧장 가지 않고 선다 (길이 바뀌면 다시)
        // 찾는 동안 걷던 길로 더 갔으면: 새 길의 첫 구간으로 곧장 못 들어설 때만 찾기 시작한 자리로 되돌아가 들어선다
        if (p.pts.length > 1 && Math.hypot(got.from[0] - u.x, got.from[1] - u.z) > 0.5 && !this.lineClear(u.x, u.z, p.pts[1][0], p.pts[1][1])) p.i = 0;
        this.paths.set(u.id, p);
      } else {
        // 아직 찾는 중: 걷던 길이 있으면 그 길을, 없으면 (다 걸었으면) 선다
        if (!p) return false;
        late = moved;
      }
    }
    if (p.shut) return false;
    if (p.bank && p.i >= p.pts.length) {
      if (p.wait === undefined) { p.wait = 0; this.onBank(u, tx, tz); }
      p.wait += dt;
      if (this.swims(u, p.wait)) { p.stale = true; this.tries.delete(u.id); }
      return false;
    }
    // 한 줄 다리: 맞은편 수레가 다 건널 때까지 길가에 비켜 선다
    const stop = u.vehicle ? this.traffic?.hold(u, p.pts, p.i) : null;
    if (stop) { straight(u, stop[0], stop[1], step); p.st = 0; p.sx = undefined; p.aside = true; return false; }
    if (p.aside) { p.aside = undefined; p.stale = true; this.tries.delete(u.id); return false; }
    // 붙박임: 경로를 따라 걷는데 충돌체에 밀려 제자리면 가장 가까운 빈 자리로 비켜 서서 경로를 다시 찾는다
    if (p.sx === undefined || Math.hypot(u.x - p.sx, u.z - (p.sz ?? 0)) > MOVEMENT.stuck.dist) { p.sx = u.x; p.sz = u.z; p.st = 0; }
    else if ((p.st = (p.st ?? 0) + dt) > MOVEMENT.stuck.time && this.colliders) {
      const [fx, fz] = this.colliders.freePoint(u.x, u.z, undefined, u);
      u.x = fx; u.z = fz;
      p.st = 0; p.stale = true; p.sx = undefined;
      if (p.i < p.pts.length - 1) p.i++;
    }
    // 경로 따라가기 (한 틱에 여러 꼭짓점을 넘을 수 있다)
    const pts = p.pts;
    if (!p.bank && !late) pts[pts.length - 1] = [tx, tz];
    while (p.i < pts.length) {
      const [wx, wz] = pts[p.i];
      const dx = wx - u.x, dz = wz - u.z;
      const dd = Math.hypot(dx, dz);
      if (dd > 3 && p.i > 0 && this.ferry?.board(u, pts[p.i - 1], pts[p.i], tx0, tz0)) return false;
      if (dd <= step) {
        u.x = wx; u.z = wz;
        step -= dd;
        p.i++;
        continue;
      }
      u.x += (dx / dd) * step;
      u.z += (dz / dd) * step;
      return false;
    }
    if (p.bank || late) return false;
    this.paths.delete(u.id);
    return !held;
  }
}
