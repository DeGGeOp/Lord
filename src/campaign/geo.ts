import { CAMPAIGN, ROUTES, otherEnd, routesOf, type RouteDef } from '../data/campaign';
import { KOREA_SHAPES } from '../data/koreaMap';
import { LANDS } from '../data/land';
import { MAP } from '../data/map';
import { Terrain } from '../world/Terrain';
import { startCandidates } from '../world/StartSite';

/** 지도(SVG) 위 지역 가운데 (이름표 자리) — 관문 방향·부대 말 자리 */
export const regionPoint = (id: string): [number, number] => KOREA_SHAPES[id]?.label ?? [0, 0];

export const isWinter = (day: number) => Math.floor(day / CAMPAIGN.season) % 4 === CAMPAIGN.winterSeason;

/** 길 하나를 지나는 날 (겨울이면 배율, 막히면 Infinity) */
export function routeDays(r: RouteDef, day: number): number {
  if (!isWinter(day)) return r.days;
  return r.winter <= 0 ? Infinity : r.days * r.winter;
}

/** 지역 사이 가장 빠른 길 (데이크스트라) — [길 id들], 못 가면 null */
export function findPath(from: string, to: string, day: number, ok: (region: string) => boolean = () => true): RouteDef[] | null {
  if (from === to) return [];
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, RouteDef>();
  const open = new Set<string>([from]);
  while (open.size) {
    let cur = '', best = Infinity;
    for (const k of open) { const d = dist.get(k)!; if (d < best) { best = d; cur = k; } }
    open.delete(cur);
    if (cur === to) break;
    for (const r of routesOf(cur)) {
      const n = otherEnd(r, cur);
      if (n !== to && !ok(n)) continue;
      const d = best + routeDays(r, day);
      if (!Number.isFinite(d)) continue;
      if (d < (dist.get(n) ?? Infinity)) { dist.set(n, d); prev.set(n, r); open.add(n); }
    }
  }
  if (!prev.has(to)) return null;
  const out: RouteDef[] = [];
  let k = to;
  while (k !== from) { const r = prev.get(k)!; out.unshift(r); k = otherEnd(r, k); }
  return out;
}

export const routeById = (id: string) => ROUTES.find((r) => r.id === id);

/** 길로 이웃한 두 지역인가 */
export const adjacent = (a: string, b: string) => ROUTES.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));

// ── AI 배치용 거친 지형 (시드로 다시 만든다 · 최근 셋만 둔다) ──
/** 한반도 한 장에서 벌이는 판: 지역마다 지도 위 제 고을 자리의 땅을 쓴다 (korea/OpenWorld) */
export interface CoarseWorld { coarse(region: string): Terrain; hall(region: string): [number, number] }
let open: CoarseWorld | null = null;
export const setCoarseWorld = (w: CoarseWorld | null) => { open = w; };
const cache = new Map<string, Terrain>();
export function coarseTerrain(region: string, seed: number): Terrain {
  if (open) return open.coarse(region);
  const key = `${region}:${seed}`;
  let t = cache.get(key);
  if (t) { cache.delete(key); cache.set(key, t); return t; }
  t = new Terrain({ seed, size: MAP.size, cell: CAMPAIGN.aiTerrainCell, land: LANDS[region] });
  cache.set(key, t);
  while (cache.size > 10) cache.delete(cache.keys().next().value as string);
  return t;
}
/** 거친 지형에서 고른 관아 자리 (시작 자리 후보 첫째) */
export function hallSite(region: string, seed: number): [number, number] {
  if (open) return open.hall(region);
  const t = coarseTerrain(region, seed);
  for (const k of [1, 1.4, 2, 3]) { const c = startCandidates(t, k)[0]; if (c) return c; }
  return [0, 0];
}

/**
 * 지역 지도 위 관문 자리 (활성 지역 — 실제 지형):
 * 뭍길·나루는 이웃 지역 쪽 지도 가장자리에서 물·비탈을 피해 가장자리를 따라 찾고,
 * 뱃길은 그 쪽으로 가다 처음 만나는 바닷가 (나루터).
 */
export function gatePos(t: Terrain, region: string, r: RouteDef, from: [number, number]): [number, number] {
  const G = CAMPAIGN.gate, H = t.homeHalf - G.inset;
  const a = regionPoint(region), b = regionPoint(otherEnd(r, region));
  let dx = b[0] - a[0], dz = b[1] - a[1];
  const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  const okLand = (x: number, z: number) => !t.isWater(x, z) && t.slopeAt(x, z) < G.maxSlope;
  if (r.kind === 'sea' || t.land?.island) {
    // 시작 자리에서 그 쪽으로 걸어가며 바다 깊이가 dockDepth를 넘는 첫 뭍
    let px = from[0], pz = from[1];
    for (let s = 0; s < t.homeSize; s += 4) {
      const x = from[0] + dx * s, z = from[1] + dz * s;
      if (Math.abs(x) > H || Math.abs(z) > H) break;
      const d = t.seaDepth(x, z);
      if (d > CAMPAIGN.dockDepth) break;
      if (!t.isWater(x, z)) { px = x; pz = z; }
    }
    return [px, pz];
  }
  const k = H / Math.max(Math.abs(dx), Math.abs(dz));
  const ex = dx * k, ez = dz * k;
  // 가장자리를 따라 (어느 변인지에 따라 x 또는 z로) 미끄러지며 찾는다
  const alongX = Math.abs(ez) >= H - 1e-3;
  for (let s = 0; s <= G.search; s += G.step) {
    for (const sg of s ? [1, -1] : [1]) {
      const x = alongX ? Math.max(-H, Math.min(H, ex + sg * s)) : ex;
      const z = alongX ? ez : Math.max(-H, Math.min(H, ez + sg * s));
      if (okLand(x, z)) return [x, z];
    }
  }
  return [ex, ez];
}
