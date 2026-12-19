import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { ECONOMY } from '../data/economy';
import { MOVEMENT } from '../data/movement';
import type { TravelMode } from '../data/roads';
import { vehicle } from '../data/vehicles';
import type { UnitStateData } from '../entities/Unit';
import { speedMult, type Pathfinder, type Pt } from './Pathfinder';
import type { RoadNetwork } from './RoadNetwork';

interface PathState { gx: number; gz: number; pts: Pt[]; i: number; ver: number; stale: boolean }

let mover: Mover | null = null;

/**
 * 한 틱 동안 목표 쪽으로 걷는다. 도착하면 true.
 * Mover가 있으면 길찾기 경로를 따라가고 속도는 발밑 지면(완성된 길) 배율을 따른다.
 */
export function walk(u: UnitStateData, tx: number, tz: number, dt: number): boolean {
  return mover ? mover.walk(u, tx, tz, dt) : straight(u, tx, tz, ECONOMY.walkSpeed * dt);
}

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
  /** 한 틱 길찾기 시간 예산 끝 (넘으면 그 틱은 곧장) */
  private until = 0;
  private sweep = 0;
  /** 이 일꾼이 길을 쓸 수 있는가 (소속 건물이 길과 연결됐는가) */
  useRoads: (u: UnitStateData) => boolean = () => true;

  constructor(private state: GameState, private roads: RoadNetwork, private pf: Pathfinder) {
    mover = this;
  }

  mode(u: UnitStateData): TravelMode { return u.vehicle ? 'cart' : 'foot'; }

  /** 기본 속도 (도보 / 탈것) */
  baseSpeed(u: UnitStateData) { return u.vehicle ? vehicle(u.vehicle).speed : ECONOMY.walkSpeed; }

  /** 지금 발밑 속도 배율 */
  multAt(u: UnitStateData, x = u.x, z = u.z) {
    const mode = this.mode(u);
    const ground = speedMult(mode, 'ground');
    if (u.surface) return speedMult(mode, u.surface) || ground;
    if (!this.useRoads(u)) return ground;
    return speedMult(mode, this.roads.surfaceAt(x, z)) || ground;
  }

  update(): void {
    this.budget = MOVEMENT.path.maxPerTick;
    this.until = performance.now() + MOVEMENT.path.tickMs;
    this.pf.sync();
    if (++this.sweep % 50 === 0) {
      const alive = new Set(this.state.units.map((u) => u.id));
      for (const id of this.paths.keys()) if (!alive.has(id)) this.paths.delete(id);
    }
  }

  /** 경로 버리기 (순간이동 등) */
  forget(id: number) { this.paths.delete(id); }

  /** 디버그: 일꾼의 남은 경로 */
  pathOf(id: number): Pt[] | null {
    const p = this.paths.get(id);
    return p ? p.pts.slice(p.i) : null;
  }

  walk(u: UnitStateData, tx: number, tz: number, dt: number): boolean {
    let step = this.baseSpeed(u) * this.multAt(u) * dt;
    const d = Math.hypot(tx - u.x, tz - u.z);
    if (d < 1e-4) { this.paths.delete(u.id); return true; }
    if (u.direct || d < MOVEMENT.path.direct) { this.paths.delete(u.id); return straight(u, tx, tz, step); }

    let p = this.paths.get(u.id);
    const moved = !p || Math.hypot(p.gx - tx, p.gz - tz) > 0.6;
    if (p && !moved && p.ver !== this.pf.ver) p.stale = true;
    if (!p || moved || p.stale) {
      if (this.budget > 0 && performance.now() < this.until) {
        this.budget--;
        const pts = this.pf.find(u.x, u.z, tx, tz, this.mode(u), this.useRoads(u));
        p = { gx: tx, gz: tz, pts: pts ?? [[u.x, u.z], [tx, tz]], i: 1, ver: this.pf.ver, stale: false };
        this.paths.set(u.id, p);
      } else if (!p || moved) {
        // 예산이 없으면 이번 틱은 곧장 (다음 틱에 경로를 찾는다)
        return straight(u, tx, tz, step);
      }
    }
    // 경로 따라가기 (한 틱에 여러 꼭짓점을 넘을 수 있다)
    const pts = p.pts;
    pts[pts.length - 1] = [tx, tz];
    while (p.i < pts.length) {
      const [wx, wz] = pts[p.i];
      const dx = wx - u.x, dz = wz - u.z;
      const dd = Math.hypot(dx, dz);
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
    this.paths.delete(u.id);
    return true;
  }
}
