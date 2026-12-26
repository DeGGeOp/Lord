import { Registry } from '../core/Registry';
import { polyToWorld } from '../entities/BuildingLayout';
import type { P2 } from '../core/geom';
import { FIELD_SLOPE } from '../data/earthworks';
import { KOREA, VILLAGE_TRIAL as V } from '../data/koreaWorld';
import { MOVEMENT } from '../data/movement';
import { REGIONS } from '../data/regions';
import { SETTLE_ZONES } from '../data/settlements';
import { Occupancy, type Footprint } from '../systems/Occupancy';
import type { Terrain } from '../world/Terrain';
import { siteInZone } from './places';
import { zoneRegion, type KoreaRaw, type KoreaTerrain } from './KoreaTerrain';

export interface TrialBuilding { id: string; variant?: string; x: number; z: number; y: number; rot: number; podium?: boolean }
export interface Trial {
  zone: number; name: string; region: number; x: number; z: number;
  buildings: TrialBuilding[];
  /** 밭 (네 귀 · 비탈) */
  field?: { poly: P2[]; slope: number };
  /** 관아에서 벌목장까지 곧은 거리 (m) */
  campDist?: number;
  /** 마을이 자랄 자리: 관아 둘레 growR 안에 더 들어가는 초가집 수 (걸어서 닿는 곳) */
  room: number;
  /** 못 놓은 것과 까닭. 비었으면 성공 */
  fails: string[];
}

/** 지대 둘레 땅을 지금 게임 지형과 같은 2m 격자로 떠 온 것 — 게임의 배치 검사(Occupancy)를 그대로 쓰기 위해. 좌표는 터 가운데 기준 */
class LocalLand {
  readonly half = V.half;
  private n = V.half + 5;
  private h: Float32Array;
  private wet: Uint8Array;
  constructor(readonly t: KoreaTerrain, readonly cx: number, readonly cz: number) {
    const n = this.n; this.h = new Float32Array(n * n); this.wet = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = cx + (i - (n >> 1)) * 2, z = cz + (j - (n >> 1)) * 2, y = t.height(x, z, false);
      this.h[j * n + i] = y; this.wet[j * n + i] = y < 0.3 || t.river(x, z).edge < 0.5 ? 1 : 0;
    }
  }
  private at(i: number, j: number) { const n = this.n, c = (v: number) => Math.max(0, Math.min(n - 1, v)); return c(j) * n + c(i); }
  heightAt(x: number, z: number) {
    const fx = x / 2 + (this.n >> 1), fz = z / 2 + (this.n >> 1), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, h = this.h;
    return (h[this.at(i, j)] * (1 - u) + h[this.at(i + 1, j)] * u) * (1 - v) + (h[this.at(i, j + 1)] * (1 - u) + h[this.at(i + 1, j + 1)] * u) * v;
  }
  slopeAt(x: number, z: number) { return Math.hypot(this.heightAt(x + 2, z) - this.heightAt(x - 2, z), this.heightAt(x, z + 2) - this.heightAt(x, z - 2)) / 4; }
  isWater(x: number, z: number) { return this.wet[this.at(Math.round(x / 2) + (this.n >> 1), Math.round(z / 2) + (this.n >> 1))] > 0; }
  inBounds(x: number, z: number, m = 0) { const h = this.half - m; return Math.abs(x) < h && Math.abs(z) < h; }
  /** 관아에서 걸어서 닿는 칸 (4m) — 게임 길찾기와 같은 비탈 한도 */
  reach(x0: number, z0: number): (x: number, z: number) => boolean {
    const g = 4, m = Math.floor((this.half * 2) / g), seen = new Uint8Array(m * m), key = (x: number, z: number) => Math.floor((z + this.half) / g) * m + Math.floor((x + this.half) / g);
    const q = [key(x0, z0)]; seen[q[0]] = 1;
    for (let k = 0; k < q.length; k++) {
      const i = q[k] % m, j = Math.floor(q[k] / m);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = i + a, v = j + b; if (u < 0 || v < 0 || u >= m || v >= m || seen[v * m + u]) continue;
        const x = -this.half + (u + 0.5) * g, z = -this.half + (v + 0.5) * g;
        if (this.isWater(x, z) || this.slopeAt(x, z) > MOVEMENT.slopeBlock) continue;
        seen[v * m + u] = 1; q.push(v * m + u);
      }
    }
    return (x, z) => this.inBounds(x, z, g) && [[0, 0], [g, 0], [-g, 0], [0, g], [0, -g]].some(([a, b]) => seen[key(x + a, z + b)] > 0);
  }
  /** 둘레 r 안에 자랄 나무 수 어림 (숲 짙기 × 나무 수) */
  trees(x: number, z: number, r: number) {
    let s = 0; const g = 5;
    for (let b = -r; b <= r; b += g) for (let a = -r; a <= r; a += g) if (Math.hypot(a, b) <= r) { const u = x + a, v = z + b; s += this.t.forest(this.cx + u, this.cz + v, this.heightAt(u, v), this.slopeAt(u, v)); }
    return (s * g * g * KOREA.forest.treesPer10k) / 1e4;
  }
}

/** 가운데에서 바깥으로 돌며 처음 맞는 자리 */
function spiral<T>(x0: number, z0: number, r0: number, r1: number, step: number, fn: (x: number, z: number) => T | null): T | null {
  for (let r = r0; r <= r1; r += step) {
    const n = Math.max(1, Math.round((2 * Math.PI * r) / step));
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2 + r, got = fn(x0 + Math.cos(a) * r, z0 + Math.sin(a) * r); if (got) return got; }
  }
  return null;
}

/**
 * 정착 지대 하나에 작은 마을을 저절로 놓아 본다: 관아 · 초가집 다섯 · 벌목장 · 밭.
 * at을 주면 지대의 터 대신 그 자리에서. 자리는 손보지 않은 땅(시작 터 고르기 없이), 검사는 지금 게임의 배치 규칙 그대로. 평지에 자리가 없을 때만 높은 기단을 쓴다.
 */
export function tryVillage(t: KoreaTerrain, raw: KoreaRaw, zone: number, at?: { x: number; z: number }): Trial {
  const region = zoneRegion(raw, zone), fails: string[] = [], buildings: TrialBuilding[] = [];
  const s = at ?? siteInZone(t, raw, zone) ?? siteInZone(t, raw, zone, V.smallR);
  const out: Trial = { zone, name: SETTLE_ZONES[zone].name, region, x: s?.x ?? 0, z: s?.z ?? 0, buildings, room: 0, fails };
  if (!s) { fails.push('마을 터를 못 찾음'); return out; }
  const L = new LocalLand(t, s.x, s.z), occ = new Occupancy(L as unknown as Terrain);
  const uses = new Map<string, number>();
  const put = (id: string, variant: string | undefined, x0: number, z0: number, r0: number, r1: number, ok: (x: number, z: number) => boolean) => {
    const def = Registry.building(id), uid = buildings.length + 1;
    for (const podium of [false, true]) {
      const got = spiral(x0, z0, r0, r1, V.step, (x, z) => {
        if (!ok(x, z)) return null;
        for (let k = 0; k < 8; k++) {
          const rot = (k * Math.PI) / 4, fp: Footprint = occ.footprint(def, variant, uid, x, z, rot), e = occ.evaluate(fp, -1, { podium });
          if (e.ok) return { fp, e };
          uses.set(e.reason, (uses.get(e.reason) ?? 0) + 1);
        }
        return null;
      });
      if (got) { occ.occupy(uid, got.fp); buildings.push({ id, variant, x: got.fp.x, z: got.fp.z, y: got.e.baseY, rot: got.fp.rot, podium: got.e.podium ? true : undefined }); return got.fp; }
    }
    fails.push(`${def.name}: ${[...uses].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '닿을 수 있는 자리 없음'}`); uses.clear();
    return null;
  };
  const hall = put('gwana', undefined, 0, 0, 0, V.hallR, () => true);
  if (!hall) return out;
  const reach = L.reach(...(hall.clear[0] as [number, number]));
  const apart = (x: number, z: number, d: number) => buildings.every((b) => Math.hypot(b.x - x, b.z - z) >= d);
  for (let i = 0; i < V.houses; i++) put('choga_house', V.variants[i % V.variants.length], hall.x, hall.z, 14, V.houseR, (x, z) => apart(x, z, V.gap) && reach(x, z));
  // 밭: 계단을 쌓지 않아도 되는 비탈
  const [fw, fd] = V.field, S: P2[] = [];
  for (let b = -fd / 2; b <= fd / 2; b += 2) for (let a = -fw / 2; a <= fw / 2; a += 2) S.push([a, b]);
  const f = spiral(hall.x, hall.z, 20, V.fieldR, V.step, (x, z) => {
    if (!reach(x, z)) return null;
    for (const rot of [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4]) {
      const poly = polyToWorld([[-fw / 2, -fd / 2], [fw / 2, -fd / 2], [fw / 2, fd / 2], [-fw / 2, fd / 2]], x, z, rot), pts = polyToWorld(S, x, z, rot);
      if (pts.some(([a, b]) => !L.inBounds(a, b, 4) || L.isWater(a, b)) || occ.firstHit(poly, ['core', 'clear'])) continue;
      let gx = 0, gz = 0, xx = 0, zz = 0, xz = 0;
      for (const [a, b] of pts) { const h = L.heightAt(a, b), u = a - x, v = b - z; gx += u * h; gz += v * h; xx += u * u; zz += v * v; xz += u * v; }
      const D = xx * zz - xz * xz, slope = Math.hypot((gx * zz - gz * xz) / D, (gz * xx - gx * xz) / D);
      if (slope <= FIELD_SLOPE.dryfield) return { poly, slope };
    }
    return null;
  });
  if (f) { occ.occupyPoly(1000, f.poly); out.field = f; } else fails.push('밭: 완만한 자리가 없음');
  const camp = put('lumber_camp', undefined, hall.x, hall.z, 24, V.campR, (x, z) => apart(x, z, V.gap) && reach(x, z) && L.trees(x, z, V.treeR) >= V.trees);
  if (camp) out.campDist = Math.hypot(camp.x - hall.x, camp.z - hall.z);
  const house = Registry.building('choga_house'), g = V.gap;
  for (let b = -V.growR; b <= V.growR; b += g) for (let a = -V.growR; a <= V.growR; a += g) {
    const x = hall.x + a, z = hall.z + b;
    if (Math.hypot(a, b) > V.growR || !L.inBounds(x, z, 12) || !apart(x, z, g) || !reach(x, z)) continue;
    for (let k = 0; k < 4; k++) { const fp = occ.footprint(house, 'ilja', 1, x, z, (k * Math.PI) / 4); if (occ.evaluate(fp).ok) { occ.occupy(2000 + out.room++, fp); break; } }
  }
  return out;
}
/** 관북·관동의 모든 정착 지대 */
export function tryVillages(t: KoreaTerrain, raw: KoreaRaw): Trial[] {
  const want = V.regions.map((id) => REGIONS.findIndex((r) => r.id === id) + 1);
  return SETTLE_ZONES.map((_, i) => i).filter((i) => want.includes(zoneRegion(raw, i))).map((i) => tryVillage(t, raw, i)).sort((a, b) => a.region - b.region);
}
