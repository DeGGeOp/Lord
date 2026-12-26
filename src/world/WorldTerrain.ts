import type { KoreaTerrain } from '../korea/KoreaTerrain';
import { WORLD } from '../data/world';
import { clamp } from '../core/rng';
import { Terrain, WATER_LEVEL } from './Terrain';

const PB = 6, PS = 1 << PB, PM = PS - 1;
/** 고친 땅 한 조각: 처음 땅에서 달라진 높이 · 판 깊이 · 드러난 흙 */
interface Edit { d: Float32Array; dug: Float32Array; soil: Float32Array }

/**
 * 한반도 한 장의 땅 (Terrain과 같은 방법으로 쓴다).
 * 큰 모양은 KoreaTerrain이 셈하고, 여기서는 둘러본 곳의 높이를 128m 조각으로 들고 있다가 오래 안 쓰면 버린다.
 * 사람이 고친 땅(길 고르기·흙 파기)은 조각마다 기록으로 남아, 버렸다 다시 만들어도 그대로다.
 */
export class WorldTerrain extends Terrain {
  private pages = new Map<number, Float32Array>();
  private edits = new Map<number, Edit>();
  private lastK = -1;
  private last!: Float32Array;
  private px: number;
  /** 새로 셈한 조각 수 (작업자가 만든 타일을 받아 쓰면 늘지 않는다) */
  made = 0;
  constructor(readonly korea: KoreaTerrain, seed: number) {
    // 한 변: 한반도를 감싸는 정사각형, 조각과 지형 타일이 맞물리게 128m의 짝수 배
    super({ seed, size: Math.ceil(Math.max(korea.halfX, korea.halfZ) / 128) * 256, cell: WORLD.cell, paged: true });
    this.px = Math.ceil(this.res / PS);
  }

  private page(k: number): Float32Array {
    if (k === this.lastK) return this.last;
    let p = this.pages.get(k);
    if (p) { this.pages.delete(k); this.pages.set(k, p); }   // 최근에 쓴 것을 뒤로
    else {
      p = new Float32Array(PS * PS);
      const pi = k % this.px, pj = (k - pi) / this.px, x0 = pi * PS * this.cell - this.half, z0 = pj * PS * this.cell - this.half;
      for (let j = 0; j < PS; j++) for (let i = 0; i < PS; i++) p[(j << PB) | i] = this.korea.heightAt(x0 + i * this.cell, z0 + j * this.cell);
      this.made++;
      this.keep(k, p);
    }
    this.lastK = k; this.last = p;
    return p;
  }
  private keep(k: number, p: Float32Array) {
    const e = this.edits.get(k);
    if (e) for (let o = 0; o < p.length; o++) p[o] += e.d[o];
    this.pages.set(k, p);
    if (this.pages.size > WORLD.heightPages) this.pages.delete(this.pages.keys().next().value!);
  }
  /** 작업자가 만든 가장 고운 지형 타일(128m, 65×65 정점)의 처음 높이를 받아 다시 셈하지 않는다 */
  adopt(x0: number, z0: number, pos: Float32Array) {
    const i = (x0 + this.half) / this.cell, j = (z0 + this.half) / this.cell;
    if (i & PM || j & PM || i < 0 || j < 0 || i >= this.res || j >= this.res) return;
    const k = (j >> PB) * this.px + (i >> PB);
    if (this.pages.has(k)) return;
    const p = new Float32Array(PS * PS);
    for (let b = 0; b < PS; b++) for (let a = 0; a < PS; a++) p[(b << PB) | a] = pos[(b * (PS + 1) + a) * 3 + 1];
    this.keep(k, p);
  }

  private split(k: number): [number, number] { const i = k % this.res, j = (k - i) / this.res; return [(j >> PB) * this.px + (i >> PB), ((j & PM) << PB) | (i & PM)]; }
  override vertexHeight(i: number, j: number): number {
    i = clamp(i, 0, this.res - 1); j = clamp(j, 0, this.res - 1);
    return this.page((j >> PB) * this.px + (i >> PB))[((j & PM) << PB) | (i & PM)];
  }
  override vertexY(k: number): number { const [p, o] = this.split(k); return this.page(p)[o]; }
  override setVertexY(k: number, y: number) { const [p, o] = this.split(k), h = this.page(p); this.edit(p).d[o] += y - h[o]; h[o] = y; }
  override dugAt(k: number): number { const [p, o] = this.split(k); return this.edits.get(p)?.dug[o] ?? 0; }
  override soilAt(k: number): number { const [p, o] = this.split(k); return this.edits.get(p)?.soil[o] ?? 0; }
  override setSoil(k: number, v: number) { const [p, o] = this.split(k); if (v || this.edits.has(p)) this.edit(p).soil[o] = v; }
  override setDug(k: number, depth: number) {
    const [p, o] = this.split(k), was = this.edits.get(p)?.dug[o] ?? 0;
    if (was === depth) return;
    this.setVertexY(k, this.vertexY(k) + was - depth);
    this.edit(p).dug[o] = depth;
  }
  private edit(p: number): Edit {
    let e = this.edits.get(p);
    if (!e) this.edits.set(p, (e = { d: new Float32Array(PS * PS), dug: new Float32Array(PS * PS), soil: new Float32Array(PS * PS) }));
    return e;
  }
  override clearDug(): [number, number, number, number] | null {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [p, e] of this.edits) for (let o = 0; o < e.dug.length; o++) {
      if (!e.dug[o] && !e.soil[o]) continue;
      const pi = p % this.px, k = (((p - pi) / this.px) * PS + (o >> PB)) * this.res + pi * PS + (o & PM), [x, z] = this.vertexPos(k);
      this.setDug(k, 0); e.soil[o] = 0;
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    return x0 <= x1 ? [x0, z0, x1, z1] : null;
  }
  /** 이 범위에 고친 땅이 있는가 (지형 타일이 받아 그린다) */
  edited(x0: number, z0: number, x1: number, z1: number): boolean {
    const f = (v: number) => clamp(Math.floor((v + this.half) / this.cell / PS), 0, this.px - 1);
    if (!this.edits.size) return false;
    if ((f(x1) - f(x0) + 1) * (f(z1) - f(z0) + 1) > this.edits.size) {
      for (const p of this.edits.keys()) { const i = p % this.px, j = (p - i) / this.px; if (i >= f(x0) && i <= f(x1) && j >= f(z0) && j <= f(z1)) return true; }
      return false;
    }
    for (let j = f(z0); j <= f(z1); j++) for (let i = f(x0); i <= f(x1); i++) if (this.edits.has(j * this.px + i)) return true;
    return false;
  }
  /** 고친 땅이면 그 정점의 달라진 높이 (조각을 만들지 않는다) */
  deltaAt(x: number, z: number): number {
    const i = Math.round((x + this.half) / this.cell), j = Math.round((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.res || j >= this.res) return 0;
    return this.edits.get((j >> PB) * this.px + (i >> PB))?.d[((j & PM) << PB) | (i & PM)] ?? 0;
  }

  /** 물: 바다, 그리고 바다보다 높은 곳을 흐르는 강 (강바닥보다 높여 메운 땅은 물이 아니다) */
  override isWater(x: number, z: number): boolean {
    const y = this.heightAt(x, z);
    if (y < WATER_LEVEL + 0.3) return true;
    const r = this.korea.river(x, z);
    return r.edge < 0.3 && y < r.y + 0.1;
  }
  override inBounds(x: number, z: number, margin = 0): boolean { return Math.abs(x) < this.korea.halfX - margin && Math.abs(z) < this.korea.halfZ - margin; }
  override seaDepth(x: number, z: number): number { return -this.korea.coast(x, z); }
  override raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number) {
    // 먼 곳은 셈으로 어림하고 (조각을 만들지 않게), 닿는 자리 가까이만 고친 땅까지 본다
    const far = this.korea.raycast(ox, oy, oz, dx, dy, dz);
    if (!far) return null;
    const t = Math.max(0, Math.hypot(far.x - ox, far.y - oy, far.z - oz) - 30);
    return super.raycast(ox + dx * t, oy + dy * t, oz + dz * t, dx, dy, dz, 90) ?? far;
  }

  /** 들고 있는 조각 수 · 고친 조각 수 · 메모리 (바이트) */
  get memory() { return { pages: this.pages.size, edits: this.edits.size, bytes: (this.pages.size + this.edits.size * 3) * PS * PS * 4 }; }
}
