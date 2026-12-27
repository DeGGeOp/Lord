import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { ROAD_RULES, roadGrade } from '../data/roads';
import { storageOf } from '../data/buildings/types';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import type { RoadNetwork } from './RoadNetwork';
import type { Occupancy } from './Occupancy';
import { doorPoint } from './Stockpile';

/** 건물 입구 앞(마당 끝)이 길(계획 포함)에 닿는가 */
export interface LinkInfo {
  connected: boolean;
  /** 입구 앞 점 */
  door: [number, number];
  /** 가장 가까운 길 위의 점 (없으면 undefined) */
  near?: [number, number];
  /** 길 가장자리까지 거리 */
  dist: number;
  /** 길에 닿기는 했는데 그 길이 물에 끊겨 마을과 이어지지 않는다 */
  cut?: boolean;
}

/**
 * 건물–길 연결.
 * 입구 앞(문에서 나가 건물 칸을 벗어난 점)에서 길 가장자리까지 ROAD_RULES.connectDist 이내면 연결.
 * 닿은 길은 관아(없으면 첫 창고)까지 이어져야 한다: 길 그래프(다 된 다리 포함) → 물을 건너지 않는 땅이나 수레 다리 → 나루 차례로 본다.
 * 물 건너에 따로 난 길은 다리나 나루가 있어야 이어진 것으로 친다.
 * requiresRoad: false 건물(밭 등)은 늘 연결로 친다.
 * 연결되지 않은 건물의 일꾼은 길 효과를 못 받고(맨땅 속도), 생산 효율이 ROAD_RULES.unconnectedEfficiency배.
 */
export class RoadLink {
  /** 배가 다니는 나루 (물가에서 배를 부르는 두 자리) · 걸어서 이어지는가 (길찾기 byLand) — main이 잇는다 */
  boats: () => readonly { a: [number, number]; b: [number, number] }[] = () => [];
  byLand: (a: [number, number], b: [number, number]) => boolean = () => true;
  /** 다리·나루가 바뀐 횟수 (길 판 번호와 함께 본다) */
  private epoch = 0;
  get ver() { return this.net.version + this.epoch * 1e6; }
  /** 다리나 나루가 생기거나 없어졌다 */
  crossingChanged() { this.epoch++; }

  private joinCache = { ver: -1, main: new Set<number>(), comp: new Map<number, number>(), ok: new Map<number, boolean>() };
  /** 이 길이 마을 한가운데(관아)까지 이어졌는가 */
  joined(edge: number): boolean {
    const hub = this.hub();
    if (!hub) return true;
    const key = this.ver * 4096 + (hub.uid % 4096), J = this.joinCache;
    if (J.ver !== key) this.joinCache = this.components(key);
    const C = this.joinCache, c = C.comp.get(edge);
    if (c === undefined) return true;
    if (!C.main.size || C.main.has(c)) return true;
    let ok = C.ok.get(c);
    if (ok === undefined) C.ok.set(c, ok = this.across(edge, hub));
    return ok;
  }
  private hub(): BuildingState | undefined {
    const done = this.state.buildings.filter((b) => b.status === 'complete' && !b.faction);
    return done.find((b) => b.defId === 'gwana') ?? done.find((b) => storageOf(Registry.building(b.defId)));
  }
  /** 길 덩이 (마디를 나눠 쓰는 길끼리. 짓는 중인 다리는 끊긴 것으로) */
  private components(ver: number) {
    const E = this.net.roads.edges.filter((e) => e.bridge === undefined || this.bridgeOpen(e.bridge)), at = new Map<number, number[]>(), comp = new Map<number, number>(), byId = new Map(E.map((e) => [e.id, e]));
    for (const e of E) for (const n of [e.a, e.b]) { const l = at.get(n); if (l) l.push(e.id); else at.set(n, [e.id]); }
    let k = 0;
    for (const e of E) {
      if (comp.has(e.id)) continue;
      const q = [e.id]; comp.set(e.id, k);
      while (q.length) { const x = byId.get(q.pop()!)!; for (const n of [x.a, x.b]) for (const y of at.get(n)!) if (!comp.has(y)) { comp.set(y, k); q.push(y); } }
      k++;
    }
    const main = new Set<number>(), hub = this.hub();
    if (hub) { const d = doorPoint(hub, 2), r = this.net.nearest(d[0], d[1], ROAD_RULES.connectDist * 4, (e) => !comp.has(e.id)); if (r) main.add(comp.get(r.edge.id)!); }
    return { ver, main, comp, ok: new Map<number, boolean>() };
  }
  bridgeOpen: (bridge: number) => boolean = () => true;
  /** 길 그래프로는 끊긴 길: 땅으로 이어지는가, 나루를 거쳐 이어지는가 */
  private across(edge: number, hub: BuildingState): boolean {
    const e = this.net.edge(edge)!, p = e.pts[e.pts.length >> 1] as [number, number], h = doorPoint(hub, 2) as [number, number];
    if (this.byLand(p, h)) return true;
    const left = this.boats().flatMap((b) => [[b.a, b.b], [b.b, b.a]]), here: [number, number][] = [p], seen = new Set<unknown>();
    for (let i = 0; i < here.length; i++) for (const [a, b] of left) {
      if (seen.has(b) || !this.byLand(here[i], a)) continue;
      seen.add(b);
      if (this.byLand(b, h)) return true;
      here.push(b);
    }
    return false;
  }

  private cache = new Map<number, { ver: number; info: LinkInfo; key: string }>();

  /** 건물이 선 부지가 길에 닿았는가 (main이 PlotSystem에 잇는다) */
  plotLinked: (b: BuildingState) => boolean = () => false;

  constructor(private state: GameState, private net: RoadNetwork, private occ: Occupancy) {}

  /** 부지가 바뀌면 다시 판정 */
  invalidate() { this.cache.clear(); this.epoch++; }

  /**
   * 입구 앞 (마당이 있으면 마당 끝): 문에서 바깥쪽으로 걸어 나가 건물 칸을 벗어난 첫 점.
   * inside(x,z) = 이 건물 칸인가
   */
  static front(door: [number, number], out: [number, number], inside: (x: number, z: number) => boolean): [number, number] {
    let nx = out[0] - door[0], nz = out[1] - door[1];
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    let x = door[0], z = door[1];
    for (let k = 0; k < 40 && inside(x, z); k++) { x += nx * 0.5; z += nz * 0.5; }
    return [x, z];
  }

  /** 어떤 입구 점에서 본 연결 (배치 고스트용) */
  probe(x: number, z: number): LinkInfo {
    const r = this.net.nearest(x, z, 60);
    const dist = r ? r.d : Infinity;
    const touch = dist <= ROAD_RULES.connectDist, cut = touch && !this.joined(r!.edge.id);
    return { connected: touch && !cut, cut, door: [x, z], near: r ? [r.x, r.z] : undefined, dist };
  }

  info(b: BuildingState): LinkInfo {
    const c = this.cache.get(b.uid);
    // 장면을 다시 깔면 uid를 다시 쓴다 → 건물 종류·자리까지 맞아야 캐시를 쓴다
    const key = `${b.defId}:${b.x}:${b.z}:${b.rot}`;
    if (c && c.ver === this.ver && c.key === key) return c.info;
    const door = RoadLink.front(doorPoint(b, 1), doorPoint(b, 2), (x, z) => this.occ.ownerOf(this.occ.cellOf(x, z)) === b.uid);
    let info: LinkInfo;
    if (Registry.building(b.defId).requiresRoad === false) info = { connected: true, door, dist: 0 };
    else {
      info = this.probe(door[0], door[1]);
      // 부지가 길에 닿아 있으면 연결
      if (!info.connected && this.plotLinked(b)) info = { ...info, connected: true, cut: false };
    }
    this.cache.set(b.uid, { ver: this.ver, info, key });
    return info;
  }

  connected(uid: number): boolean {
    const b = this.state.building(uid);
    return !b || this.info(b).connected;
  }

  efficiency(uid: number) {
    return this.connected(uid) ? 1 : ROAD_RULES.unconnectedEfficiency;
  }

  /** 이 일꾼이 길 효과를 받는가 (소속 없는 주민·디버그 군중은 받는다) */
  unitUsesRoads(u: UnitStateData) {
    return u.home < 0 || this.connected(u.home);
  }

  /** 길 폭 절반 + 연결 거리 (표시용) */
  static reach(grade: Parameters<typeof roadGrade>[0]) { return roadGrade(grade).width / 2 + ROAD_RULES.connectDist; }
}
