import { CAMPAIGN, type RouteDef } from '../data/campaign';
import type { Army } from './types';
import type { Terrain } from '../world/Terrain';

export const isWinter = (day: number) => Math.floor(day / CAMPAIGN.season) % 4 === CAMPAIGN.winterSeason;

/** 길 하나를 지나는 날 (겨울이면 배율, 막히면 Infinity) */
export function routeDays(r: RouteDef, day: number): number {
  if (!isWinter(day)) return r.days;
  return r.winter <= 0 ? Infinity : r.days * r.winter;
}

/** 두 고을 사이 길 (못 가면 null — 겨울 뱃길) */
export function findPath(from: string, to: string, day: number): RouteDef | null {
  const p = world.march(...world.hallAt(from), to);
  return !p || (p.sea && isWinter(day)) ? null : marchRoute(p, from, to);
}

/** 길로 이웃한 두 지역인가 */
export const adjacent = (a: string, b: string) => world.neighbors(a).includes(b);

/** 한반도 지도에서 간추린 셈이 쓰는 것: 지역마다 지도 위 제 고을 자리의 땅 (korea/OpenWorld) */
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
  /** 고을 둘레를 강으로 가른 땅과 다리 놓을 만한 자리 (없으면 강을 따지지 않는다) */
  shore?(region: string): Shore;
}
/** 강 한쪽 땅: 쓸 만한 평지 · 숲 · 산 (칸) · 관아에서 가장 가까운 평지 (m). 0 = 관아 쪽, 1~ = 건너편 */
export interface Bank { id: number; flat: number; wood: number; hill: number; near: number }
/** 다리나 나루를 놓을 만한 자리 (지도 좌표): (dx, dz)는 a쪽에서 b쪽으로 건너가는 쪽 · far = 관아까지 (m) */
export interface BankSpot { x: number; z: number; dx: number; dz: number; w: number; depth: number; river: string; a: number; b: number; ford: boolean; far: number }
export interface Shore { /** 이 자리(고을 좌표)가 강 어느 쪽인가 (-1 물) */ at(x: number, z: number): number; list: Bank[]; spots: BankSpot[] }
/**
 * 행군 길이 강을 건너는 곳. 점 i-1이 이쪽 물가, 점 i가 건너편 물가다. base = 길을 잡을 때 본 날 (다리·큰물에 따라 달라진다 — campaign/cross)
 * (dx, dz) = 건너가는 쪽 · name = 여울·나루가 있는 강 이름 또는 나루 이름
 */
export interface MarchCross { i: number; base: number; kind: 'ford' | 'ferry' | 'wide'; river: string; name: string; x: number; z: number; w: number; dx: number; dz: number; reg: number }
/** 땅 위 행군 길: 점마다 지도 자리 · 거기까지 거리(m)·날·겨울 날 · 지역 번호 · 강을 건너는 곳들 */
export interface March { x: Float32Array; z: Float32Array; m: Float32Array; day: Float32Array; win: Float32Array; reg: Uint8Array; sea: boolean; via: string[]; days: number; length: number; cross: MarchCross[] }
/** 길 위 자리: 걸린 날(보통 철) → [x, z, 거리, 점 번호] */
export function marchAt(p: March, day: number, key: 'day' | 'm' = 'day'): { x: number; z: number; m: number; i: number } {
  const a = p[key]; let lo = 0, hi = a.length - 1;
  if (day <= 0) return { x: p.x[0], z: p.z[0], m: 0, i: 0 };
  if (day >= a[hi]) return { x: p.x[hi], z: p.z[hi], m: p.m[hi], i: hi };
  while (hi - lo > 1) { const q = (lo + hi) >> 1; if (a[q] <= day) lo = q; else hi = q; }
  const f = (day - a[lo]) / Math.max(1e-9, a[hi] - a[lo]);
  return { x: p.x[lo] + (p.x[hi] - p.x[lo]) * f, z: p.z[lo] + (p.z[hi] - p.z[lo]) * f, m: p.m[lo] + (p.m[hi] - p.m[lo]) * f, i: lo };
}
/** 한반도 지도 (부대 길 · 고을 자리) */
export const openLand = () => world;
/** 땅 위 길을 길 하나(RouteDef)로 — 걸리는 날·겨울·뱃길을 같은 방식으로 다룬다 */
export function marchRoute(p: March, a: string, b: string): RouteDef {
  return { id: MARCH_ID, a, b, kind: p.sea ? 'sea' : 'land', days: p.days, winter: p.sea ? 0 : p.win[p.win.length - 1] / Math.max(1e-6, p.days), name: p.via.length ? p.via.join(' · ') : '큰길' };
}
export const MARCH_ID = 'march';
/** 부대가 걷는 땅 위 길 (걷는 중이 아니면 null) */
export const marchOf = (a: Army): March | null => (a.route === MARCH_ID && a.pos && a.to ? world.march(a.pos[0], a.pos[1], a.to) : null);
/** 부대가 지금 걷는 길 하나 */
export function legOf(a: Army): RouteDef | undefined {
  const p = marchOf(a);
  return p ? marchRoute(p, a.from!, a.to!) : undefined;
}
/** 부대의 지도 위 자리 (more = 마지막 셈 뒤로 흐른 날 — 화면을 부드럽게) */
export function armyAt(a: Army, more = 0, speed = 1, day = 0): { x: number; z: number; m: number; i: number } {
  if (a.post) { const q = a.post, k = Math.min(1, q.t + more / q.days); return { x: q.from[0] + (q.x - q.from[0]) * k, z: q.from[1] + (q.z - q.from[1]) * k, m: 0, i: 0 }; }
  const p = marchOf(a);
  if (p) {
    // 강을 건너는 동안에는 그 강의 날로 간다 (기다리면 제자리)
    const q = a.over && p.cross.find((c) => c.i === a.over!.i);
    const rate = q ? (a.over!.days ? q.base / a.over!.days : 0) / p.days : speed / Math.max(0.01, routeDays(marchRoute(p, '', ''), day));
    return marchAt(p, Math.min(1, a.t! + more * rate) * p.days);
  }
  const [x, z] = a.pos ?? world.hallAt(a.at);
  return { x, z, m: 0, i: 0 };
}
/** 이웃 고을까지 평균 행군 일수 */
export function meanDays(region: string): number {
  const d = world.neighbors(region).map((b) => findPath(region, b, 0)?.days ?? 0).filter((v) => v > 0);
  return d.length ? d.reduce((s, v) => s + v, 0) / d.length : 0;
}
let world: CoarseWorld;
export const setCoarseWorld = (w: CoarseWorld) => { world = w; };
export const coarseTerrain = (region: string): Terrain => world.coarse(region);
/** 그 지역의 관아 자리 (정착 지대에서 고른 터) */
export const hallSite = (region: string): [number, number] => world.hall(region);
