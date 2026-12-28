import { CROSSINGS } from '../data/crossings';
import { PagedGrid } from '../core/PagedGrid';
import { WORLD } from '../data/world';
import { MOVEMENT } from '../data/movement';
import { COLLIDE } from '../data/colliders';
import { ECONOMY } from '../data/economy';
import { ROAD_RULES, roadGrade, type Surface, type TravelMode } from '../data/roads';
import { edgeWidth } from '../entities/Road';
import type { Deck, Terrain } from '../world/Terrain';
import type { Occupancy } from './Occupancy';
import type { RoadNetwork } from './RoadNetwork';

export type Pt = [number, number];
export interface BoatLink { uid: number; a: Pt; b: Pt; time: number; cart: boolean; owner: string }

/** 굵은 찾기의 결과: 길 · 땅에 막혀 실패했는가(구간을 못 이은 것과 구별) · 새로 막힌 것으로 배운 칸이 있는가 */
interface Coarse { path: Pt[] | null; miss: boolean; learnt: boolean }

/** 지면 배율 (0 = 못 지나감) */
/** 굵은 칸(16점)에 얕은 물 점이 이만큼이면 물을 건너는 칸으로 본다 */
const COARSE_WADE = 4;
const wadeCost = (k: 1 | 2) => CROSSINGS.wade[k === 1 ? 'stream' : 'ford'].cost;
export const speedMult = (mode: TravelMode, s: Surface) => MOVEMENT.speed[mode][s];

/** 길 그래프의 꼭짓점 (노드·구간 경계) */
interface GV { x: number; z: number; links: { to: number; cost: number[]; pts: Pt[] }[] }

/**
 * 길찾기.
 * - 격자 A* (2m 칸, 8방향): 비용 = 칸 거리 / 지면 배율 × 경사 가산. 물·급경사·건물 칸은 막힘.
 *   길(완성된 구간)이 빠르므로 사람은 자연스럽게 길을 따라간다. 수레는 소로·맨땅을 피한다.
 * - 먼 거리는 길 그래프(구간 경계 꼭짓점)에서 다익스트라로 큰 경로를 잡고,
 *   길까지 올라타는 앞뒤 구간만 격자 A*로 잇는다.
 * - 결과는 캐시 (길·지형·건물이 바뀌면 비운다).
 */
/** 길찾기 격자 페이지: 64×64칸 (0.5m 칸 → 32m). 경로가 지나가는 곳만 만든다 */
const PB = 6, PS = 1 << PB, PM = PS - 1;
interface Page {
  /** 페이지 왼쪽 위 칸 */
  i0: number; j0: number;
  /** 지형만으로 막힘 / 경사 가산 (terrainOk = false면 다시 계산) */
  tb: Uint8Array; sc: Float32Array; terrainOk: boolean;
  /** 모드·길 사용별 칸 비용 (Infinity = 막힘) */
  costs: Map<string, { ver: number; c: Float32Array }>;
  /** A* 작업 칸 (세대 stamp로 지우지 않고 다시 쓴다). 자리 둘: 0 = 그 자리에서 끝내는 찾기, 1 = 여러 틱에 나눠 하는 찾기 */
  work: [Work, Work | null];
  /** 조각 번호 · 마지막으로 쓴 탐색 */
  k: number; used: number;
  /** 미리 만들어만 두고 아직 아무 찾기도 쓰지 않았다 (없는 조각과 같이 여긴다: 땅이 바뀌어도 길 판을 올리지 않는다) */
  warm: boolean;
}
interface Work { g: Float32Array; parent: CellArr; stamp: Uint32Array; closed: Uint32Array }
/** 나눠 하는 찾기: 멈출 때마다 yield, 끝나면 값 */
export type Search<T> = Generator<void, T, void>;
/** 칸 번호 배열: 아주 큰 지도(칸 21억 넘음)에서는 32비트에 담기지 않는다 */
type CellArr = Int32Array | Float64Array;

/** 한 모드·길 사용의 칸 비용 보기 (페이지를 필요할 때 칠한다) */
class CostView {
  constructor(private pf: Pathfinder, readonly key: string, readonly mode: TravelMode, readonly useRoads: boolean) {}
  atIJ(i: number, j: number): number {
    const n = this.pf.n;
    if (i < 0 || j < 0 || i >= n || j >= n) return Infinity;
    const p = this.pf.pageAt(i, j);
    return this.cells(p)[((j & PM) << PB) | (i & PM)];
  }
  /** 조각 하나의 칸 비용 (한 조각 안에서 거듭 볼 때는 이것을 쥐고 쓴다) */
  cells(p: Page): Float32Array {
    let t = p.costs.get(this.key);
    if (!t || t.ver !== this.pf.ver) t = this.pf.paintPage(p, this);
    return t.c;
  }
  at(c: number): number { const n = this.pf.n; return this.atIJ(c % n, (c / n) | 0); }
}

/**
 * 길찾기.
 * - 격자 A* (0.5m 칸, 8방향): 비용 = 칸 거리 / 지면 배율 × 경사 가산. 물·급경사·건물 칸은 막힘.
 *   길(완성된 구간)이 빠르므로 사람은 자연스럽게 길을 따라간다. 수레는 소로·맨땅을 피한다.
 * - 먼 거리는 길 그래프(구간 경계 꼭짓점)에서 다익스트라로 큰 경로를 잡고,
 *   길까지 올라타는 앞뒤 구간만 격자 A*로 잇는다.
 * - 격자는 64×64칸 페이지로 나눠, 경로 탐색이 닿은 페이지만 만들고 칠한다 (큰 맵 메모리).
 * - 결과는 캐시 (길·지형·건물이 바뀌면 비운다).
 */
export class Pathfinder {
  readonly n: number;
  private half: number;
  private cell: number;
  private px: number;
  private pages: (Page | undefined)[];
  private views = new Map<string, CostView>();
  private cache = new Map<string, Pt[] | null>();
  private graph: { ver: number; key: string; vs: GV[] } | null = null;
  /** 길·건물·지형이 바뀔 때 증가 */
  ver = 1;
  private seenRoadVer = -1;

  // A* 힙 (모자라면 늘린다)
  private gen = 0;
  /** 지금 도는 찾기의 작업 자리와 이번에 더 펼칠 수 있는 칸 수 */
  private slot: 0 | 1 = 0;
  private quota = Infinity;
  /** 멈춰 있는 나눠 하는 찾기가 있는가 (그동안 조각을 버리지 않는다) */
  private held = false;
  private Cells: new (n: number) => CellArr = Int32Array;
  private heaps: { c: CellArr; f: Float32Array }[];
  /** 조각을 버려 가며 쓰는 큰 지도인가 · 살아 있는 조각 */
  private big: boolean;
  private live: Page[] = [];

  /** 나루 (systems/FerrySystem): 양쪽에서 배를 부르는 자리 · 건너는 데 드는 시간(초) · 달구지를 싣는가 · 어느 세력 것인가 */
  boats: () => readonly BoatLink[] = () => [];
  /** 배로 건너는 경로 (캐시와 함께 비운다) */
  private viaBoat = new Map<string, Pt[] | null>();
  private viaVer = 0;

  /** 통계 (디버그) */
  /** cells = 펼친 칸 (64칸마다 그때그때 더한다 → 여러 틱에 나눠도 틱마다 센다, 횟수 예산 시험) */
  stats = { computed: 0, cached: 0, failed: 0, expanded: 0, cells: 0 };

  constructor(private terrain: Terrain, private occ: Occupancy, private roads: RoadNetwork) {
    this.n = occ.n;
    this.half = terrain.half;
    this.cell = occ.cell;
    this.px = Math.ceil(this.n / PS);
    this.pages = new Array(this.px * this.px);
    if (this.n * this.n > 2 ** 31 - 1) this.Cells = Float64Array;
    this.heaps = [0, 1].map(() => ({ c: new this.Cells(1 << 14), f: new Float32Array(1 << 14) }));
    this.big = this.n * this.n > WORLD.denseCells;
  }

  /** 만들어진 페이지 수 (디버그) */
  get pageCount() { return this.live.length; }
  /** 조각 메모리 (바이트) */
  get bytes() { return this.live.reduce((a, p) => a + p.tb.byteLength + p.sc.byteLength + p.work.reduce((q, w) => q + (w ? w.g.byteLength * 3 + w.parent.byteLength : 0), 0) + p.costs.size * p.sc.byteLength, this.pages.length * 4); }
  /** 큰 지도: 오래 안 쓴 조각을 버린다 (탐색을 시작하기 전에만) */
  private trim() {
    if (!this.big || this.held || this.live.length <= WORLD.pathPages) return;
    this.live.sort((a, b) => b.used - a.used);
    for (const p of this.live.splice(Math.floor(WORLD.pathPages * 0.7))) this.pages[p.k] = undefined;
  }

  private newWork(): Work { const N = PS * PS; return { g: new Float32Array(N), parent: new this.Cells(N), stamp: new Uint32Array(N), closed: new Uint32Array(N) }; }
  /** 칸 (i, j)가 든 페이지 (없으면 만든다) */
  pageAt(i: number, j: number): Page {
    const k = (j >> PB) * this.px + (i >> PB);
    let p = this.pages[k];
    if (!p) {
      const N = PS * PS;
      p = {
        i0: (i >> PB) << PB, j0: (j >> PB) << PB,
        tb: new Uint8Array(N), sc: new Float32Array(N), terrainOk: false, costs: new Map(),
        work: [this.newWork(), null], k, used: 0, warm: false,
      };
      this.pages[k] = p;
      this.live.push(p);
    }
    // 처음 쓰는 조각은 칸 몫을 더 낸다 (미리 칠했는지와 상관없이 같은 몫 → 같은 결과)
    if (!p.used) this.quota -= MOVEMENT.path.pageCells;
    p.used = this.gen; p.warm = false;
    if (!p.terrainOk) this.paintTerrain(p);
    return p;
  }

  /** 조각의 지형 값 (r = 조각 안 칸 범위 [i0, j0, i1, j1] — 바뀐 곳만) */
  private paintTerrain(p: Page, r = [0, 0, PM, PM]): boolean {
    const t = this.terrain;
    let changed = false;
    for (let dj = r[1]; dj <= r[3]; dj++) {
      const z = -this.half + (p.j0 + dj + 0.5) * this.cell;
      for (let di = r[0]; di <= r[2]; di++) {
        const x = -this.half + (p.i0 + di + 0.5) * this.cell;
        const o = (dj << PB) | di;
        const deck = t.deckAt(x, z);
        if (deck) {
          // 다리: 4 = 수레는 못 지나는 다리, 3 = 여울처럼 큰물에 잠기는 징검다리, 1 = 헐거나 걷는 중
          const tb = deck.shut ? 1 : deck.floodShut ? 3 : deck.cart ? 0 : 4, sc = 1 / deck.speed;
          if (tb !== p.tb[o] || Math.abs(sc - p.sc[o]) > 0.4) changed = true;
          p.tb[o] = tb; p.sc[o] = sc;
          continue;
        }
        const s = t.slopeAt(x, z), wet = t.isWater(x, z), wade = wet ? t.wadeKind(x, z) : 0;
        // 0 통과 · 1 막힘 · 2 얕은 개울 · 3 여울 (수레는 2·3 못 지남, 큰물이면 3은 모두 못 지남)
        const tb = wade ? wade + 1 : wet || s > MOVEMENT.slopeBlock ? 1 : 0, sc = wade ? wadeCost(wade) : 1 + s * MOVEMENT.slopePenalty;
        if (tb !== p.tb[o] || Math.abs(sc - p.sc[o]) > 0.4) changed = true;
        p.tb[o] = tb; p.sc[o] = sc;
      }
    }
    p.terrainOk = true;
    return changed;
  }

  /** 지형이 바뀜 (길 아래 평탄화) — 그 범위 페이지의 지형 값을 다시 (필요할 때) */
  refreshTerrain(x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) {
    const all = !Number.isFinite(x0);
    let changed = false;
    for (const p of this.live) {
      if (!all && !p.warm) {
        const px0 = -this.half + p.i0 * this.cell, pz0 = -this.half + p.j0 * this.cell, L = PS * this.cell;
        if (px0 > x1 + 3 || px0 + L < x0 - 3 || pz0 > z1 + 3 || pz0 + L < z0 - 3) continue;
        const q = (v: number, o: number) => Math.max(0, Math.min(PM, Math.floor((v - o) / this.cell)));
        if (p.terrainOk) changed = this.paintTerrain(p, [q(x0 - 3, px0), q(z0 - 3, pz0), q(x1 + 3, px0), q(z1 + 3, pz0)]) || changed;
        continue;
      }
      if (!all && p.warm && (p.i0 * this.cell - this.half > x1 + 5 || (p.i0 + PS) * this.cell - this.half < x0 - 5 || p.j0 * this.cell - this.half > z1 + 5 || (p.j0 + PS) * this.cell - this.half < z0 - 5)) continue;
      p.terrainOk = false;
    }
    this.coarseDirty(x0, z0, x1, z1);
    // 흙을 조금 판 것처럼 지나다니기에 달라진 것이 없으면 다들 길을 다시 찾게 하지 않는다
    if (!all && changed) this.invalidateRect({ x0: x0 - 3, z0: z0 - 3, x1: x1 + 3, z1: z1 + 3 });
    else if (all) this.invalidate();
  }

  /** 큰물: 여울이 막힌다 */
  private flood = false;
  setFlood(on: boolean) {
    if (on === this.flood) return;
    this.flood = on;
    this.dead.foot.clear(); this.dead.cart.clear(); this.islands = [];
    this.invalidate();
  }

  /** 전체 다시 (길이 바뀜 등) */
  invalidate() { this.ver++; this.fullVer = this.ver; this.dirty = []; this.cache.clear(); }

  /** 이 범위만 바뀜 (건물·담장) — 칸 비용은 그 범위만 다시 칠한다 */
  invalidateRect(b: { x0: number; z0: number; x1: number; z1: number }) {
    this.ver++;
    this.dirty.push({ ver: this.ver, b });
    if (this.dirty.length > 256) this.invalidate();
    this.cache.clear();
  }
  /** 이 경로의 남은 부분(i부터)이 ver 뒤에 바뀐 곳을 지나는가. 아니면 그대로 쓴다 */
  crossesChange(pts: Pt[], i: number, ver: number): boolean {
    if (this.fullVer > ver) return true;
    for (const d of this.dirty) {
      if (d.ver <= ver) continue;
      for (let k = Math.max(1, i); k < pts.length; k++) {
        const [ax, az] = pts[k - 1], [bx, bz] = pts[k];
        if (Math.max(ax, bx) > d.b.x0 - 1 && Math.min(ax, bx) < d.b.x1 + 1 && Math.max(az, bz) > d.b.z0 - 1 && Math.min(az, bz) < d.b.z1 + 1) return true;
      }
    }
    return false;
  }
  private fullVer = 0;
  private dirty: { ver: number; b: { x0: number; z0: number; x1: number; z1: number } }[] = [];

  /** 디버그: 막힌 칸의 까닭 (0 통과, 1 물·급경사, 2 건물, 3 담장) */
  blockKind(c: number): number {
    this.sync();
    const n = this.n, i = c % n, j = (c / n) | 0;
    const tb = this.pageAt(i, j).tb[((j & PM) << PB) | (i & PM)];
    if (tb && tb !== 4) return 1;
    const o = this.occ.ownerOf(c);
    if (o < 0) return 3;
    const col = this.colliders;
    if (col && !col.portal.get(c) && col.block.get(c)) return 2;
    return col ? 0 : o > 0 ? 2 : 0;
  }

  /** 건물 충돌체 래스터 (있으면 건물 칸은 충돌체만 막는다 — 문·마루·방으로 드나든다) */
  colliders: { block: { get(c: number): number }; portal: { get(c: number): number } } | null = null;

  center(c: number): Pt {
    const i = c % this.n, j = (c / this.n) | 0;
    return [-this.half + (i + 0.5) * this.cell, -this.half + (j + 0.5) * this.cell];
  }
  cellOf(x: number, z: number) { return this.occ.cellOf(x, z); }

  /** 길이 바뀌었으면 버전을 올린다 → 걷던 일꾼들이 경로를 다시 찾는다 (매 틱 이동 시스템이 부른다) */
  sync() {
    if (this.roads.version !== this.seenRoadVer) { this.seenRoadVer = this.roads.version; this.invalidate(); }
  }

  /** 칸 비용 보기 */
  private costView(mode: TravelMode, useRoads: boolean): CostView {
    this.sync();
    const key = mode + (useRoads ? 'R' : '-');
    let v = this.views.get(key);
    if (!v) { v = new CostView(this, key, mode, useRoads); this.views.set(key, v); }
    return v;
  }

  /** 페이지 하나의 칸 비용을 칠한다 (바뀐 범위만, 또는 전부) */
  paintPage(p: Page, v: CostView) {
    let e = p.costs.get(v.key);
    const n = this.n, mode = v.mode, useRoads = v.useRoads;
    const ground = speedMult(mode, 'ground');
    const paintIJ = (c: Float32Array, i: number, j: number) => {
      const o = ((j & PM) << PB) | (i & PM);
      if (i >= n || j >= n) { c[o] = Infinity; return; }
      const k = j * n + i;
      const own = this.occ.ownerOf(k);
      const col = this.colliders;
      if (p.tb[o] === 1 || (p.tb[o] > 1 && mode === 'cart') || (p.tb[o] === 3 && this.flood) || own < 0 || (own > 0 && !col)) { c[o] = Infinity; return; }
      if (col && col.block.get(k) && !col.portal.get(k)) { c[o] = Infinity; return; }
      let m = useRoads ? speedMult(mode, this.roads.surfaceOfCell(k)) : ground;
      // 수레가 못 다니는 소로 칸: 맨땅처럼 (길을 가로지를 수는 있다)
      if (m <= 0) m = ground;
      c[o] = m > 0 ? p.sc[o] / m : Infinity;
      // 건물 안(몸채) 칸: 지나갈 일이 없으면 둘러 간다 (수레는 못 들어간다)
      if (own > 0) c[o] = mode === 'cart' ? Infinity : c[o] * COLLIDE.interiorCost;
    };
    const rect = (c: Float32Array, i0: number, j0: number, i1: number, j1: number) => {
      i0 = Math.max(i0, p.i0); j0 = Math.max(j0, p.j0); i1 = Math.min(i1, p.i0 + PM); j1 = Math.min(j1, p.j0 + PM);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) paintIJ(c, i, j);
    };
    if (e && e.ver >= this.fullVer) {
      for (const d of this.dirty) {
        if (d.ver <= e.ver) continue;
        const i0 = Math.floor((d.b.x0 + this.half) / this.cell), i1 = Math.floor((d.b.x1 + this.half) / this.cell);
        const j0 = Math.floor((d.b.z0 + this.half) / this.cell), j1 = Math.floor((d.b.z1 + this.half) / this.cell);
        if (i1 < p.i0 || i0 > p.i0 + PM || j1 < p.j0 || j0 > p.j0 + PM) continue;
        rect(e.c, i0, j0, i1, j1);
      }
      e.ver = this.ver;
    } else {
      const c = e?.c ?? new Float32Array(PS * PS);
      rect(c, p.i0, p.j0, p.i0 + PM, p.j0 + PM);
      e = { ver: this.ver, c };
      p.costs.set(v.key, e);
    }
    return e;
  }

  /** 가장 빠른 배율 (A* 휴리스틱 — 과대평가하지 않게) */
  private maxMult(mode: TravelMode, useRoads: boolean) {
    const s = MOVEMENT.speed[mode];
    return useRoads ? Math.max(s.ground, s.small, s.medium, s.large) : s.ground;
  }

  /** 경로를 걷는 데 드는 시간 (초, speed = 맨땅 속도 m/초) */
  timeOf(pts: Pt[], mode: TravelMode, useRoads: boolean, speed: number): number {
    const cost = this.costView(mode, useRoads);
    let t = 0;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 3));
      for (let i = 0; i < n; i++) { const c = this.cellOf(ax + ((bx - ax) * (i + 0.5)) / n, az + ((bz - az) * (i + 0.5)) / n), v = c < 0 ? Infinity : cost.at(c); t += (d / n) * (Number.isFinite(v) ? v : 2); }
    }
    return t / speed;
  }

  /**
   * 경로. 걸어가는 길이 없거나 멀리 돌아가면 나루를 본다 — 배에 오르는 자리와 내리는 자리가 이어진 두 점으로 들어 있고,
   * 그 사이는 systems/FerrySystem이 태워 나른다. owner = 걷는 사람의 세력
   */
  find(sx: number, sz: number, tx: number, tz: number, mode: TravelMode, useRoads: boolean, owner = '', speed = ECONOMY.walkSpeed): Pt[] | null {
    return this.now(this.search(sx, sz, tx, tz, mode, useRoads, owner, speed));
  }
  /** 찾기를 그 자리에서 끝까지 */
  private now<T>(g: Search<T>): T {
    const slot = this.slot, quota = this.quota;
    this.slot = 0; this.quota = Infinity;
    try { const r = g.next(); if (!r.done) throw new Error('끝까지 찾아야 하는데 멈춤'); return r.value; } finally { this.slot = slot; this.quota = quota; }
  }
  /**
   * 나눠 하는 찾기를 cells칸만큼 잇는다. 끝났으면 값, 아니면 undefined. spent = 펼친 칸 수.
   * slot 1은 한 번에 하나만 쓴다 (끝나거나 drop할 때까지). slot 0에서 멈춘 찾기는 이을 수 없으니 버린다.
   */
  resume<T>(g: Search<T>, slot: 0 | 1, cells: number): { value?: T; done: boolean; spent: number } {
    this.slot = slot; this.quota = cells;
    try {
      const r = g.next();
      if (slot) this.held = !r.done;
      return { done: !!r.done, value: r.done ? r.value : undefined, spent: cells - this.quota };
    } finally { this.slot = 0; this.quota = Infinity; }
  }
  /** 멈춰 둔 찾기를 그만둔다 */
  drop() { this.held = false; }
  /** 경로 찾기 (한 번에 다 못 펼치면 멈췄다 잇는다) */
  *search(sx: number, sz: number, tx: number, tz: number, mode: TravelMode, useRoads: boolean, owner = '', speed = ECONOMY.walkSpeed): Search<Pt[] | null> {
    const ver = this.ver, land = yield* this.findLand(sx, sz, tx, tz, mode, useRoads), all = this.boats();
    if (!all.length) return land;
    const L = all.filter((b) => b.owner === owner && (mode !== 'cart' || b.cart));
    if (!L.length) return land;
    const H = Math.hypot, vmax = speed * this.maxMult(mode, useRoads), from = land ? this.timeOf(land, mode, useRoads, speed) : Infinity;
    const R = L.flatMap((b) => [{ b, p: b.a, q: b.b }, { b, p: b.b, q: b.a }]), first = (r: typeof R[0]) => H(r.p[0] - sx, r.p[1] - sz) / vmax + r.b.time, last = (r: typeof R[0]) => H(tx - r.q[0], tz - r.q[1]) / vmax;
    const list = R.map((r) => ({ legs: [r], low: first(r) + last(r) }));
    if (!land && L.length > 1 && L.length <= CROSSINGS.ferry.chain) for (const r of R) for (const q of R) if (r.b !== q.b) list.push({ legs: [r, q], low: first(r) + H(q.p[0] - r.q[0], q.p[1] - r.q[1]) / vmax + q.b.time + last(q) });
    list.sort((a, b) => a.low - b.low);
    if (list[0].low * CROSSINGS.ferry.prefer >= from) return land;
    if (this.viaVer !== this.ver) { this.viaVer = this.ver; this.viaBoat.clear(); }
    const key = `${this.cellOf(sx, sz)}|${this.cellOf(tx, tz)}|${mode}|${useRoads ? 1 : 0}|${owner}`, hit = this.viaBoat.get(key);
    if (hit !== undefined) return hit ? fixEnds(hit, sx, sz, tx, tz) : land;
    let best: Pt[] | null = null, bt = from / CROSSINGS.ferry.prefer;
    for (const c of list) {
      if (c.low >= bt) break;
      const pts: Pt[] = []; let t = 0, x = sx, z = sz, ok = true;
      for (const r of [...c.legs, null]) {
        const [gx, gz] = r ? r.p : [tx, tz], leg = yield* this.findLand(x, z, gx, gz, mode, useRoads);
        if (!leg || (t += this.timeOf(leg, mode, useRoads, speed) + (r?.b.time ?? 0)) >= bt) { ok = false; break; }
        pts.push(...leg);
        if (r) [x, z] = r.q;
      }
      if (ok) { best = pts; bt = t; }
    }
    if (ver === this.ver) this.viaBoat.set(key, best);
    return best ?? land;
  }

  /** 걸어서 가는 경로 (첫 점 = 출발, 끝 점 = 도착). 실패하면 null → 부르는 쪽이 직선 */
  private *findLand(sx: number, sz: number, tx: number, tz: number, mode: TravelMode, useRoads: boolean): Search<Pt[] | null> {
    const cs = this.cellOf(sx, sz), ct = this.cellOf(tx, tz);
    if (cs < 0 || ct < 0) return null;
    this.sync();
    const key = `${cs}|${ct}|${mode}|${useRoads ? 1 : 0}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) {
      this.stats.cached++;
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit ? fixEnds(hit, sx, sz, tx, tz) : null;
    }
    this.stats.computed++; this.quota -= 64;
    // 멈춘 사이 길·건물이 바뀌었으면 찾은 길은 쓰되(걷는 쪽이 걸리는지 본다) 적어 두지는 않는다
    const ver = this.ver;
    let path: Pt[] | null = null;
    const d = Math.hypot(tx - sx, tz - sz);
    if (this.sealed(cs, ct, mode, useRoads)) { this.stats.failed++; this.cache.set(key, null); return null; }
    if (useRoads && d > MOVEMENT.path.longDist && this.roads.roads.edges.length) path = yield* this.viaRoads(sx, sz, tx, tz, mode);
    const P = MOVEMENT.path, cost = this.costView(mode, useRoads);
    // 출발·도착이 건물 안(마당·문 앞)이면 건물 밖 가장 가까운 칸까지 나와서 잇는다
    // eslint-disable-next-line typescript/no-this-alias -- 생성기 함수는 화살표로 쓸 수 없다
    const self = this, fine = function* (max: number): Search<Pt[] | null> {
      const es = self.exitCell(cs, cost), et = self.exitCell(ct, cost);
      if (es === cs && et === ct) return yield* self.grid(cs, ct, mode, useRoads, sx, sz, tx, tz, max);
      const [ax, az] = es === cs ? [sx, sz] : self.center(es);
      const [bx, bz] = et === ct ? [tx, tz] : self.center(et);
      const mid = es === et ? [[ax, az], [bx, bz]] as Pt[] : yield* self.grid(es, et, mode, useRoads, ax, az, bx, bz, max);
      return mid && [[sx, sz], ...mid, [tx, tz]];
    };
    // 가까운 길은 좁게 먼저 → 굵은 격자(돌아가는 길) → 굵은 격자로는 이어지는데 못 이은 때만 넓게
    if (!path && d <= P.coarseDist) path = yield* fine(P.legExpand);
    if (!path) {
      const ck = this.coarseKey(sx, sz, tx, tz, mode);
      if (!this.noWay.has(ck)) {
        let c = yield* this.viaCoarse(sx, sz, tx, tz, mode, useRoads);
        // 굵은 칸으로는 이어지는데 실제로는 물·벼랑에 막힌 곳: 그 칸을 막힌 것으로 배우고 다시
        for (let k = 0; !c.path && !c.miss && c.learnt && k < 12; k++) c = yield* this.viaCoarse(sx, sz, tx, tz, mode, useRoads);
        path = c.path;
        if (!path && !c.miss) path = yield* fine(P.maxExpand);
        if (!path && ver === this.ver) this.noWay.add(ck);
      }
    }
    if (!path) this.stats.failed++;
    if (ver === this.ver) this.cache.set(key, path);
    if (this.cache.size > MOVEMENT.path.cacheSize) this.cache.delete(this.cache.keys().next().value!);
    return path ? fixEnds(path, sx, sz, tx, tz) : null;
  }

  /** 강·절벽에 막혀 이어지지 않는 굵은 칸 짝 (길·건물·지형이 바뀌면 비운다) */
  private noWay = new Set<string>();
  /** 굵은 격자에서 끊긴 땅 (끝까지 찾아 본 상자와 그 안에서 닿은 칸) — 지형이 바뀌면 비운다 */
  private islands: { mode: TravelMode; oi: number; oj: number; n: number; hit: Uint8Array }[] = [];
  /** 두 굵은 칸이 끊긴 땅으로 갈라져 있는가 */
  private apart(i0: number, j0: number, i1: number, j1: number, mode: TravelMode): boolean {
    for (const L of this.islands) {
      if (L.mode !== mode) continue;
      const a = i0 - L.oi, b = j0 - L.oj, c = i1 - L.oi, d = j1 - L.oj;
      if (a < 0 || b < 0 || c < 0 || d < 0 || a >= L.n || b >= L.n || c >= L.n || d >= L.n) continue;
      if (L.hit[b * L.n + a] !== L.hit[d * L.n + c]) return true;
    }
    return false;
  }
  /** 두 곳이 물·벼랑으로 갈라져 있다고 이미 아는가 (한 번 못 찾은 곳만 안다). 탈 배가 있으면 모른다고 한다 */
  parted(x0: number, z0: number, x1: number, z1: number, mode: TravelMode, owner = ''): boolean {
    if (!this.islands.length || this.boats().some((b) => b.owner === owner && (mode !== 'cart' || b.cart))) return false;
    const K = MOVEMENT.path.coarse * this.cell, q = (v: number) => Math.floor((v + this.half) / K);
    return this.apart(q(x0), q(z0), q(x1), q(z1), mode);
  }
  /** 배 없이 가는 길 (길 연결 판정용) */
  byLand(a: Pt, b: Pt, mode: TravelMode) { return !!this.now(this.findLand(a[0], a[1], b[0], b[1], mode, true)); }
  /** 멀리 돌지 않고 배 없이 닿는가 (길 연결 판정용 — 몇 리를 돌아가야 닿으면 끊긴 것으로 치고, 그래서 셈도 가볍다) */
  nearLand(a: Pt, b: Pt, mode: TravelMode): boolean {
    this.sync();
    const P = MOVEMENT.path, cost = this.costView(mode, true), ca = this.exitCell(this.cellOf(...a), cost), cb = this.exitCell(this.cellOf(...b), cost);
    if (ca < 0 || cb < 0) return false;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= P.leg && this.now(this.grid(ca, cb, mode, true, ...a, ...b, P.legExpand))) return true;
    const go = () => this.now(this.viaCoarse(...a, ...b, mode, true, 0, true));
    let c = go();
    for (let k = 0; !c.path && !c.miss && c.learnt && k < 12; k++) c = go();
    return !!c.path;
  }
  private coarseKey(sx: number, sz: number, tx: number, tz: number, mode: TravelMode) {
    if (this.sealVer !== this.ver) { this.sealVer = this.ver; this.seals.clear(); this.noWay.clear(); }
    const K = MOVEMENT.path.coarse * this.cell, q = (v: number) => Math.floor(v / K);
    return `${q(sx)},${q(sz)}|${q(tx)},${q(tz)}|${mode}`;
  }

  /** 막힌 웅덩이 (목표 칸 → 그 안의 칸들, 열려 있으면 null). 길·건물이 바뀌면 비운다 */
  private seals = new Map<string, Set<number> | null>();
  private sealVer = -1;
  /** 목표가 작은 막힌 곳 안에 있고 출발은 그 밖인가 */
  private sealed(cs: number, ct0: number, mode: TravelMode, useRoads: boolean): boolean {
    if (this.sealVer !== this.ver) { this.sealVer = this.ver; this.seals.clear(); this.noWay.clear(); }
    const cost = this.costView(mode, useRoads), key = `${ct0}|${mode}`;
    let s = this.seals.get(key);
    if (s === undefined) {
      const ct = this.exitCell(ct0, cost), n = this.n, seen = new Set<number>([ct, ct0]), q = [ct];
      for (let h = 0; h < q.length && seen.size < MOVEMENT.path.sealMax; h++) {
        const i = q[h] % n, j = Math.floor(q[h] / n);
        for (let e = 0; e < 4; e++) {
          const di = e === 0 ? 1 : e === 1 ? -1 : 0, dj = e === 2 ? 1 : e === 3 ? -1 : 0;
          const k = (j + dj) * n + i + di;
          if (!seen.has(k) && cost.atIJ(i + di, j + dj) !== Infinity) { seen.add(k); q.push(k); }
        }
      }
      s = seen.size < MOVEMENT.path.sealMax ? seen : null;
      this.seals.set(key, s);
      if (this.seals.size > MOVEMENT.path.cacheSize) this.seals.delete(this.seals.keys().next().value!);
    }
    return !!s && !s.has(cs) && !s.has(this.exitCell(cs, cost));
  }

  /** 막힌 칸(건물 안)이면 같은 건물 칸을 지나 가장 가까운 열린 칸 (없으면 그대로) */
  private exitCell(c: number, cost: CostView): number {
    if (cost.at(c) !== Infinity) return c;
    const owner = this.occ.ownerOf(c);
    const n = this.n;
    // 건물 안: 출입구 앞(출입로 가운데)으로 나간다 — 집 뒤 담장 사이 같은 막힌 틈으로 나오지 않게
    const fp = owner > 0 && !this.colliders ? this.occ.footprintOf(owner) : undefined;
    if (fp && fp.clear.length) {
      let x = 0, z = 0;
      for (const q of fp.clear) { x += q[0]; z += q[1]; }
      const d = this.cellOf(x / fp.clear.length, z / fp.clear.length);
      if (d >= 0 && cost.at(d) !== Infinity) return d;
    }
    const seen = new Set<number>([c]);
    let frontier = [c];
    for (let ring = 0; ring < MOVEMENT.path.exitRings && frontier.length; ring++) {
      const next: number[] = [];
      let best = -1, bd = Infinity;
      for (const f of frontier) {
        const fi = f % n, fj = (f / n) | 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const i = fi + di, j = fj + dj;
          if (i < 0 || j < 0 || i >= n || j >= n) continue;
          const k = j * n + i;
          if (seen.has(k)) continue;
          seen.add(k);
          if (cost.atIJ(i, j) !== Infinity) {
            const d = Math.hypot(i - (c % n), j - ((c / n) | 0));
            if (d < bd) { bd = d; best = k; }
          } else if (!owner || this.occ.ownerOf(k) === owner) next.push(k);
        }
      }
      if (best >= 0) return best;
      frontier = next;
    }
    return c;
  }

  // ── 굵은 격자 (계층형 길찾기) ─────────

  private coarse: { n: number; cost: PagedGrid<Float32Array>; ok: PagedGrid<Uint8Array>; wade: PagedGrid<Uint8Array> } | null = null;

  /** 굵은 칸 비용 (지형만: 물·급경사 비율, 평균 경사) — 처음 쓸 때·지형이 바뀐 칸만 */
  private coarseGrid() {
    const K = MOVEMENT.path.coarse;
    if (!this.coarse) {
      const n = Math.ceil(this.n / K);
      this.coarse = { n, cost: new PagedGrid(n, Float32Array, this.big), ok: new PagedGrid(n, Uint8Array, this.big), wade: new PagedGrid(n, Uint8Array, this.big) };
    }
    return this.coarse;
  }
  /** 물·벼랑이 조금이라도 든 굵은 칸 */
  private partly = new Map<number, boolean>();
  /** 굵은 칸으로는 이어지는데 실제로는 막힌 것으로 배운 칸 (걷기·수레 따로) */
  private dead: Record<TravelMode, Set<number>> = { foot: new Set(), cart: new Set() };
  private coarseCost(ci: number, cj: number, mode: TravelMode): number {
    const C = this.coarseGrid(), k = cj * C.n + ci;
    // 2 = 미리 칠해 두고 처음 쓰는 칸
    const ok = C.ok.get(k);
    if (ok !== 1) this.quota -= MOVEMENT.path.coarseCells;
    if (ok === 2) C.ok.set(k, 1); else if (!ok) this.paintCoarse(ci, cj);
    // 얕은 물이 든 칸: 1 = 개울, 2 = 여울
    const wade = C.wade.get(k), br = this.spans.get(k);
    if (br && !this.dead[mode].has(k) && br.some((d) => (mode === 'foot' || d.cart) && !(d.floodShut && this.flood))) return 1;
    return this.dead[mode].has(k) || (wade && (mode === 'cart' || (wade === 2 && this.flood))) ? Infinity : C.cost.get(k);
  }
  /** 다리가 지나는 굵은 칸 (좁은 다리는 점 열여섯으로는 보이지 않으므로 따로 적는다) */
  private spans = new Map<number, Deck[]>();
  /** 다리가 바뀜: 굵은 칸을 다시 적고 그 범위를 다시 칠한다 */
  setBridges(list: Deck[], rects: { x0: number; z0: number; x1: number; z1: number }[]) {
    const n = Math.ceil(this.n / MOVEMENT.path.coarse), K = MOVEMENT.path.coarse * this.cell;
    this.spans.clear();
    for (const d of list) {
      if (d.shut) continue;
      const m = Math.max(1, Math.ceil(Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1])));
      let pi = -1, pj = -1;
      const mark = (i: number, j: number) => { const k = j * n + i, l = this.spans.get(k); if (!l) this.spans.set(k, [d]); else if (!l.includes(d)) l.push(d); };
      for (let q = 0; q <= m; q++) {
        const i = Math.floor((d.a[0] + ((d.b[0] - d.a[0]) * q) / m + this.half) / K), j = Math.floor((d.a[1] + ((d.b[1] - d.a[1]) * q) / m + this.half) / K);
        mark(i, j);
        // 대각선으로 넘어가는 칸은 모서리 칸도 (굵은 길이 끊기지 않게)
        if (pi >= 0 && i !== pi && j !== pj) mark(pi, j);
        pi = i; pj = j;
      }
    }
    for (const r of rects) this.refreshTerrain(r.x0, r.z0, r.x1, r.z1);
    this.islands = [];
    this.graph = null;
    this.invalidate();
  }
  private paintCoarse(ci: number, cj: number) {
    const C = this.coarseGrid(), k = cj * C.n + ci;
    const K = MOVEMENT.path.coarse, t = this.terrain;
    // 굵은 칸 안 4×4 점을 본다
    let blocked = 0, sum = 0, some = 0;
    const wades = [0, 0, 0];
    for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) {
      const x = -this.half + (ci * K + (a + 0.5) * (K / 4)) * this.cell, z = -this.half + (cj * K + (b + 0.5) * (K / 4)) * this.cell;
      const s = t.slopeAt(x, z);
      const wet = t.isWater(x, z);
      const wade = wet ? t.wadeKind(x, z) : 0;
      if (wade) { sum += wadeCost(wade); wades[wade]++; some++; }
      else if (wet || s > MOVEMENT.slopeBlock) blocked++;
      else sum += 1 + s * MOVEMENT.slopePenalty;
    }
    const free = 16 - blocked;
    const cost = blocked / 16 > MOVEMENT.path.coarseBlock || !free ? Infinity : (sum / free) * (1 + (blocked / 16) * 2);
    C.cost.set(k, cost);
    C.ok.set(k, 1);
    C.wade.set(k, wades[2] >= COARSE_WADE ? 2 : some >= COARSE_WADE ? 1 : 0);
    this.dead.foot.delete(k); this.dead.cart.delete(k);
    if (blocked || some) this.partly.set(k, true); else this.partly.delete(k);
  }
  /** 이 자리(m)를 품은 굵은 칸을 미리 칠한다. 이미 칠했으면 거짓 (값은 쓸 때 칠하는 것과 같다) */
  warmCoarse(x: number, z: number): boolean {
    const C = this.coarseGrid(), K = MOVEMENT.path.coarse * this.cell, i = Math.floor((x + this.half) / K), j = Math.floor((z + this.half) / K);
    const k = j * C.n + i;
    if (i < 0 || j < 0 || i >= C.n || j >= C.n || C.ok.get(k) || this.partly.has(k)) return false;
    this.paintCoarse(i, j); C.ok.set(k, 2); return true;
  }
  /** 이 자리를 품은 0.5m 격자 조각을 미리 만든다. 이미 있으면 거짓 */
  warmFine(x: number, z: number): boolean {
    const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n || this.pages[(j >> PB) * this.px + (i >> PB)]?.terrainOk) return false;
    const old = this.pages[(j >> PB) * this.px + (i >> PB)], p = this.pageAt(i, j);
    if (!old) { p.warm = true; p.used = 0; }
    return true;
  }
  /** 지형이 바뀐 범위의 굵은 칸을 다시 계산하게 */
  private coarseDirty(x0: number, z0: number, x1: number, z1: number) {
    const C = this.coarse;
    if (!C) return;
    if (!Number.isFinite(x0)) { C.ok.clear(); this.islands = []; return; }
    const K = MOVEMENT.path.coarse * this.cell;
    const i0 = Math.max(0, Math.floor((x0 + this.half) / K)), i1 = Math.min(C.n - 1, Math.floor((x1 + this.half) / K));
    const j0 = Math.max(0, Math.floor((z0 + this.half) / K)), j1 = Math.min(C.n - 1, Math.floor((z1 + this.half) / K));
    // 미리 칠해 두고 아무도 안 쓴 칸은 처음부터 안 칠한 것으로 (기울기는 옆 정점까지 보므로 한 칸 더)
    for (let j = Math.max(0, j0 - 1); j <= Math.min(C.n - 1, j1 + 1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(C.n - 1, i1 + 1); i++) {
      const k = j * C.n + i;
      if (C.ok.get(k) === 2) { this.partly.delete(k); C.ok.set(k, 0); }
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * C.n + i;
      // 물·벼랑이 든 칸이 바뀌면 끊긴 땅이 이어졌을 수 있다
      if (this.partly.get(k)) this.islands = [];
      C.ok.set(k, 0);
    }
  }

  /** 굵은 찾기의 작업 칸 (찾을 때마다 새로 만들지 않고 다시 쓴다) */
  private cw = [0, 1].map(() => ({ g: new Float32Array(0), par: new Int32Array(0), closed: new Uint8Array(0), local: new Float32Array(0) }));
  private coarseWork(N: number) {
    if (this.cw[this.slot].g.length < N) this.cw[this.slot] = { g: new Float32Array(N), par: new Int32Array(N), closed: new Uint8Array(N), local: new Float32Array(N) };
    const w = this.cw[this.slot];
    w.g.fill(Infinity, 0, N); w.par.fill(-1, 0, N); w.closed.fill(0, 0, N); w.local.fill(-1, 0, N);
    return w;
  }

  /**
   * 먼 길: 굵은 격자 A*로 큰 경로 → leg(m)마다 끊은 점을 0.5m 격자 A*로 잇는다.
   * 한 구간이라도 못 이으면 null (부르는 쪽이 0.5m 격자 전체로 다시).
   */
  private *viaCoarse(sx: number, sz: number, tx: number, tz: number, mode: TravelMode, useRoads: boolean, wide = 0, tight = false): Search<Coarse> {
    const MISS: Coarse = { path: null, miss: true, learnt: false }, ver = this.ver;
    const P = MOVEMENT.path, K = P.coarse * this.cell, all = this.coarseGrid().n, W = WORLD.coarse, far = Math.hypot(tx - sx, tz - sz);
    if (this.big && far > W.maxDist) return MISS;
    const cOf = (x: number, z: number) => [Math.min(all - 1, Math.max(0, Math.floor((x + this.half) / K))), Math.min(all - 1, Math.max(0, Math.floor((z + this.half) / K)))];
    { const [a, b] = cOf(sx, sz), [c, d] = cOf(tx, tz); if (this.apart(a, b, c, d, mode)) return MISS; }
    // 큰 지도는 출발·도착을 감싸는 상자 안에서만 찾는다 (칸 번호는 상자 왼쪽 위 (oi, oj)에서)
    const [si0, sj0] = cOf(sx, sz), [ti0, tj0] = cOf(tx, tz), pad = this.big ? Math.ceil((wide ? (W.pad + far * W.padK) * wide : W.tight + far * W.tightK) / K) : all;
    const oi = Math.max(0, Math.min(si0, ti0) - pad), oj = Math.max(0, Math.min(sj0, tj0) - pad);
    const n = Math.max(Math.min(all, Math.max(si0, ti0) + pad + 1) - oi, Math.min(all, Math.max(sj0, tj0) + pad + 1) - oj);
    const si = si0 - oi, sj = sj0 - oj, ti = ti0 - oi, tj = tj0 - oj;
    // 작은 A* (굵은 칸은 많아야 수십만 개). 칸 값은 상자 안에서 한 번만 읽어 둔다 (-1 = 아직)
    const N = n * n, W0 = this.coarseWork(N), { g, par, closed, local } = W0;
    const costAt = (i: number, j: number) => {
      const q = j * n + i, v = local[q];
      return v >= 0 ? v : (local[q] = i + oi >= all || j + oj >= all ? Infinity : this.coarseCost(i + oi, j + oj, mode));
    };
    const heap: number[] = [], hf: number[] = [];
    const push = (c: number, f: number) => {
      let i = heap.length; heap.push(c); hf.push(f);
      while (i > 0) { const q = (i - 1) >> 1; if (hf[q] <= f) break; heap[i] = heap[q]; hf[i] = hf[q]; i = q; }
      heap[i] = c; hf[i] = f;
    };
    const pop = () => {
      const top = heap[0], lc = heap.pop()!, lf = hf.pop()!;
      if (heap.length) {
        let i = 0;
        for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && hf[k + 1] < hf[k]) k++; if (hf[k] >= lf) break; heap[i] = heap[k]; hf[i] = hf[k]; i = k; }
        heap[i] = lc; hf[i] = lf;
      }
      return top;
    };
    const h = (i: number, j: number) => { const dx = Math.abs(i - ti), dz = Math.abs(j - tj); return (Math.max(dx, dz) + 0.41421 * Math.min(dx, dz)) * P.greedy; };
    const s0 = sj * n + si, t0 = tj * n + ti;
    g[s0] = 0; push(s0, h(si, sj));
    let found = false, spent = 0;
    while (heap.length) {
      const c = pop();
      if (closed[c]) continue;
      closed[c] = 1;
      if ((++spent & 63) === 0 && (this.quota -= 64) <= 0) yield;
      if (c === t0) { found = true; break; }
      const ci = c % n, cj = (c / n) | 0;
      const cc = c === s0 ? 1 : costAt(ci, cj);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nc = nj * n + ni;
        if (closed[nc]) continue;
        const k = nc === t0 ? 1 : costAt(ni, nj);
        if (k === Infinity) continue;
        if (di && dj && (costAt(ni, cj) === Infinity || costAt(ci, nj) === Infinity)) continue;
        const ng = g[c] + (di && dj ? 1.41421 : 1) * (cc + k) * 0.5;
        if (ng >= g[nc]) continue;
        g[nc] = ng; par[nc] = c;
        push(nc, ng + h(ni, nj));
      }
    }
    // 상자 안에 길이 없으면(멀리 돌아가는 산골) 한 번 넓혀 본다
    if (!found && tight) return MISS;
    if (!found && (!this.big || wide >= W.widen) && ver === this.ver) { this.islands.push({ mode, oi, oj, n, hit: closed.slice(0, N) }); if (this.islands.length > 12) this.islands.shift(); }
    if (!found) return this.big && wide < W.widen ? yield* this.viaCoarse(sx, sz, tx, tz, mode, useRoads, wide ? W.widen : 1) : MISS;
    const chain: Pt[] = [];
    for (let c = t0; c !== -1; c = par[c]) chain.push([-this.half + ((c % n) + oi + 0.5) * K, -this.half + (((c / n) | 0) + oj + 0.5) * K]);
    chain.reverse();
    // 다리를 지나는 칸은 가운데 대신 다리 위의 점으로 (칸 가운데는 물이기 쉽다)
    const deckCell = chain.map(([x, z]) => {
      const l = this.spans.get(Math.floor((z + this.half) / K) * all + Math.floor((x + this.half) / K));
      return l?.find((d) => (mode === 'foot' || d.cart) && !(d.floodShut && this.flood));
    });
    deckCell.forEach((d, i) => {
      if (!d) return;
      const ux = d.b[0] - d.a[0], uz = d.b[1] - d.a[1], f = Math.max(0, Math.min(1, ((chain[i][0] - d.a[0]) * ux + (chain[i][1] - d.a[1]) * uz) / (ux * ux + uz * uz)));
      chain[i] = [d.a[0] + ux * f, d.a[1] + uz * f];
    });
    chain[0] = [sx, sz];
    chain[chain.length - 1] = [tx, tz];
    // leg(m)마다 끊은 점 → 0.5m 격자 A*로 잇기
    const marks: Pt[] = [chain[0]];
    let acc = 0, wadeAcc = Infinity;
    for (let i = 1; i < chain.length; i++) {
      const d = Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1]);
      acc += d; wadeAcc += d;
      // 물을 건너는 동안은 자주 끊는다: 물은 비용이 커서 한 번에 이으면 물가 땅을 넓게 뒤지다 포기한다
      const mid = mode === 'foot' && wadeAcc >= 2 * K && this.terrain.isWater(chain[i][0], chain[i][1]) && this.terrain.wadeKind(chain[i][0], chain[i][1]) > 0;
      // 다리에 오르는 곳과 내리는 곳에서도 끊는다
      const deck = deckCell[i] && i + 1 < chain.length && (deckCell[i - 1] !== deckCell[i] || deckCell[i + 1] !== deckCell[i]);
      if (acc >= P.leg || mid || deck || i === chain.length - 1) { marks.push(chain[i]); acc = 0; if (mid) wadeAcc = 0; }
    }
    const out: Pt[] = [];
    for (let i = 0; i + 1 < marks.length; i++) {
      const [ax, az] = marks[i], [bx, bz] = marks[i + 1];
      const ca = this.cellOf(ax, az), cb = this.cellOf(bx, bz);
      if (ca < 0 || cb < 0) return { path: null, miss: false, learnt: false };
      const cost = this.costView(mode, useRoads);
      // 끊은 점이 건물 안에 떨어지면 건물 밖으로 (가운데 점은 땅만 보고 잡았다)
      const built = (c: number) => this.occ.ownerOf(c) > 0 || !!this.colliders?.block.get(c);
      const ea = i === 0 || built(ca) ? this.exitCell(ca, cost) : ca, eb = i + 2 === marks.length || built(cb) ? this.exitCell(cb, cost) : cb;
      const leg = yield* this.grid(ea, eb, mode, useRoads, ea === ca ? ax : this.center(ea)[0], ea === ca ? az : this.center(ea)[1], eb === cb ? bx : this.center(eb)[0], eb === cb ? bz : this.center(eb)[1], P.legExpand);
      if (!leg) {
        let learnt = false;
        const C = this.coarseGrid(), steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
        for (const [cx, cz] of chain) {
          if (Math.min(Math.hypot(cx - ax, cz - az), Math.hypot(cx - bx, cz - bz)) > steps) continue;
          const [ci, cj] = cOf(cx, cz), kk = cj * C.n + ci;
          if (ver === this.ver && this.partly.get(kk) && this.coarseCost(ci, cj, mode) !== Infinity) { this.dead[mode].add(kk); learnt = true; }
        }
        return { path: null, miss: false, learnt };
      }
      out.push(...(out.length ? leg.slice(1) : leg));
    }
    out[0] = [sx, sz];
    out.push([tx, tz]);
    return { path: out, miss: false, learnt: false };
  }

  // ── 격자 A* ──────────────────────

  private *grid(cs: number, ct: number, mode: TravelMode, useRoads: boolean, sx: number, sz: number, tx: number, tz: number, max = MOVEMENT.path.maxExpand): Search<Pt[] | null> {
    if (cs === ct) return [[sx, sz], [tx, tz]];
    const cost = this.costView(mode, useRoads);
    const n = this.n;
    const hk = MOVEMENT.path.greedy / this.maxMult(mode, useRoads);
    this.trim();
    const gen = ++this.gen, slot = this.slot, H = this.heaps[slot];
    const workOf = (p: Page) => p.work[slot] ?? (p.work[slot] = this.newWork());
    const [gx, gz] = [ct % n, (ct / n) | 0];
    const h = (i: number, j: number) => {
      const dx = Math.abs(i - gx), dz = Math.abs(j - gz);
      return (Math.max(dx, dz) + 0.41421 * Math.min(dx, dz)) * hk;
    };
    // 출발·도착 칸은 막혀 있어도 (문 앞·건물 안) 지나갈 수 있다
    const cellCost = (i: number, j: number) => {
      const c = j * n + i;
      const k = cost.atIJ(i, j);
      return c === cs || c === ct ? Math.min(k, 3) : k;
    };
    let size = 0;
    const push = (c: number, f: number) => {
      if (size >= H.c.length) {
        const C = new this.Cells(H.c.length * 2); C.set(H.c); H.c = C;
        const F = new Float32Array(H.f.length * 2); F.set(H.f); H.f = F;
      }
      const hc = H.c, hf = H.f;
      let i = size++;
      while (i > 0) {
        const q = (i - 1) >> 1;
        if (hf[q] <= f) break;
        hf[i] = hf[q]; hc[i] = hc[q]; i = q;
      }
      hf[i] = f; hc[i] = c;
    };
    const pop = () => {
      const hc = H.c, hf = H.f;
      const top = hc[0];
      const lf = hf[--size], lc = hc[size];
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= size) break;
        if (k + 1 < size && hf[k + 1] < hf[k]) k++;
        if (hf[k] >= lf) break;
        hf[i] = hf[k]; hc[i] = hc[k]; i = k;
      }
      hf[i] = lf; hc[i] = lc;
      return top;
    };
    {
      const si = cs % n, sj = (cs / n) | 0, P = workOf(this.pageAt(si, sj)), o = ((sj & PM) << PB) | (si & PM);
      P.g[o] = 0; P.stamp[o] = gen; P.parent[o] = -1;
      push(cs, h(si, sj));
    }
    let expanded = 0, found = false;
    while (size > 0) {
      const c = pop();
      const ci = c % n, cj = (c / n) | 0;
      const page = this.pageAt(ci, cj), P = workOf(page), pi = ci & PM, pj = cj & PM, po = (pj << PB) | pi;
      if (P.closed[po] === gen) continue;
      P.closed[po] = gen;
      if (c === ct) { found = true; break; }
      if (++expanded > max) break;
      if ((expanded & 63) === 0) { this.stats.cells += 64; if ((this.quota -= 64) <= 0) yield; }
      const gc = P.g[po];
      const A = cost.cells(page), k0 = A[po], cc = (c === cs || c === ct) && k0 > 3 ? 3 : k0;
      // 조각 안쪽 칸은 이웃도 같은 조각이라 바로 읽는다
      const inner = pi > 0 && pi < PM && pj > 0 && pj < PM;
      for (let dj = -1; dj <= 1; dj++) {
        const nj = cj + dj;
        if (nj < 0 || nj >= n) continue;
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di;
          if (ni < 0 || ni >= n) continue;
          const Q = inner ? P : workOf(this.pageAt(ni, nj)), qo = ((nj & PM) << PB) | (ni & PM);
          if (Q.closed[qo] === gen) continue;
          let k: number;
          const diag = di && dj;
          if (inner) {
            k = A[qo];
            const q = nj * n + ni;
            if (k > 3 && (q === cs || q === ct)) k = 3;
            if (k === Infinity) continue;
            // 대각선은 양옆이 막혀 있으면 못 간다 (모서리 끼임 방지)
            if (diag && ((A[po + di] === Infinity && c + di !== cs && c + di !== ct) || (A[po + dj * PS] === Infinity && c + dj * n !== cs && c + dj * n !== ct))) continue;
          } else {
            k = cellCost(ni, nj);
            if (k === Infinity) continue;
            if (diag && (cellCost(ni, cj) === Infinity || cellCost(ci, nj) === Infinity)) continue;
          }
          const ng = gc + (diag ? 1.41421 : 1) * (cc + k) * 0.5;
          if (Q.stamp[qo] === gen && Q.g[qo] <= ng) continue;
          Q.stamp[qo] = gen; Q.g[qo] = ng; Q.parent[qo] = c;
          push(nj * n + ni, ng + h(ni, nj));
        }
      }
    }
    this.stats.expanded += expanded;
    if (!found) return null;
    const cells: number[] = [];
    for (let c = ct; c !== -1;) {
      cells.push(c);
      const i = c % n, j = (c / n) | 0;
      c = workOf(this.pageAt(i, j)).parent[((j & PM) << PB) | (i & PM)];
    }
    cells.reverse();
    return this.smooth(cells, cost, cs, ct, sx, sz, tx, tz);
  }

  /** 시선이 통하고 지면 배율이 나빠지지 않는 곳은 건너뛴다 (지그재그 제거) */
  private smooth(cells: number[], cost: CostView, cs: number, ct: number, sx: number, sz: number, tx: number, tz: number): Pt[] {
    const pts: Pt[] = cells.map((c) => this.center(c));
    pts[0] = [sx, sz];
    pts[pts.length - 1] = [tx, tz];
    const cellCost = (c: number) => (c === cs || c === ct ? Math.min(cost.at(c), 3) : cost.at(c));
    const out: Pt[] = [pts[0]];
    let a = 0;
    while (a < pts.length - 1) {
      let worst = cellCost(cells[a]);
      let b = a + 1;
      for (let k = a + 1; k < pts.length; k++) {
        worst = Math.max(worst, cellCost(cells[k]));
        if (k - a > MOVEMENT.path.smoothSpan / this.cell) break;
        if (this.lineOk(pts[a], pts[k], cost, worst * 1.02, cs, ct)) b = k;
        else break;
      }
      out.push(pts[b]);
      a = b;
    }
    return out;
  }

  private lineOk(p: Pt, q: Pt, cost: CostView, limit: number, cs: number, ct: number) {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const steps = Math.ceil(L / (this.cell * 0.5));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const c = this.cellOf(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t);
      if (c < 0) return false;
      const k = c === cs || c === ct ? Math.min(cost.at(c), 3) : cost.at(c);
      if (k > limit) return false;
    }
    return true;
  }

  // ── 길 그래프 ────────────────────

  private buildGraph(): GV[] {
    const key = `${this.roads.version}${this.flood ? 'f' : ''}`;
    if (this.graph && this.graph.key === key) return this.graph.vs;
    const vs: GV[] = [];
    const nodeV = new Map<number, number>();
    const vOfNode = (id: number) => {
      let v = nodeV.get(id);
      if (v === undefined) {
        const nd = this.roads.node(id)!;
        v = vs.push({ x: nd.x, z: nd.z, links: [] }) - 1;
        nodeV.set(id, v);
      }
      return v;
    };
    for (const e of this.roads.roads.edges) {
      const acc = this.roads.lengths(e);
      const L = acc[acc.length - 1];
      const n = Math.max(1, Math.round(L / ROAD_RULES.graphStep));
      // 모드별 1m 비용 [foot, cart] — 수레는 못 다니는 등급(소로)에 들어갈 수 없다
      const unit = (['foot', 'cart'] as TravelMode[]).map((m) => {
        const deck = e.bridge !== undefined ? this.terrain.deckAt(...e.pts[e.pts.length >> 1]) : null;
        // 짓는 중이거나 무너진 다리는 바닥이 없다
        if (e.bridge !== undefined && (!deck || deck.shut)) return Infinity;
        if (deck && ((m === 'cart' && !deck.cart) || (deck.floodShut && this.flood))) return Infinity;
        const mult = roadGrade(e.grade).allows.includes(m) ? speedMult(m, e.grade) * (deck?.speed ?? 1) : 0;
        return mult > 0 ? 1 / mult : Infinity;
      });
      let prevV = vOfNode(e.a), prevI = 0;
      for (let k = 1; k <= n; k++) {
        let v: number, idx: number;
        if (k === n) { v = vOfNode(e.b); idx = e.pts.length - 1; }
        else {
          idx = nearestIdx(acc, (L * k) / n);
          if (idx <= prevI || idx >= e.pts.length - 1) continue;
          v = vs.push({ x: e.pts[idx][0], z: e.pts[idx][1], links: [] }) - 1;
        }
        const pts = e.pts.slice(prevI, idx + 1) as Pt[];
        const len = acc[idx] - acc[prevI];
        const cost = unit.map((u) => len * u);
        vs[prevV].links.push({ to: v, cost, pts });
        vs[v].links.push({ to: prevV, cost, pts: [...pts].reverse() });
        prevV = v; prevI = idx;
      }
    }
    this.graph = { ver: this.ver, key, vs };
    return vs;
  }

  /**
   * 길 위 경로가 노드(교차점·이음매)에서 꺾이면, 노드 바로 앞뒤를 2차 곡선으로 잇는다.
   * 곡선 반경 = 그 노드에 붙은 길 중 가장 좁은 길 폭 절반 × 0.8 → 교차점 바닥 안쪽으로 돈다 (수레가 모서리 밖 땅을 밟지 않게).
   */
  roundJunctions(path: Pt[]): Pt[] {
    if (path.length < 3) return path;
    const nodes = this.roads.roads.nodes;
    const out: Pt[] = [path[0]];
    for (let i = 1; i < path.length - 1; i++) {
      const p = path[i];
      const nd = nodes.find((n) => Math.abs(n.x - p[0]) < 0.05 && Math.abs(n.z - p[1]) < 0.05);
      if (!nd) { if (dist2(p, out[out.length - 1]) > 1e-3) out.push(p); continue; }
      const widths = this.roads.edgesAt(nd.id).map((e) => edgeWidth(e) / 2);
      const r = Math.min(...widths) * 0.8;
      // 앞뒤로 r만큼 떨어진 점
      const back = along(path, i, -1, r), fwd = along(path, i, 1, r);
      const din = [p[0] - back.p[0], p[1] - back.p[1]], dout = [fwd.p[0] - p[0], fwd.p[1] - p[1]];
      const turn = Math.abs(Math.atan2(din[0] * dout[1] - din[1] * dout[0], din[0] * dout[0] + din[1] * dout[1]));
      if (turn < 0.15) { out.push(p); continue; }
      // 이미 넣은 점 중 back보다 노드에 가까운 것은 뺀다
      while (out.length > 1 && dist2(out[out.length - 1], p) < r - 1e-6) out.pop();
      for (let k = 0; k <= 6; k++) {
        const t = k / 6, u = 1 - t;
        out.push([u * u * back.p[0] + 2 * u * t * p[0] + t * t * fwd.p[0], u * u * back.p[1] + 2 * u * t * p[1] + t * t * fwd.p[1]]);
      }
      i = fwd.i - 1;
    }
    out.push(path[path.length - 1]);
    return out;
  }

  private *viaRoads(sx: number, sz: number, tx: number, tz: number, mode: TravelMode): Search<Pt[] | null> {
    const vs = this.buildGraph();
    const P = MOVEMENT.path;
    const gCost = 1 / speedMult(mode, 'ground');
    const near = (x: number, z: number) => vs
      .map((v, i) => ({ i, d: Math.hypot(v.x - x, v.z - z) }))
      .filter((o) => o.d <= P.roadEntryRadius)
      .sort((a, b) => a.d - b.d)
      .slice(0, P.entryCandidates);
    const S = near(sx, sz), T = near(tx, tz);
    if (!S.length || !T.length) return null;
    const mi = mode === 'foot' ? 0 : 1;
    const dist = new Float64Array(vs.length).fill(Infinity);
    const prev = new Int32Array(vs.length).fill(-1);
    const prevLink = new Int32Array(vs.length).fill(-1);
    const open: number[] = [];
    for (const s of S) { dist[s.i] = s.d * gCost * 1.15; open.push(s.i); }
    const exit = new Map(T.map((t) => [t.i, t.d * gCost * 1.15]));
    // 작은 그래프 → 배열 다익스트라
    const done = new Uint8Array(vs.length);
    for (;;) {
      let bi = -1, bd = Infinity;
      for (let k = 0; k < open.length; k++) if (!done[open[k]] && dist[open[k]] < bd) { bd = dist[open[k]]; bi = k; }
      if (bi < 0) break;
      const v = open[bi];
      open.splice(bi, 1);
      done[v] = 1;
      vs[v].links.forEach((l, li) => {
        const nd = dist[v] + l.cost[mi];
        if (nd < dist[l.to]) { dist[l.to] = nd; prev[l.to] = v; prevLink[l.to] = li; open.push(l.to); }
      });
    }
    let best = -1, bc = Infinity;
    for (const [v, ex] of exit) if (dist[v] + ex < bc) { bc = dist[v] + ex; best = v; }
    const direct = Math.hypot(tx - sx, tz - sz) * gCost * 1.1;
    if (best < 0 || bc >= direct) return null;
    // 길 위 꺾은선
    const chain: Pt[][] = [];
    let v = best;
    while (prev[v] !== -1) { chain.push(vs[prev[v]].links[prevLink[v]].pts); v = prev[v]; }
    chain.reverse();
    const entry = vs[v], exitV = vs[best];
    const road: Pt[] = this.roundJunctions(chain.flat());
    const ca = this.cellOf(sx, sz), cb = this.cellOf(tx, tz), ea = this.cellOf(entry.x, entry.z), eb = this.cellOf(exitV.x, exitV.z);
    if (ca < 0 || cb < 0 || ea < 0 || eb < 0) return null;
    const a = yield* this.grid(ca, ea, mode, true, sx, sz, entry.x, entry.z, P.legExpand);
    const b = a && (yield* this.grid(eb, cb, mode, true, exitV.x, exitV.z, tx, tz, P.legExpand));
    // 길 끝까지 못 가면(강 건너 길 등) 굵은 격자로
    if (!a || !b) return null;
    return [...a, ...road.slice(1), ...b.slice(1)];
  }
}

/** 경로 i번 점에서 dir(±1) 쪽으로 거리 r만큼 간 점과, 그다음 꼭짓점 번호 */
function along(path: Pt[], i: number, dir: 1 | -1, r: number): { p: Pt; i: number } {
  let left = r, j = i;
  while (j + dir >= 0 && j + dir < path.length) {
    const a = path[j], b = path[j + dir];
    const d = dist2(a, b);
    if (d >= left) { const t = left / d; return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], i: j + dir }; }
    left -= d;
    j += dir;
  }
  return { p: path[j], i: j };
}

/** 두 점 사이 거리 */
const dist2 = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function nearestIdx(acc: number[], s: number) {
  let lo = 0, hi = acc.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (acc[m] < s) lo = m + 1; else hi = m; }
  return lo > 0 && s - acc[lo - 1] < acc[lo] - s ? lo - 1 : lo;
}

/** 캐시된 경로의 끝점을 지금 위치·목표로 바꾼다 */
function fixEnds(p: Pt[], sx: number, sz: number, tx: number, tz: number): Pt[] {
  const out = p.slice();
  out[0] = [sx, sz];
  out[out.length - 1] = [tx, tz];
  return out;
}
