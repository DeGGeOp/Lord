import { mulberry32 } from '../core/rng';
import { OCCUPY_RULES } from '../data/occupancy';
import { FERRIES, ISLANDS, KOREA, PASSES, PEAKS } from '../data/koreaWorld';
import { settleGrow } from '../data/worldSizes';
import { SETTLE_ZONES } from '../data/settlements';
import { KoreaTerrain, lonLat, zoneRegion, type KoreaRaw, type KoreaVectors, type Pad } from './KoreaTerrain';

/** 동경·북위 → 지도 자리 (m) */
export function geo(t: KoreaTerrain, lon: number, lat: number): [number, number] {
  const [x, z] = lonLat(lon, lat);
  return [x * t.km, z * t.km];
}
export interface Place { kind: 'pass' | 'ferry' | 'peak' | 'isle' | 'zone'; name: string; x: number; z: number; y: number; dir: number }

/** 고개·나루·산을 실제 자리 둘레에서 알맞은 땅으로 옮긴다 (고개 = 낮은 목, 나루 = 물가, 산 = 꼭대기) */
export function findPlaces(t: KoreaTerrain): Place[] {
  const out: Place[] = [], step = 4;
  const scan = (x0: number, z0: number, r: number, score: (x: number, z: number) => number): [number, number] => {
    let b = -Infinity, bx = x0, bz = z0;
    for (let z = z0 - r; z <= z0 + r; z += step) for (let x = x0 - r; x <= x0 + r; x += step) { const s = score(x, z); if (s > b) { b = s; bx = x; bz = z; } }
    return [bx, bz];
  };
  for (const [name, lon, lat] of PASSES) {
    const [x0, z0] = geo(t, lon, lat), r = Math.min(120, 9 * t.km), g = 26;
    // 안장: 한 방향으로는 높고 엇갈린 방향으로는 낮은 자리
    let dir = 0;
    const sad = (x: number, z: number) => {
      const h = t.heightAt(x, z); let best = -99, d0 = 0;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 4, c = Math.cos(a) * g, s = Math.sin(a) * g;
        const up = Math.min(t.heightAt(x + c, z + s), t.heightAt(x - c, z - s)) - h, dn = h - Math.max(t.heightAt(x - s, z + c), t.heightAt(x + s, z - c));
        const v = Math.min(up, 12) + Math.min(dn, 8); if (v > best) { best = v; d0 = a; }
      }
      dir = d0; return best - Math.hypot(x - x0, z - z0) * 0.06;
    };
    const [x, z] = scan(x0, z0, r, sad); sad(x, z);
    out.push({ kind: 'pass', name, x, z, y: t.heightAt(x, z), dir });
  }
  for (const [name, lon, lat, sea] of FERRIES) {
    const [x0, z0] = geo(t, lon, lat), r = 16 * t.km;
    const [x, z] = scan(x0, z0, r, (x, z) => {
      const h = t.heightAt(x, z); if (h < 0.4) return -1e6;
      const far = Math.hypot(x - x0, z - z0) * 0.4;
      if (sea) return -Math.abs(t.coast(x, z) - 12) - far;
      const v = t.river(x, z); return v.edge < 1 || v.edge > 60 ? -1e5 - far : v.w * 3 - Math.abs(v.edge - 5) - far;
    });
    out.push({ kind: 'ferry', name, x, z, y: t.heightAt(x, z), dir: 0 });
  }
  for (const [name, lon, lat] of PEAKS) {
    const [x0, z0] = geo(t, lon, lat), [x, z] = scan(x0, z0, 9 * t.km, (x, z) => t.heightAt(x, z) - Math.hypot(x - x0, z - z0) * 0.1);
    out.push({ kind: 'peak', name, x, z, y: t.heightAt(x, z), dir: 0 });
  }
  for (const [name, lon, lat] of ISLANDS) { const [x, z] = geo(t, lon, lat); out.push({ kind: 'isle', name, x, z: z + 1.2 * t.km, y: Math.max(0, t.heightAt(x, z)), dir: 0 }); }
  for (const q of SETTLE_ZONES) { const p = q.p.map(([a, b]) => geo(t, a, b)), x = p.reduce((s, c) => s + c[0], 0) / p.length, z = p.reduce((s, c) => s + c[1], 0) / p.length; out.push({ kind: 'zone', name: q.name, x, z, y: Math.max(0, t.heightAt(x, z)), dir: 0 }); }
  return out;
}

/** 마을 터를 고르는 자리: 가운데(m)와 둘레, 맞는 칸인지 */
interface Search { x: number; z: number; R: number; ok: (x: number, z: number) => boolean }
function bestSite(t: KoreaTerrain, region: number, q: Search, r: number): Pad | null {
  let best = -Infinity, out: Pad | null = null;
  const g = Math.max(10, q.R / 24);
  for (let z = -q.R; z <= q.R; z += g) for (let x = -q.R; x <= q.R; x += g) {
    const px = q.x + x, pz = q.z + z;
    if (t.regionAt(px, pz) !== region || t.coast(px, pz) < r * 1.6 || !q.ok(px, pz)) continue;
    let lo = 1e9, hi = -1e9, wet = false;
    for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7]]) {
      const h = t.heightAt(px + a, pz + b); lo = Math.min(lo, h); hi = Math.max(hi, h);
      if (t.river(px + a, pz + b).edge < 4) wet = true;
    }
    // 터 안을 지나는 개울까지 촘촘히 살핀다
    for (let k = 0; k < 36 && !wet; k++) { const d = r * (0.4 + 0.4 * (k % 3)), a = (k * Math.PI) / 18; if (t.river(px + Math.cos(a) * d, pz + Math.sin(a) * d).edge < 10) wet = true; }
    if (wet || lo < 1) continue;
    let edge = 0;   // 국경이 가까우면 덜 좋다
    for (const k of [3, 6]) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (t.regionAt(px + a * r * k, pz + b * r * k) !== region) edge += 6 / k;
    let water = 200;
    for (let d = r; d < 200; d += 24) if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => t.river(px + a * d, pz + b * d).edge < 0)) { water = d; break; }
    // 마을이 자랄 둘레까지 평평한지
    let wide = 0; for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; wide += Math.min(8, Math.abs(t.heightAt(px + Math.cos(a) * r * 2.4, pz + Math.sin(a) * r * 2.4) - t.heightAt(px, pz))); }
    const s = -(hi - lo) * 3 - wide * 0.5 - (Math.hypot(x, z) / q.R) * 14 - water * 0.06 - edge * 5;
    if (s > best) { best = s; out = { x: px, z: pz, r, y: t.heightAt(px, pz) * 0.4 + ((hi + lo) / 2) * 0.6 }; }
  }
  return out;
}

/** 지대 하나에서 가장 좋은 마을 터 */
export function siteInZone(t: KoreaTerrain, raw: KoreaRaw, i: number, r: number = KOREA.siteR): Pad | null {
  const q = SETTLE_ZONES[i], p = q.p.map(([a, b]) => geo(t, a, b)), x = p.reduce((s, c) => s + c[0], 0) / p.length, z = p.reduce((s, c) => s + c[1], 0) / p.length;
  const R = Math.max(...p.map((c) => Math.hypot(c[0] - x, c[1] - z))) + q.r * 1.7 * t.km * settleGrow(t.km / 1000);
  return bestSite(t, zoneRegion(raw, i), { x, z, R, ok: (a, b) => t.settleAt(a, b) > 0.35 && t.zoneAt(a, b) === i + 1 }, r);
}
/** 지역마다 시작 자리: 감영이 있던 정착 지대, 없으면 그 지역의 다른 지대, 그래도 없으면 지역 한가운데 */
export function findSites(t: KoreaTerrain, raw: KoreaRaw): Pad[] {
  const v = raw.v, zones = SETTLE_ZONES.map((q, i) => ({ q, i, region: zoneRegion(raw, i) }));
  return v.ids.map((id, i) => {
    for (const c of zones.filter((o) => o.region === i + 1).sort((a, b) => Number(!!b.q.seat) - Number(!!a.q.seat) || b.q.r - a.q.r)) { const s = siteInZone(t, raw, c.i); if (s) return s; }
    const [cx, cz] = v.regions[id].c, x = cx * t.km, z = cz * t.km;
    return bestSite(t, i + 1, { x, z, R: Math.min(55, Math.sqrt(v.regions[id].km2) * 0.28) * t.km, ok: () => true }, KOREA.siteR) ?? { x, z, r: KOREA.siteR, y: Math.max(2, t.heightAt(x, z)) };
  });
}
/** 자리 둘레 rad(m) 안에서 초가집 터가 들어가는 땅 (m²) */
export function flatAround(t: KoreaTerrain, x: number, z: number, rad: number): number {
  let ok = 0, n = 0; const g = 12;
  for (let b = -rad; b <= rad; b += g) for (let a = -rad; a <= rad; a += g) if (Math.hypot(a, b) <= rad) { n++; if (fits(t, x + a, z + b, 0)) ok++; }
  return (ok / n) * Math.PI * rad * rad;
}
/** 초가집 터가 지금 게임의 배치 기준(경사·터와의 높이 차·물)에 맞는지 */
function fits(t: KoreaTerrain, cx: number, cz: number, a: number): boolean {
  const { w, d } = KOREA.buildTest, step = 3, c = Math.cos(a), s = Math.sin(a), hs: number[] = [];
  for (let u = -w / 2; u <= w / 2; u += step) for (let e = -d / 2; e <= d / 2; e += step) {
    const x = cx + u * c - e * s, z = cz + u * s + e * c, h = t.heightAt(x, z);
    if (h < 0.3 || t.river(x, z).edge < 1 || Math.hypot(t.heightAt(x + 1, z) - h, t.heightAt(x, z + 1) - h) > OCCUPY_RULES.maxSlope) return false;
    hs.push(h);
  }
  const pad = hs.reduce((m, h) => m + h, 0) / hs.length;
  return hs.every((h) => Math.abs(h - pad) <= OCCUPY_RULES.maxHeightDiff);
}
/** 지역마다 정착 지대 수와 넓이 (km², 게임) */
export function settleStats(t: KoreaTerrain): { count: number; km2: number }[] {
  const ids = Array.from({ length: 9 }, () => new Set<number>()), n = new Array<number>(9).fill(0);
  t.p.reg.forEach((r, k) => { if (r > 0 && r < 10 && t.p.settle[k] > 0.5) { n[r - 1]++; ids[r - 1].add(t.p.zone[k]); } });
  return n.map((c, i) => ({ count: SETTLE_ZONES.filter((_, z) => ids[i].has(z + 1)).length, km2: c * (t.km / 1000) ** 2 }));
}

/** 지역마다 '건물을 지을 수 있는 땅' 비율: 지금 게임의 배치 기준(경사·터와의 높이 차·물)으로 무작위 자리에 초가집 터를 놓아 본다 */
export function buildableShare(t: KoreaTerrain, v: KoreaVectors): number[] {
  const { tries } = KOREA.buildTest, ok = v.ids.map(() => 0), n = v.ids.map(() => 0), rand = mulberry32(KOREA.seed);
  // 지역마다 제 칸(실제 1km²)에서 고르게 뽑는다
  const cells = v.ids.map((): number[] => []);
  t.p.reg.forEach((r, k) => { if (r > 0 && r < 10) cells[r - 1].push(k); });
  cells.forEach((list, i) => {
    for (let q = 0; q < tries; q++) {
      const k = list[Math.floor(rand() * list.length)], cx = ((k % t.p.w) + rand() - 0.5 + t.p.x0) * t.km, cz = (Math.floor(k / t.p.w) + rand() - 0.5 + t.p.z0) * t.km;
      if (t.coast(cx, cz) < 0) continue;   // 바닷가 칸의 바다 쪽
      n[i]++;
      if (fits(t, cx, cz, rand() * Math.PI)) ok[i]++;
    }
  });
  return ok.map((o, i) => o / Math.max(1, n[i]));
}

/** 크기 안마다 보고하는 표 */
export interface SizeRow { id: string; name: string; km2: number; vsGame: number; vsML: number; villagePct: number }
export function sizeTable(v: KoreaVectors, names: string[], scale: number, walk: number, day: number, sites?: Pad[]) {
  const km = 1000 * scale, k2 = scale * scale, C = KOREA.compare;
  const all = v.ids.map((id, i): SizeRow => {
    const a = v.regions[id].km2 * k2;
    return { id, name: names[i], km2: a, vsGame: a / C.game, vsML: a / C.manorLords, villagePct: ((0.12 * 0.1) / a) * 100 };
  });
  const land = all.reduce((s, r) => s + r.km2, 0);
  const c = sites?.map((s) => [s.x, s.z]) ?? v.ids.map((id) => v.regions[id].c.map((q) => q * km));
  const walks = c.map((a) => c.map((b) => { const m = Math.hypot(a[0] - b[0], a[1] - b[1]) * KOREA.detour; return { m, sec: m / walk, days: m / walk / day }; }));
  return { ns: KOREA.realLength * scale, ew: 0, land, vsGame: land / C.game, vsML: land / C.manorLords, regions: all, walks };
}
