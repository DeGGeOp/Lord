import { CAMPAIGN, ROUTES, otherEnd, routesOf, type RouteDef } from '../data/campaign';
import type { Army } from './types';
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
  if (world) {
    const p = world.march(...world.hallAt(from), to);
    if (!p || (p.sea && isWinter(day))) return null;
    return [marchRoute(p, from, to)];
  }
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
export const adjacent = (a: string, b: string) => world ? world.neighbors(a).includes(b) : ROUTES.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));

// ── AI 배치용 거친 지형 (시드로 다시 만든다 · 최근 셋만 둔다) ──
/** 한반도 한 장에서 벌이는 판: 지역마다 지도 위 제 고을 자리의 땅을 쓴다 (korea/OpenWorld) */
export interface CoarseWorld {
  coarse(region: string): Terrain;
  hall(region: string): [number, number];
  /** 굵은 길 칸 한 변 (m) */
  readonly cell: number;
  /** 지도 좌표의 관아 자리 */
  hallAt(region: string): [number, number];
  /** 지도 위 자리에서 그 고을까지의 길 (못 가면 null) */
  march(x: number, z: number, to: string): March | null;
  /** 국경을 맞댄 지역 (바닷길로 이어진 섬 포함) */
  neighbors(region: string): string[];
  /** 그 고을 좌표의 자리: 기울기 (물이면 Infinity) — 2m 칸마다 기억해 둔다 */
  slope(region: string, x: number, z: number): number;
  /** 그 고을 좌표의 자리가 제 지역 땅인가 (국경을 넘지 않나) */
  owns(region: string, x: number, z: number): boolean;
  /** 다스리는 고을의 실제 지도 안인가 (여기 들면 부대가 실제 병사가 된다) */
  inside(region: string, x: number, z: number): boolean;
  regionId(n: number): string | null;
}
/** 땅 위 행군 길: 점마다 지도 자리 · 거기까지 거리(m)·날·겨울 날 · 지역 번호 */
export interface March { x: Float32Array; z: Float32Array; m: Float32Array; day: Float32Array; win: Float32Array; reg: Uint8Array; sea: boolean; via: string[]; days: number; length: number }
/** 길 위 자리: 걸린 날(보통 철) → [x, z, 거리, 점 번호] */
export function marchAt(p: March, day: number, key: 'day' | 'm' = 'day'): { x: number; z: number; m: number; i: number } {
  const a = p[key]; let lo = 0, hi = a.length - 1;
  if (day <= 0) return { x: p.x[0], z: p.z[0], m: 0, i: 0 };
  if (day >= a[hi]) return { x: p.x[hi], z: p.z[hi], m: p.m[hi], i: hi };
  while (hi - lo > 1) { const q = (lo + hi) >> 1; if (a[q] <= day) lo = q; else hi = q; }
  const f = (day - a[lo]) / Math.max(1e-9, a[hi] - a[lo]);
  return { x: p.x[lo] + (p.x[hi] - p.x[lo]) * f, z: p.z[lo] + (p.z[hi] - p.z[lo]) * f, m: p.m[lo] + (p.m[hi] - p.m[lo]) * f, i: lo };
}
/** 땅 위 길이 있는 판인가 */
export const openLand = () => world;
/** 땅 위 길을 길 하나(RouteDef)로 — 걸리는 날·겨울·뱃길을 같은 방식으로 다룬다 */
export function marchRoute(p: March, a: string, b: string): RouteDef {
  return { id: MARCH_ID, a, b, kind: p.sea ? 'sea' : 'land', days: p.days, winter: p.sea ? 0 : p.win[p.win.length - 1] / Math.max(1e-6, p.days), name: p.via.length ? p.via.join(' · ') : '큰길' };
}
export const MARCH_ID = 'march';
/** 부대가 걷는 땅 위 길 (걷는 중이 아니거나 땅 위 길이 없는 판이면 null) */
export const marchOf = (a: Army): March | null => (world && a.route === MARCH_ID && a.pos && a.to ? world.march(a.pos[0], a.pos[1], a.to) : null);
/** 부대가 지금 걷는 길 하나 */
export function legOf(a: Army): RouteDef | undefined {
  if (a.route !== MARCH_ID) return a.route ? routeById(a.route) : undefined;
  const p = marchOf(a);
  return p ? marchRoute(p, a.from!, a.to!) : undefined;
}
/** 부대의 지도 위 자리 (more = 마지막 셈 뒤로 흐른 날 — 화면을 부드럽게) */
export function armyAt(a: Army, more = 0, speed = 1, day = 0): { x: number; z: number; m: number; i: number } | null {
  if (!world) return null;
  const p = marchOf(a);
  if (p) return marchAt(p, Math.min(1, a.t! + (more * speed) / Math.max(0.01, routeDays(marchRoute(p, '', ''), day))) * p.days);
  const [x, z] = a.pos ?? world.hallAt(a.at);
  return { x, z, m: 0, i: 0 };
}
/** 이웃 고을까지 평균 행군 일수 */
export function meanDays(region: string): number {
  const d = world ? world.neighbors(region).map((b) => findPath(region, b, 0)?.reduce((s, r) => s + r.days, 0) ?? 0).filter((v) => v > 0) : routesOf(region).map((r) => r.days);
  return d.length ? d.reduce((s, v) => s + v, 0) / d.length : 0;
}
let world: CoarseWorld | null = null;
export const setCoarseWorld = (w: CoarseWorld | null) => { world = w; };
const cache = new Map<string, Terrain>();
export function coarseTerrain(region: string, seed: number): Terrain {
  if (world) return world.coarse(region);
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
  if (world) return world.hall(region);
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
