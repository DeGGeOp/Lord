import { AI_BRIDGE as A } from '../data/ai/bridges';
import { VEIN } from '../data/ores';
import { WATER_CLASSES, WATERWAYS } from '../data/waterways';
import { depthOf } from '../world/Waterways';
import type { Bank, BankSpot, Shore } from '../campaign/geo';
import type { KoreaTerrain } from './KoreaTerrain';

/** 이보다 좁은 개울은 걸어서 건너므로 땅을 가르지 않는다 */
const BROOK = WATER_CLASSES[0].maxW;

/**
 * 고을 둘레를 강으로 가른 칸 지도: 관아 쪽 0, 건너편 1~, 물 -1.
 * AI가 건너편 땅과 다리 자리를 보는 데 쓴다 (campaign/bridges). 땅에서 셈하므로 저장하지 않는다. (ox, oz) = 고을 원점의 지도 좌표
 */
export class Banks implements Shore {
  readonly list: Bank[] = [];
  readonly spots: BankSpot[] = [];
  private n = Math.round((A.half * 2) / A.cell);
  private g = new Int16Array(this.n * this.n).fill(-1);
  constructor(private t: KoreaTerrain, private ox: number, private oz: number, private hall: [number, number], owns: (x: number, z: number) => boolean) {
    const C = A.cell, n = this.n, g = this.g, kind = new Uint8Array(n * n), y = new Float32Array(n * n), next = [1, -1, n, -n];
    const mid = (k: number): [number, number] => [ox + hall[0] - A.half + ((k % n) + 0.5) * C, oz + hall[1] - A.half + (Math.floor(k / n) + 0.5) * C];
    for (let k = 0; k < n * n; k++) {
      const [x, z] = mid(k), r = t.river(x, z), edge = r.w > BROOK ? r.edge : Infinity;
      kind[k] = edge < 0.3 || t.coast(x, z) < 2 ? 1 : edge < C / 2 ? 2 : 0;
      if (kind[k] !== 1) y[k] = t.heightAt(x, z);
    }
    const at = (k: number, d: number) => { const j = k + d; return j < 0 || j >= n * n || (Math.abs(d) === 1 && Math.floor(j / n) !== Math.floor(k / n)) ? -1 : j; };
    // 관아 쪽부터 퍼뜨린다
    const c = (n >> 1) * n + (n >> 1); let start = -1, bd = Infinity;
    for (let k = 0; k < n * n; k++) if (!kind[k]) { const d = Math.hypot((k % n) - (c % n), Math.floor(k / n) - Math.floor(c / n)); if (d < bd) { bd = d; start = k; } }
    let id = 0;
    const fill = (s: number) => {
      const b: Bank = { id, flat: 0, wood: 0, hill: 0, near: Infinity }, q = [s]; g[s] = id;
      while (q.length) {
        const k = q.pop()!, [x, z] = mid(k); let s0 = 0;
        for (const d of next) { const j = at(k, d); if (j < 0) continue; if (kind[j] !== 1) s0 = Math.max(s0, Math.abs(y[j] - y[k]) / C); if (!kind[j] && g[j] < 0) { g[j] = id; q.push(j); } }
        if (!owns(x - ox, z - oz)) continue;
        if (s0 < A.flat) { b.flat++; b.near = Math.min(b.near, Math.hypot(x - ox - hall[0], z - oz - hall[1])); }
        if (y[k] >= VEIN.minHeight && s0 >= VEIN.minSlope) b.hill++;
        if (t.forest(x, z, y[k], s0) > A.wood) b.wood++;
      }
      if (!id || b.flat >= A.least) this.list.push(b);
      id++;
    };
    if (start >= 0) fill(start);
    for (let k = 0; k < n * n; k++) if (!kind[k] && g[k] < 0) fill(k);
    // 물가 칸: 강을 건너지 않고 닿는 이웃을 따른다
    for (let k = 0; k < n * n; k++) if (kind[k] === 2) {
      const [x, z] = mid(k);
      for (const d of [...next, n + 1, n - 1, 1 - n, -n - 1]) { const j = at(k, d); if (j < 0 || kind[j] || g[j] < 0) continue; const [u, v] = mid(j); if (!t.crossings(x, z, u, v).some((q) => q.w > BROOK)) { g[k] = g[j]; break; } }
    }
    this.find();
  }
  /** 이 자리(고을 좌표)가 강 어느 쪽인가. 보는 범위 밖은 관아 쪽으로 친다 */
  at(x: number, z: number): number {
    const i = Math.floor((x - this.hall[0] + A.half) / A.cell), j = Math.floor((z - this.hall[1] + A.half) / A.cell);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? 0 : this.g[j * this.n + i];
  }
  /** 강을 훑어 양쪽이 다른 땅인 자리를 모은다 */
  private find() {
    const S = A.spot, t = this.t, hx = this.ox + this.hall[0], hz = this.oz + this.hall[1], R = A.half - A.cell * 2;
    const add = (x: number, z: number, w: number, dx: number, dz: number, river: string) => {
      if (w <= BROOK || Math.abs(x - hx) > R || Math.abs(z - hz) > R || t.coast(x, z) < S.sea) return;
      if (t.p.fill && t.heightAt(x, z) > t.river(x, z).y - WATERWAYS.edgeDepth) return; // 터에 메워진 강 (예전 저장)
      const side = (g: number, m: number): [number, number] => [x + g * dx * (w / 2 + m), z + g * dz * (w / 2 + m)];
      const look = (g: number) => { for (const m of [7, 11]) { const [u, v] = side(g, m), s = this.at(u - this.ox, v - this.oz); if (s >= 0) return s; } return -1; };
      let a = look(-1), b = look(1);
      if (a < 0 || b < 0 || a === b) return;
      const h = (g: number, m: number) => t.heightAt(...side(g, m));
      if (Math.abs(h(-1, 2) - h(1, 2)) / (w + 4) > S.tilt || [-1, 1].some((g) => Math.abs(h(g, 8) - h(g, 2)) / 6 > S.bank || t.river(...side(g, 2.5)).edge < 1)) return;
      if (a > b) { [a, b] = [b, a]; dx = -dx; dz = -dz; }
      const ford = !!t.fordAt(x, z);
      this.spots.push({ x, z, dx, dz, w, depth: ford ? WATERWAYS.ford.depth : depthOf(w), river, a, b, ford, far: Math.hypot(x - hx, z - hz) });
    };
    for (const f of t.p.fords) add(f.x, f.z, f.w, -f.dz, f.dx, t.river(f.x, f.z).name);
    for (const r of t.p.rivers) for (let k = 0; k + 7 < r.pts.length; k += 4) {
      const p = r.pts, L = Math.hypot(p[k + 4] - p[k], p[k + 5] - p[k + 1]);
      if (!L || Math.min(Math.abs(p[k] - hx), Math.abs(p[k + 4] - hx)) > R + L || Math.min(Math.abs(p[k + 1] - hz), Math.abs(p[k + 5] - hz)) > R + L) continue;
      const m = Math.max(1, Math.round(L / S.step)), ux = (p[k + 4] - p[k]) / L, uz = (p[k + 5] - p[k + 1]) / L;
      for (let i = 0; i < m; i++) { const q = (i + 0.5) / m; add(p[k] + (p[k + 4] - p[k]) * q, p[k + 1] + (p[k + 5] - p[k + 1]) * q, p[k + 2] + (p[k + 6] - p[k + 2]) * q, -uz, ux, r.name); }
    }
  }
}
