import { WATERWAYS } from '../data/waterways';
import type { KoreaTerrain } from '../korea/KoreaTerrain';
import { WORLD } from '../data/world';
import { clamp } from '../core/rng';
import { Terrain, WATER_LEVEL } from './Terrain';
import { waterClass } from './Waterways';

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
  /**
   * ox, oz = 이 땅의 (0, 0)이 놓인 지도 자리 (128m의 배수). 고을 하나를 가운데에 두고 쓰면
   * 마을 셈이 지역 지도와 같은 좌표로 돌아간다. 0이면 지도 좌표 그대로.
   */
  constructor(readonly korea: KoreaTerrain, seed: number, readonly ox = 0, readonly oz = 0) {
    // 한 변: 한반도를 감싸는 정사각형, 조각과 지형 타일이 맞물리게 128m의 짝수 배
    super({ seed, size: Math.ceil(Math.max(korea.halfX + Math.abs(ox), korea.halfZ + Math.abs(oz)) / 128) * 256, cell: WORLD.cell, paged: true });
    if (ox % 128 || oz % 128) throw new Error('원점은 128m의 배수여야 한다');
    this.px = Math.ceil(this.res / PS);
  }

  private page(k: number): Float32Array {
    if (k === this.lastK) return this.last;
    let p = this.pages.get(k);
    if (p) { this.pages.delete(k); this.pages.set(k, p); }   // 최근에 쓴 것을 뒤로
    else {
      p = new Float32Array(PS * PS);
      const pi = k % this.px, pj = (k - pi) / this.px, x0 = pi * PS * this.cell - this.half, z0 = pj * PS * this.cell - this.half;
      for (let j = 0; j < PS; j++) for (let i = 0; i < PS; i++) p[(j << PB) | i] = this.korea.heightAt(this.ox + x0 + i * this.cell, this.oz + z0 + j * this.cell);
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
  /** (고을 좌표) 작업자가 만든 가장 고운 지형 타일(128m, 65×65 정점)의 처음 높이를 받아 다시 셈하지 않는다 */
  adopt(x0: number, z0: number, pos: Float32Array) {
    const i = (x0 + this.half) / this.cell, j = (z0 + this.half) / this.cell;
    if (i & PM || j & PM || i < 0 || j < 0 || i >= this.res || j >= this.res) return;
    const k = (j >> PB) * this.px + (i >> PB);
    if (this.pages.has(k)) return;
    const p = new Float32Array(PS * PS);
    for (let b = 0; b < PS; b++) for (let a = 0; a < PS; a++) p[(b << PB) | a] = pos[(b * (PS + 1) + a) * 3 + 1];
    this.keep(k, p);
  }

  /** 그 자리의 높이 조각 (고을 좌표 → 조각 번호, 지도 밖이면 -1) */
  pageKey(x: number, z: number): number {
    const i = Math.floor((x + this.half) / this.cell) >> PB, j = Math.floor((z + this.half) / this.cell) >> PB;
    return i < 0 || j < 0 || i >= this.px || j >= this.px ? -1 : j * this.px + i;
  }
  /** 조각의 왼쪽 위 (고을 좌표) */
  pageAt(k: number): [number, number] { const i = k % this.px, j = (k - i) / this.px; return [i * PS * this.cell - this.half, j * PS * this.cell - this.half]; }
  hasPage(k: number) { return this.pages.has(k); }
  /** 작업자가 만든 처음 높이 조각을 받는다 (page가 셈하는 값과 같다) */
  adoptPage(k: number, h: Float32Array) { if (!this.pages.has(k) && h.length === PS * PS) this.keep(k, h); }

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

  /** 작은 강을 여울에서만 건너는 판인가 (새 게임은 참 — 예전 저장은 legacyW까지 어디서나) */
  fordsOnly = true;
  /** 물: 바다, 그리고 바다보다 높은 곳을 흐르는 강 (강바닥보다 높여 메운 땅은 물이 아니다) */
  override isWater(x: number, z: number, under = false): boolean {
    if (!under && this.deckAt(x, z)) return false;
    const y = under ? this.groundAt(x, z) : this.heightAt(x, z);
    if (y < WATER_LEVEL + 0.3) return true;
    const r = this.korea.river(x + this.ox, z + this.oz);
    return r.edge < 0.3 && y < r.y + 0.1;
  }
  override wadeKind(x: number, z: number): 0 | 1 | 2 {
    const r = this.korea.river(x + this.ox, z + this.oz), W = WATERWAYS;
    // 어귀 가까운 낮은 물가는 뭍 끝 1m 남짓도 물로 친다
    if (r.edge >= 1.5 || r.y <= WATER_LEVEL || this.seaDepth(x, z) >= 0) return 0;
    if (r.w <= (this.fordsOnly ? waterClass(0).maxW : W.legacyW)) return 1;
    return this.korea.fordAt(x + this.ox, z + this.oz) ? 2 : 0;
  }
  override inBounds(x: number, z: number, margin = 0): boolean { return Math.abs(x + this.ox) < this.korea.halfX - margin && Math.abs(z + this.oz) < this.korea.halfZ - margin; }
  override seaDepth(x: number, z: number): number { return -this.korea.coast(x + this.ox, z + this.oz); }
  override waterY(x: number, z: number): number { const r = this.korea.river(x + this.ox, z + this.oz); return r.edge < 12 ? Math.max(WATER_LEVEL, r.y) : WATER_LEVEL; }
  override waterRise(x: number, z: number): number {
    if (!this.swell) return 0;
    const r = this.korea.river(x + this.ox, z + this.oz);
    return r.edge < 12 ? this.swell * WATERWAYS.swell.up[waterClass(r.w).id] : 0;
  }
  /** 물이 흘러 내려가는 쪽 (길이 1). 물줄기가 없으면 null */
  flowDir(x: number, z: number): [number, number] | null { const r = this.korea.river(x + this.ox, z + this.oz); return r.edge < 12 ? [r.dx, r.dz] : null; }
  override get homeHalf(): number { return WORLD.home / 2; }
  override get darkRock(): boolean { return this.korea.regionAt(this.ox, this.oz) === 9; }
  override get coastal(): boolean {
    const H = this.homeHalf;
    for (let z = -H; z <= H; z += 64) for (let x = -H; x <= H; x += 64) if (this.seaDepth(x, z) > 8) return true;
    return false;
  }
  override channels() {
    const H = this.homeHalf + 60, out: { name: string; stream: boolean; pts: [number, number, number][] }[] = [];
    for (const r of this.korea.p.rivers) {
      let run: [number, number, number][] = [];
      const end = () => { if (run.length > 2) out.push({ name: r.name, stream: !r.main, pts: run }); run = []; };
      for (let k = 0; k + 7 < r.pts.length; k += 4) {
        const ax = r.pts[k] - this.ox, az = r.pts[k + 1] - this.oz, bx = r.pts[k + 4] - this.ox, bz = r.pts[k + 5] - this.oz, n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 10));
        for (let i = 0; i < n; i++) {
          const f = i / n, x = ax + (bx - ax) * f, z = az + (bz - az) * f;
          if (Math.abs(x) < H && Math.abs(z) < H) run.push([x, z, r.pts[k + 2] + (r.pts[k + 6] - r.pts[k + 2]) * f]); else end();
        }
      }
      end();
    }
    return out;
  }
  override raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number) {
    // 먼 곳은 셈으로 어림하고 (조각을 만들지 않게), 닿는 자리 가까이만 고친 땅까지 본다
    const far = this.korea.raycast(ox + this.ox, oy, oz + this.oz, dx, dy, dz);
    if (!far) return null;
    far.x -= this.ox; far.z -= this.oz;
    const t = Math.max(0, Math.hypot(far.x - ox, far.y - oy, far.z - oz) - 30);
    return super.raycast(ox + dx * t, oy + dy * t, oz + dz * t, dx, dy, dz, 90) ?? far;
  }

  /** 들고 있는 조각 수 · 고친 조각 수 · 메모리 (바이트) */
  get memory() { return { pages: this.pages.size, edits: this.edits.size, bytes: (this.pages.size + this.edits.size * 3) * PS * PS * 4 }; }
}
