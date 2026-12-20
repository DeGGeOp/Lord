import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { ROAD_RULES, roadGrade } from '../data/roads';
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
}

/**
 * 건물–길 연결.
 * 입구 앞(문에서 나가 건물 칸을 벗어난 점)에서 길 가장자리까지 ROAD_RULES.connectDist 이내면 연결.
 * requiresRoad: false 건물(밭 등)은 늘 연결로 친다.
 * 연결되지 않은 건물의 일꾼은 길 효과를 못 받고(맨땅 속도), 생산 효율이 ROAD_RULES.unconnectedEfficiency배.
 */
export class RoadLink {
  private cache = new Map<number, { ver: number; info: LinkInfo; key: string }>();

  /** 건물이 선 부지가 길에 닿았는가 (main이 PlotSystem에 잇는다) */
  plotLinked: (b: BuildingState) => boolean = () => false;

  constructor(private state: GameState, private net: RoadNetwork, private occ: Occupancy) {}

  /** 부지가 바뀌면 다시 판정 */
  invalidate() { this.cache.clear(); }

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
    return { connected: dist <= ROAD_RULES.connectDist, door: [x, z], near: r ? [r.x, r.z] : undefined, dist };
  }

  info(b: BuildingState): LinkInfo {
    const c = this.cache.get(b.uid);
    // 장면을 다시 깔면 uid를 다시 쓴다 → 건물 종류·자리까지 맞아야 캐시를 쓴다
    const key = `${b.defId}:${b.x}:${b.z}:${b.rot}`;
    if (c && c.ver === this.net.version && c.key === key) return c.info;
    const door = RoadLink.front(doorPoint(b, 1), doorPoint(b, 2), (x, z) => this.occ.ownerOf(this.occ.cellOf(x, z)) === b.uid);
    let info: LinkInfo;
    if (Registry.building(b.defId).requiresRoad === false) info = { connected: true, door, dist: 0 };
    else {
      info = this.probe(door[0], door[1]);
      // 부지가 길에 닿아 있으면 연결
      if (!info.connected && this.plotLinked(b)) info = { ...info, connected: true };
    }
    this.cache.set(b.uid, { ver: this.net.version, info, key });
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
