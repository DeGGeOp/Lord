import { mulberry32 } from '../core/rng';
import { OCCUPY_RULES } from '../data/occupancy';
import { FERRIES, ISLANDS, KOREA, PASSES, PEAKS } from '../data/koreaWorld';
import { KoreaTerrain, lonLat, type KoreaVectors, type Pad } from './KoreaTerrain';

/** 동경·북위 → 지도 자리 (m) */
export function geo(t: KoreaTerrain, lon: number, lat: number): [number, number] {
  const [x, z] = lonLat(lon, lat);
  return [x * t.km, z * t.km];
}
export interface Place { kind: 'pass' | 'ferry' | 'peak' | 'isle'; name: string; x: number; z: number; y: number; dir: number }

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
  return out;
}

/** 지역 가운데 가까이에서 마을 표본을 세울 평평하고 물 가까운 자리 (둥근 터) */
export function findSites(t: KoreaTerrain, v: KoreaVectors): Pad[] {
  return v.ids.map((id, i) => {
    const [cx, cz] = v.regions[id].c, R = Math.min(55, Math.sqrt(v.regions[id].km2) * 0.28) * t.km, r = 62;
    let best = -Infinity, bx = cx * t.km, bz = cz * t.km, by = 0;
    const g = Math.max(12, R / 26);
    for (let z = -R; z <= R; z += g) for (let x = -R; x <= R; x += g) {
      const px = cx * t.km + x, pz = cz * t.km + z;
      if (t.regionAt(px, pz) !== i + 1 || t.coast(px, pz) < r * 1.6) continue;
      let lo = 1e9, hi = -1e9, wet = false;
      for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7]]) {
        const h = t.heightAt(px + a, pz + b); lo = Math.min(lo, h); hi = Math.max(hi, h);
        if (t.river(px + a, pz + b).edge < 4) wet = true;
      }
      // 터 안을 지나는 개울까지 촘촘히 살핀다
      for (let k = 0; k < 36 && !wet; k++) { const d = r * (0.4 + 0.4 * (k % 3)), q = (k * Math.PI) / 18; if (t.river(px + Math.cos(q) * d, pz + Math.sin(q) * d).edge < 10) wet = true; }
      if (wet || lo < 1) continue;
      let edge = 0;   // 국경이 가까우면 덜 좋다
      for (const k of [3, 6]) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (t.regionAt(px + a * r * k, pz + b * r * k) !== i + 1) edge += 6 / k;
      let water = 200;
      for (let d = r; d < 200; d += 24) if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => t.river(px + a * d, pz + b * d).edge < 0)) { water = d; break; }
      const s = -(hi - lo) * 3 - Math.hypot(x, z) / R * 14 - water * 0.06 - edge * 5;
      if (s > best) { best = s; bx = px; bz = pz; by = t.heightAt(px, pz) * 0.4 + ((hi + lo) / 2) * 0.6; }
    }
    if (best === -Infinity) by = Math.max(2, t.heightAt(bx, bz));
    return { x: bx, z: bz, r, y: by };
  });
}

/** 지역마다 '건물을 지을 수 있는 땅' 비율: 지금 게임의 배치 기준(경사·터와의 높이 차·물)으로 무작위 자리에 초가집 터를 놓아 본다 */
export function buildableShare(t: KoreaTerrain, v: KoreaVectors): number[] {
  const { w, d, tries } = KOREA.buildTest, step = 3, ok = v.ids.map(() => 0), n = v.ids.map(() => 0), rand = mulberry32(KOREA.seed);
  // 지역마다 제 칸(실제 1km²)에서 고르게 뽑는다
  const cells = v.ids.map((): number[] => []);
  t.p.reg.forEach((r, k) => { if (r > 0 && r < 10) cells[r - 1].push(k); });
  cells.forEach((list, i) => {
    for (let q = 0; q < tries; q++) {
      const k = list[Math.floor(rand() * list.length)], cx = ((k % t.p.w) + rand() - 0.5 + t.p.x0) * t.km, cz = (Math.floor(k / t.p.w) + rand() - 0.5 + t.p.z0) * t.km;
      if (t.coast(cx, cz) < 0) continue;   // 바닷가 칸의 바다 쪽
      n[i]++;
      const a = rand() * Math.PI, c = Math.cos(a), s = Math.sin(a), hs: number[] = [];
      let fail = false;
      for (let u = -w / 2; u <= w / 2 && !fail; u += step) for (let e = -d / 2; e <= d / 2; e += step) {
        const x = cx + u * c - e * s, z = cz + u * s + e * c, h = t.heightAt(x, z);
        if (h < 0.3 || t.river(x, z).edge < 1 || Math.hypot(t.heightAt(x + 1, z) - h, t.heightAt(x, z + 1) - h) > OCCUPY_RULES.maxSlope) { fail = true; break; }
        hs.push(h);
      }
      if (fail) continue;
      const pad = hs.reduce((m, h) => m + h, 0) / hs.length;
      if (hs.every((h) => Math.abs(h - pad) <= OCCUPY_RULES.maxHeightDiff)) ok[i]++;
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
