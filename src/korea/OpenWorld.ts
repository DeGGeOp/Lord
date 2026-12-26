import { REGIONS } from '../data/regions';
import { WORLD_SIZES, worldSize } from '../data/worldSizes';
import { WORLD } from '../data/world';
import { KOREA } from '../data/koreaWorld';
import type { CoarseWorld } from '../campaign/geo';
import type { ResourceNode } from '../entities/ResourceNode';
import type { CameraGround } from '../render/CameraController';
import { worldNodes } from '../world/NatureGen';
import { WorldTerrain } from '../world/WorldTerrain';
import { prepareLand, type KoreaLand } from './KoreaScene';
import { loadKorea, type KoreaRaw, type KoreaTerrain } from './KoreaTerrain';

/** 고을 원점: 지도 좌표에서 시작 자리에 가장 가까운 자연물 타일 모서리 · 그 원점에서 본 관아 자리 */
export interface Town { ox: number; oz: number; hall: [number, number] }

/**
 * 한반도 한 장에서 벌이는 한 판의 땅.
 * 게임 셈은 고을 좌표(내 고을 근처가 0,0)로 돌고, 지도 좌표와는 원점(ox, oz)만큼 어긋난다.
 * 다른 지역도 저마다 제 고을 원점을 가진 땅으로 보므로, 간추린 셈의 건물 자리에 원점을 더하면 곧 지도 자리다.
 */
export class OpenWorld implements CoarseWorld {
  readonly t: KoreaTerrain;
  readonly towns: Record<string, Town> = {};
  readonly terrain: WorldTerrain;
  readonly home: Town;
  private others = new Map<string, WorldTerrain>();
  constructor(readonly raw: KoreaRaw, readonly land: KoreaLand, readonly den: number, readonly region: string, seed: number) {
    this.t = land.t;
    const tile = KOREA.nature.tile;
    REGIONS.forEach((r, i) => {
      const p = land.prep.pads[i], ox = Math.round(p.x / tile) * tile, oz = Math.round(p.z / tile) * tile;
      this.towns[r.id] = { ox, oz, hall: [p.x - ox, p.z - oz] };
    });
    this.home = this.towns[region];
    this.terrain = new WorldTerrain(land.t, seed, this.home.ox, this.home.oz);
  }
  get size() { return WORLD_SIZES.find((s) => s.den === this.den) ?? worldSize(); }
  /** 고을 둘레의 나무·바위 (고을 좌표, 자원 노드) */
  nodes(): ResourceNode[] {
    const s = KOREA.nature.tile, { ox, oz } = this.home, n = WORLD.home / s / 2, out: ResourceNode[] = [];
    for (let j = -n; j < n; j++) for (let i = -n; i < n; i++) for (const q of worldNodes(this.t, ox / s + i, oz / s + j)) { q.x -= ox; q.z -= oz; out.push(q); }
    return out;
  }
  coarse(region: string): WorldTerrain {
    if (region === this.region) return this.terrain;
    let t = this.others.get(region);
    if (!t) { const w = this.towns[region]; this.others.set(region, (t = new WorldTerrain(this.t, this.terrain.seed, w.ox, w.oz))); }
    return t;
  }
  hall(region: string): [number, number] { return [...this.towns[region].hall]; }
  /** 고을 좌표 → 내 고을 좌표 */
  toHome(region: string, x: number, z: number): [number, number] { const w = this.towns[region]; return [x + w.ox - this.home.ox, z + w.oz - this.home.oz]; }
  /** 내 고을 좌표에서 지역 번호 (0 바다, 1~9, 10 국경 너머) */
  regionAt(x: number, z: number) { return this.t.regionAt(x + this.home.ox, z + this.home.oz); }

  /** 카메라가 딛는 땅: 멀리서는 셈으로만 (조각을 만들지 않게) */
  ground(far: () => boolean): CameraGround {
    const { ox, oz } = this.home, t = this.t, g = this.terrain;
    return {
      half: t.halfX, halfZ: t.halfZ, cx: -ox, cz: -oz,
      heightAt: (x, z) => (far() ? t.heightAt(x + ox, z + oz) : g.heightAt(x, z)),
      raycast: (a, b, c, d, e, f) => g.raycast(a, b, c, d, e, f),
    };
  }
}

export async function openWorld(den: number, region: string, seed: number): Promise<OpenWorld> {
  const raw = await loadKorea();
  return new OpenWorld(raw, prepareLand(raw, 1 / den), den, region, seed);
}
