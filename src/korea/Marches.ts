import type { March } from '../campaign/geo';
import { MARCH } from '../data/campaign';
import type { KoreaTerrain } from './KoreaTerrain';
import type { Place } from './places';

const DI = [1, 1, 0, -1, -1, -1, 0, 1], DJ = [0, 1, 1, 1, 0, -1, -1, -1];
/** 물길을 되도록 피하게 하는 값 (길을 고를 때만 — 걸리는 날에는 넣지 않는다) */
const SEA_AVOID = 200;

/** 한 고을로 모이는 길 나무: 칸마다 고을까지의 값과 다음 칸 방향 */
interface Tree { dist: Float32Array; dir: Uint8Array; heap: number[]; done: boolean }

/**
 * 행군 길찾기 (한반도 전체). 굵은 칸(MARCH.cellKm)마다 땅의 험함을 셈하고, 고을마다 한 번 퍼뜨려 "어느 칸에서든 그 고을로 가는 길"을 만든다.
 * 그래서 부대가 어디 있든 곧바로 길이 나온다. 여러 프레임에 나눠 만들고(step), 급하면 그 자리에서 마친다.
 * 가까이(고을 둘레)에서는 실제 부대가 되어 게임 길찾기(systems/Pathfinder)로 걷는다. 좌표는 지도 좌표(m).
 */
export class Marches {
  readonly cell: number;
  readonly w: number;
  readonly h: number;
  private y: Float32Array;
  /** 칸 종류: 0 아직 · 1 뭍 · 2 바다 · 3 못 감 · 4 얕은 물 · 5 큰 강 · 6 나루가 있는 강 */
  private kind: Uint8Array;
  private trees = new Map<string, Tree>();
  private cache = new Map<string, March | null>();
  private ferries: Place[];
  constructor(private t: KoreaTerrain, private halls: Record<string, [number, number]>, private places: Place[]) {
    this.cell = MARCH.cellKm * t.km;
    this.w = Math.ceil((t.halfX * 2) / this.cell); this.h = Math.ceil((t.halfZ * 2) / this.cell);
    this.y = new Float32Array(this.w * this.h); this.kind = new Uint8Array(this.w * this.h);
    this.ferries = places.filter((p) => p.kind === 'ferry');
    this.order = Object.keys(halls);
  }
  private order: string[];
  private at(k: number): [number, number] { return [((k % this.w) + 0.5) * this.cell - this.t.halfX, (Math.floor(k / this.w) + 0.5) * this.cell - this.t.halfZ]; }
  private key(x: number, z: number) {
    const i = Math.max(0, Math.min(this.w - 1, Math.floor((x + this.t.halfX) / this.cell))), j = Math.max(0, Math.min(this.h - 1, Math.floor((z + this.t.halfZ) / this.cell)));
    return j * this.w + i;
  }
  private look(k: number): number {
    if (this.kind[k]) return this.kind[k];
    const [x, z] = this.at(k), t = this.t; let kind = 1;
    if (t.regionAt(x, z) === 10) kind = 3;
    else {
      const y = (this.y[k] = t.heightAt(x, z));
      const r = t.river(x, z);
      if (r.edge < this.cell * 0.5) { this.y[k] = Math.max(y, r.y); kind = r.w < MARCH.fordW ? 4 : this.ferries.some((p) => Math.hypot(p.x - x, p.z - z) < Math.max(this.cell * 2, 80)) ? 6 : 5; }
      else if (y < 0) kind = 2;
    }
    return (this.kind[k] = kind);
  }
  /** 옆 칸으로 가는 날 (겨울 배율 따로) */
  private hop(a: number, b: number, len: number): { d: number; winter: number; sea: boolean } | null {
    const ka = this.look(a), kb = this.look(b);
    if (kb === 3) return null;
    if (kb === 2 || ka === 2) return { d: len / MARCH.boatPerDay + (ka !== kb ? MARCH.embark : 0), winter: 1, sea: true };
    const s = Math.abs(this.y[a] - this.y[b]) / len, high = Math.max(this.y[a], this.y[b]) / Math.max(1, this.t.km);
    let d = (len / MARCH.perDay) * (1 + Math.min(MARCH.slopeMax, s * MARCH.slope));
    // 물을 건너는 값은 들어설 때 한 번
    if (kb !== ka && kb >= 4) d += kb === 4 ? MARCH.cross.ford : kb === 5 ? MARCH.cross.wide : MARCH.cross.ferry;
    return { d, winter: 1 + MARCH.winter.base + Math.min(MARCH.winter.max, s * MARCH.winter.slope + (high > MARCH.winter.high ? MARCH.winter.highAdd : 0)), sea: false };
  }
  private tree(id: string): Tree {
    let T = this.trees.get(id);
    if (!T) {
      const n = this.w * this.h, k = this.key(...this.halls[id]);
      T = { dist: new Float32Array(n).fill(Infinity), dir: new Uint8Array(n).fill(255), heap: [k], done: false };
      T.dist[k] = 0; this.trees.set(id, T);
    }
    return T;
  }
  private grow(T: Tree, until: number) {
    const H = T.heap, D = T.dist, W = this.w;
    let c = 0;
    while (H.length) {
      if ((++c & 511) === 0 && performance.now() > until) return;
      const k = H[0], last = H.pop()!;
      if (H.length) { let i = 0; const v = D[last]; for (;;) { let q = i * 2 + 1; if (q >= H.length) break; if (q + 1 < H.length && D[H[q + 1]] < D[H[q]]) q++; if (D[H[q]] >= v) break; H[i] = H[q]; i = q; } H[i] = last; }
      if (T.dir[k] & 64 && T.dir[k] !== 255) continue;     // 이미 굳은 칸
      T.dir[k] = T.dir[k] === 255 ? 64 | 8 : T.dir[k] | 64;
      const i0 = k % W, j0 = (k - i0) / W, base = D[k];
      for (let q = 0; q < 8; q++) {
        const i = i0 + DI[q], j = j0 + DJ[q]; if (i < 0 || j < 0 || i >= W || j >= this.h) continue;
        const m = j * W + i; if (T.dir[m] !== 255 && T.dir[m] & 64) continue;
        const e = this.hop(m, k, this.cell * (q & 1 ? Math.SQRT2 : 1)); if (!e || this.look(m) === 3) continue;
        const v = base + e.d + (e.sea ? SEA_AVOID : 0);
        if (v < D[m]) {
          D[m] = v; T.dir[m] = (q + 4) & 7;
          let p = H.length; H.push(m);
          while (p > 0) { const u = (p - 1) >> 1; if (D[H[u]] <= v) break; H[p] = H[u]; p = u; } H[p] = m;
        }
      }
    }
    T.done = true;
  }
  /** 틈날 때 조금씩 미리 만든다. 다 되었으면 true */
  step(ms: number): boolean {
    for (const id of this.order) { const T = this.tree(id); if (!T.done) { this.grow(T, performance.now() + ms); return false; } }
    return true;
  }
  /** 지도 좌표 (x,z)에서 그 고을까지 */
  path(x: number, z: number, to: string): March | null {
    const k0 = this.key(x, z), ck = `${k0}>${to}`, hit = this.cache.get(ck);
    if (hit !== undefined) return hit;
    const T = this.tree(to); if (!T.done) this.grow(T, Infinity);
    let out: March | null = null;
    if (Number.isFinite(T.dist[k0])) {
      const cells = [k0]; let k = k0;
      for (let g = 0; g < this.w * this.h; g++) { const d = T.dir[k] & 15; if (d > 7) break; k += DI[d] + DJ[d] * this.w; cells.push(k); }
      out = this.build(cells, [x, z], this.halls[to]);
    }
    this.cache.set(ck, out);
    if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value as string);
    return out;
  }
  private build(cells: number[], a: [number, number], b: [number, number]): March {
    // 칸 가운데를 이은 뒤 이웃끼리 고르게 펴서 (물 위는 그대로) 계단 모양을 없앤다
    let p = cells.map((k) => this.at(k)); p[0] = a; if (p.length > 1) p[p.length - 1] = b; else p.push(b);
    for (let r = 0; r < 2; r++) p = p.map((q, i) => (i && i < p.length - 1 ? [(p[i - 1][0] + q[0] * 2 + p[i + 1][0]) / 4, (p[i - 1][1] + q[1] * 2 + p[i + 1][1]) / 4] : q));
    const n = p.length, xs = new Float32Array(n), zs = new Float32Array(n), day = new Float32Array(n), win = new Float32Array(n), m = new Float32Array(n), reg = new Uint8Array(n);
    let sea = false; const via: string[] = [], cross = this.places.filter((q) => q.kind === 'pass' || q.kind === 'ferry');
    for (let i = 0; i < n; i++) {
      xs[i] = p[i][0]; zs[i] = p[i][1]; reg[i] = this.t.regionAt(p[i][0], p[i][1]);
      if (!i) continue;
      const L = Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]), e = this.hop(cells[i - 1] ?? cells[0], cells[i] ?? cells[cells.length - 1], Math.max(1, L)) ?? { d: L / MARCH.perDay, winter: 1, sea: false };
      m[i] = m[i - 1] + L; day[i] = day[i - 1] + e.d; win[i] = win[i - 1] + e.d * e.winter; sea ||= e.sea;
      for (const q of cross) if (!via.includes(q.name) && Math.hypot(q.x - xs[i], q.z - zs[i]) < this.cell * 2.5) via.push(q.name);
    }
    return { x: xs, z: zs, m, day, win, reg, sea, via, days: day[n - 1], length: m[n - 1] };
  }
}
