import { CAMPAIGN, LINKS } from '../data/campaign';
import { Marches } from './Marches';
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
import { Banks } from './Banks';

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
    this.marches = new Marches(land.t, Object.fromEntries(REGIONS.map((r) => [r.id, this.hallAt(r.id)])), land.places);
    this.borders();
    this.terrain = new WorldTerrain(land.t, seed, this.home.ox, this.home.oz);
  }
  get size() { return WORLD_SIZES.find((s) => s.den === this.den) ?? worldSize(); }
  /** 고을 둘레의 나무·바위 (고을 좌표, 자원 노드) */
  nodes(): ResourceNode[] {
    const s = KOREA.nature.tile, { ox, oz } = this.home, n = WORLD.home / s / 2, out: ResourceNode[] = [];
    for (let j = -n; j < n; j++) for (let i = -n; i < n; i++) for (const q of worldNodes(this.t, ox / s + i, oz / s + j)) { q.x -= ox; q.z -= oz; out.push(q); }
    return out;
  }
  readonly marches: Marches;
  get cell() { return this.marches.cell; }
  private near: Record<string, string[]> = {};
  hallAt(region: string): [number, number] { const w = this.towns[region]; return [w.ox + w.hall[0], w.oz + w.hall[1]]; }
  march(x: number, z: number, to: string) { return this.marches.path(x, z, to); }
  neighbors(region: string) { return this.near[region] ?? []; }
  private slopes = new Map<string, Map<number, number>>();
  slope(region: string, x: number, z: number): number {
    let m = this.slopes.get(region); if (!m) this.slopes.set(region, (m = new Map()));
    const i = Math.round(x / 2), j = Math.round(z / 2), k = (i + 4096) * 8192 + j + 4096;
    let v = m.get(k);
    if (v === undefined) {
      const w = this.towns[region], gx = i * 2 + w.ox, gz = j * 2 + w.oz, t = this.t, e = 2;
      v = t.waterAt(gx, gz) > -Infinity ? Infinity : Math.hypot(t.heightAt(gx + e, gz) - t.heightAt(gx - e, gz), t.heightAt(gx, gz + e) - t.heightAt(gx, gz - e)) / (e * 2);
      m.set(k, v);
    }
    return v;
  }
  owns(region: string, x: number, z: number) { const w = this.towns[region]; return this.regionId(this.t.regionAt(x + w.ox, z + w.oz)) === region; }
  inside(region: string, x: number, z: number) { const w = this.towns[region], H = WORLD.home / 2 - CAMPAIGN.homeInset; return Math.abs(x - w.ox) < H && Math.abs(z - w.oz) < H; }
  regionId(n: number) { return REGIONS[n - 1]?.id ?? null; }
  private shores = new Map<string, Banks>();
  shore(region: string): Banks {
    let b = this.shores.get(region);
    if (!b) { const w = this.towns[region]; this.shores.set(region, (b = new Banks(this.t, w.ox, w.oz, w.hall, (x, z) => this.owns(region, x, z)))); }
    return b;
  }
  /** 틈날 때 조금씩: 행군 길을 다 만들면 강 양쪽 땅을 한 번에 한 고을씩. 다 했으면 참 */
  step(ms: number): boolean {
    if (this.ready) return true;
    if (!this.marches.step(ms)) return false;
    const r = REGIONS.find((q) => !this.shores.has(q.id));
    if (r) this.shore(r.id); else this.ready = true;
    return this.ready;
  }
  private ready = false;
  /** 국경을 맞댄 지역: 지역 격자에서 이웃한 칸이 충분히 많은 짝 (섬은 뱃길로 이어진 곳) */
  private borders() {
    const { reg, w, h } = this.t.p, n = new Map<number, number>();
    for (let j = 0; j + 1 < h; j++) for (let i = 0; i + 1 < w; i++) { const a = reg[j * w + i]; if (!a || a > 9) continue; for (const b of [reg[j * w + i + 1], reg[(j + 1) * w + i]]) if (b && b < 10 && b !== a) { const k = Math.min(a, b) * 16 + Math.max(a, b); n.set(k, (n.get(k) ?? 0) + 1); } }
    const add = (a: string, b: string) => { (this.near[a] ??= []).push(b); (this.near[b] ??= []).push(a); };
    for (const [k, c] of n) if (c >= 12) add(REGIONS[(k >> 4) - 1].id, REGIONS[(k & 15) - 1].id);
    for (const [a, b, sea] of LINKS) if (sea) add(a, b);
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

export async function openWorld(den: number, region: string, seed: number, fill = false): Promise<OpenWorld> {
  const raw = await loadKorea();
  return new OpenWorld(raw, prepareLand(raw, 1 / den, true, fill), den, region, seed);
}
