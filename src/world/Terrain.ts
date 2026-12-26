import { Noise2D, clamp, lerp, mulberry32, smoothstep } from '../core/rng';
import type { LandParams, Side } from '../data/land';

export interface TerrainOptions {
  seed: number;
  /** 한 변 길이(m). 맵은 (-size/2 .. size/2) */
  size: number;
  /** 높이맵 격자 간격(m) */
  cell: number;
  /** 지역 지형 성격 (없으면 예전 지형 — 예전 세이브·로비) */
  land?: LandParams;
  /** 큰 세상 (world/WorldTerrain): 높이를 한꺼번에 만들지 않는다 */
  paged?: boolean;
}

/**
 * 물줄기: 축(ns = 남북으로 흘러 x가 z의 함수 / ew = 동서로 흘러 z가 x의 함수)을 따라 굽이친다.
 * t0~t1 = 축 위 범위 (개울은 맵 안에서 끝난다 — 끝으로 갈수록 가늘어짐).
 */
export interface Waterway {
  axis: 'ns' | 'ew';
  off: number;
  amp: number;
  phase: number;
  /** 폭 배율 (강 1 ≈ 7~13m) */
  w: number;
  t0: number;
  t1: number;
  stream: boolean;
  /** 노이즈 자리 (물줄기마다 다른 굽이) */
  k: number;
}

export const WATER_LEVEL = 0;

interface Patch { poly: [number, number][]; y: number; ramp: boolean; y0: (x: number, z: number) => number }

/**
 * 절차적 지형 (순수 데이터, Three.js 비의존).
 * - 가장자리로 갈수록 산이 둘러싸고 (배산임수), 가운데는 완만한 평지
 * - 남북으로 굽이치는 강 하나가 평지를 가로지른다
 */
export class Terrain {
  readonly size: number;
  readonly cell: number;
  readonly res: number; // 한 변 정점 수
  private readonly heights: Float32Array;
  /** 흙채취로 파낸 깊이 (정점마다, m) — heights에 이미 반영됨. 되돌릴 때 쓴다 */
  private readonly dug: Float32Array;
  /** 드러난 흙 (정점마다 0~1) — 지형 색이 풀빛에서 흙빛으로 */
  private readonly soil: Float32Array;
  readonly seed: number;
  private noise: Noise2D;
  private riverPhase: number;
  readonly land?: LandParams;
  /** 강·개울 (첫째가 큰 강 — riverX) */
  readonly ways: Waterway[] = [];
  /** 바다에 뜬 작은 섬 [x, z, 반지름] */
  private islets: [number, number, number][] = [];
  constructor(opts: TerrainOptions) {
    this.size = opts.size;
    this.cell = opts.cell;
    this.seed = opts.seed;
    this.res = Math.round(opts.size / opts.cell) + 1;
    this.noise = new Noise2D(opts.seed);
    this.riverPhase = (opts.seed % 1000) / 1000 * Math.PI * 2;
    const N = opts.paged ? 0 : this.res * this.res;
    this.heights = new Float32Array(N);
    this.dug = new Float32Array(N);
    this.soil = new Float32Array(N);
    this.land = opts.land;
    if (opts.paged) return;
    this.planWater();
    this.generate();
  }

  get half() { return this.size / 2; }

  /** 물줄기 자리 정하기 (예전 지형 = 남북 큰 강 하나, x = 맵의 16%) */
  private planWater() {
    const s = this.size, h = this.half;
    const L = this.land;
    const full = (axis: 'ns' | 'ew', off: number, w: number, k: number, phase: number): Waterway => ({ axis, off, amp: 1, phase, w, t0: -h - 60, t1: h + 60, stream: false, k });
    if (!L) { this.ways.push(full('ns', s * 0.16, 1, 0, this.riverPhase)); return; }
    const rand = mulberry32(this.seed ^ 0x51ab);
    // 큰 강: 첫째는 남북 (바다가 동·서면 바다 반대쪽으로 비킨다), 둘째부터는 엇갈린 축·자리
    const seaX = L.sea?.side === 'e' ? -1 : L.sea?.side === 'w' ? 1 : 0;
    const offs = [0.16, -0.22, 0.3, -0.05];
    for (let i = 0; i < L.rivers; i++) {
      const axis: 'ns' | 'ew' = i === 0 ? 'ns' : rand() < 0.5 ? 'ew' : 'ns';
      let o = offs[i % offs.length] + (rand() - 0.5) * 0.06;
      if (i === 0 && seaX) o = Math.abs(o) * seaX * 0.6;
      const r = full(axis, o * s, L.riverWidth * (i === 0 ? 1 : 0.8), i, rand() * Math.PI * 2);
      r.amp = 0.7 + rand() * 0.5;
      this.ways.push(r);
    }
    // 개울: 맵 가장자리(산)에서 내려와 안쪽에서 끝난다
    for (let i = 0; i < L.streams; i++) {
      const axis: 'ns' | 'ew' = rand() < 0.5 ? 'ns' : 'ew';
      const from = rand() < 0.5 ? -1 : 1;
      const end = from * (0.05 - rand() * 0.25) * s;
      const w: Waterway = { axis, off: (rand() * 0.7 - 0.35) * s, amp: 0.35 + rand() * 0.3, phase: rand() * Math.PI * 2, w: 0.55, t0: 0, t1: 0, stream: true, k: 10 + i };
      if (from < 0) { w.t0 = -h - 60; w.t1 = end; } else { w.t0 = end; w.t1 = h + 60; }
      this.ways.push(w);
    }
    // 작은 섬: 바다 쪽에 흩어 놓는다 (만든 뒤 땅이면 자연스레 언덕)
    for (let i = 0, tries = 0; i < L.islets && tries < 200; tries++) {
      const x = (rand() * 2 - 1) * (h - 30), z = (rand() * 2 - 1) * (h - 30);
      const c = this.seaDepth(x, z);
      if (c < 35 || c > 170) continue;
      this.islets.push([x, z, 10 + rand() * 18]);
      i++;
    }
  }

  // ── 마을이 쓰는 둘레 (지역 지도는 맵 전체, 한반도 한 장은 고을 둘레 — world/WorldTerrain) ──
  /** 마을 둘레 반폭·한 변 (m): 자연물·광맥·서식 구역·도적·관문이 놓이는 범위 */
  get homeHalf(): number { return this.half; }
  get homeSize(): number { return this.homeHalf * 2; }
  /** 이 자리 수면 높이 (한반도 한 장의 강은 바다보다 높다) */
  waterY(_x: number, _z: number): number { return WATER_LEVEL; }
  /** 검은 돌(현무암) 고장인가 */
  get darkRock(): boolean { return !!this.land?.darkRock; }
  /** 바다가 닿는 고장인가 (왜구) */
  get coastal(): boolean { return !!(this.land?.sea || this.land?.island); }
  /** 꺾은선으로 흐르는 강 (한반도 한 장): 줄기마다 [x, z, 폭] — 없으면 ways를 쓴다 */
  channels(): { name: string; stream: boolean; pts: [number, number, number][] }[] | null { return null; }

  /** 물줄기 중심 (축 위 t에서) — [가로 좌표] */
  private wayCenter(w: Waterway, t: number): number {
    const s = this.size;
    return w.off
      + Math.sin(t / s * Math.PI * 2.2 + w.phase) * s * 0.07 * w.amp
      + this.noise.fbm(t * 0.004, 37.1 + w.k * 13.7, 3) * s * 0.06 * w.amp;
  }
  private wayWidth(w: Waterway, t: number): number {
    let wd = 7 + (this.noise.fbm(t * 0.01, 91.7 + w.k * 7.3, 2) + 1) * 3;
    wd *= w.w;
    // 개울 끝: 가늘어지다 사라진다
    if (w.stream) wd *= smoothstep(w.t0, w.t0 + 50, t) * smoothstep(w.t1, w.t1 - 50, t) * 0.7;
    return wd;
  }
  /** 물줄기까지 거리와 그 자리 폭 */
  private wayDist(w: Waterway, x: number, z: number): [number, number] {
    const t = w.axis === 'ns' ? z : x, q = w.axis === 'ns' ? x : z;
    if (t < w.t0 || t > w.t1) return [Infinity, 0];
    return [Math.abs(q - this.wayCenter(w, t)), this.wayWidth(w, t)];
  }
  /** 물줄기 위 한 점 [x, z, 폭] (서식 구역·물결) */
  wayPoint(w: Waterway, t: number): [number, number, number] {
    const c = this.wayCenter(w, t);
    return w.axis === 'ns' ? [c, t, this.wayWidth(w, t)] : [t, c, this.wayWidth(w, t)];
  }

  /** 바다 안쪽으로 들어간 거리 (m, 양수 = 바다, 음수 = 뭍). 바다가 없으면 -Infinity */
  seaDepth(x: number, z: number): number {
    const L = this.land;
    if (!L || (!L.sea && !L.island)) return -Infinity;
    const s = this.size, h = this.half;
    const wob = this.noise.fbm(x * 0.004 + 5.1, z * 0.004 + 9.3, 3) * s * 0.055;
    if (L.island) return Math.hypot(x, z) - L.island * s + wob;
    const { side, width } = L.sea!;
    const along = side === 'e' ? x : side === 'w' ? -x : side === 's' ? z : -z;
    return along - (h - width * s) + wob;
  }
  /** 해변 세기 0~1 (물가 띠, 모래·자갈) */
  beachAt(x: number, z: number): number {
    const c = this.seaDepth(x, z);
    return c === -Infinity ? 0 : smoothstep(-30, -6, c) * smoothstep(30, 8, c);
  }

  /** 큰 강 중심선의 x 좌표 (z에 대한 함수). 남북 큰 강이 없으면 맵 밖 */
  riverX(z: number): number {
    const w = this.ways[0];
    if (!w || w.axis !== 'ns') return this.size * 10;
    return this.wayCenter(w, z);
  }

  riverWidth(z: number): number {
    const w = this.ways[0];
    return w ? this.wayWidth(w, z) : 0;
  }

  private rawHeight(x: number, z: number): number {
    if (this.land) return this.landHeight(x, z, this.land);
    const n = this.noise;
    const s = this.size;
    const nx = x / s, nz = z / s;

    // 가운데 평지: 완만한 구릉
    const hills = n.fbm(x * 0.012, z * 0.012, 4) * 2.6 + n.fbm(x * 0.05, z * 0.05, 2) * 0.35;
    let h = 2.2 + hills;

    // 가장자리 산맥 (북쪽이 더 높은 배산 구조)
    const r = Math.sqrt(nx * nx + nz * nz) * 2;
    const warp = n.fbm(x * 0.006 + 13, z * 0.006 - 7, 3) * 0.3;
    const northBias = smoothstep(0.1, -0.5, nz) * 0.25;
    let mask = smoothstep(0.42, 0.95, r + warp + northBias);

    // 강 주변은 산을 깎아 골짜기를 만든다
    const dRiver = Math.abs(x - this.riverX(z));
    mask *= smoothstep(10, 55, dRiver);

    const peaks = n.ridge(x * 0.0065 + 3.3, z * 0.0065 - 1.1, 5);
    h += mask * (peaks * 78 + n.fbm(x * 0.02, z * 0.02, 3) * 8);

    // 강바닥
    const w = this.riverWidth(z);
    const bank = smoothstep(w * 0.55, w + 14, dRiver);
    h = lerp(-2.2, h, bank);
    // 강가 범람원: 살짝 낮고 평평하게
    const flood = smoothstep(w + 40, w + 8, dRiver);
    h = lerp(h, Math.min(h, 1.4 + hills * 0.3), flood * bank);

    return h;
  }

  /** 지역 지형: 예전 지형과 같은 뼈대에 산 비율·높이·안쪽 산줄기·강 여러 개·개울·바다·섬을 더한다 */
  private landHeight(x: number, z: number, L: LandParams): number {
    const n = this.noise;
    const s = this.size;
    const nx = x / s, nz = z / s;
    const hills = (n.fbm(x * 0.012, z * 0.012, 4) * 2.6 + n.fbm(x * 0.05, z * 0.05, 2) * 0.35) * L.hills;
    let h = 2.2 + hills;

    // 가장자리 산맥: 산 비율이 클수록 안쪽까지 (bias 쪽이 더 높게)
    const r = Math.sqrt(nx * nx + nz * nz) * 2;
    const warp = n.fbm(x * 0.006 + 13, z * 0.006 - 7, 3) * 0.3;
    const sideV = (side: Side) => (side === 'n' ? -nz : side === 's' ? nz : side === 'e' ? nx : -nx);
    const bias = smoothstep(-0.1, 0.5, sideV(L.bias)) * 0.25;
    const r0 = lerp(0.62, 0.12, L.mountain);
    let mask = smoothstep(r0, r0 + 0.53, r + warp + bias);
    // 안쪽 산줄기
    if (L.highland > 0) {
      const ridge = n.fbm(x * 0.0042 + 71, z * 0.0042 - 23, 3) * 0.5 + 0.5;
      mask = Math.max(mask, smoothstep(0.62 - L.highland * 0.3, 0.78 - L.highland * 0.25, ridge) * L.highland);
    }
    // 물줄기 둘레는 골짜기 (큰 강은 넓게, 개울은 좁게)
    const near: { d: number; w: number; stream: boolean }[] = [];
    for (const w of this.ways) {
      const [d, wd] = this.wayDist(w, x, z);
      if (d === Infinity) continue;
      if (w.stream) mask *= smoothstep(3, 34, d - wd);
      else mask *= smoothstep(10 * Math.max(0.7, w.w), 55 * Math.max(0.7, w.w), d);
      near.push({ d, w: wd, stream: w.stream });
    }
    // 바다 쪽은 산을 걷어 낮은 해안으로
    const sea = this.seaDepth(x, z);
    if (sea > -Infinity) mask *= smoothstep(-10, -130, sea);

    const peaks = n.ridge(x * 0.0065 + 3.3, z * 0.0065 - 1.1, 5);
    h += mask * (peaks * 78 * L.peak + n.fbm(x * 0.02, z * 0.02, 3) * 8);
    // 섬: 가운데가 높은 화산
    if (L.island) {
      const R = L.island * s * 0.85, d = Math.hypot(x, z);
      if (d < R) h += Math.pow(1 - d / R, 1.7) * 95 * L.peak * (1 + n.fbm(x * 0.01, z * 0.01, 2) * 0.25);
    }

    // 강·개울 바닥
    for (const q of near) {
      if (q.w <= 0.05) continue;
      if (q.stream) {
        const bank = smoothstep(q.w * 0.6, q.w + 6, q.d);
        h = lerp(-1.1, h, bank);
      } else {
        const bank = smoothstep(q.w * 0.55, q.w + 14, q.d);
        h = lerp(-2.2, h, bank);
        const flood = smoothstep(q.w + 40, q.w + 8, q.d);
        h = lerp(h, Math.min(h, 1.4 + hills * 0.3), flood * bank);
      }
    }
    // 바다: 해변(낮고 평평) → 물속
    if (sea > -Infinity) {
      h = lerp(h, Math.min(h, 0.9 + hills * 0.15), smoothstep(-34, -6, sea));
      h = lerp(h, -4.5, smoothstep(2, 40, sea));
      for (const [ix, iz, ir] of this.islets) {
        const d = Math.hypot(x - ix, z - iz);
        if (d < ir * 1.6) h = Math.max(h, lerp(-4.5, 4 + ir * 0.25, smoothstep(ir * 1.6, ir * 0.3, d)));
      }
    }
    return h;
  }

  private generate() {
    const { res, cell, half } = this;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        this.heights[j * res + i] = this.rawHeight(i * cell - half, j * cell - half);
      }
    }
  }

  /** 정점 번호 ↔ 좌표 */
  vertexOf(x: number, z: number): number {
    const i = clamp(Math.round((x + this.half) / this.cell), 0, this.res - 1);
    const j = clamp(Math.round((z + this.half) / this.cell), 0, this.res - 1);
    return j * this.res + i;
  }
  vertexPos(k: number): [number, number] {
    return [(k % this.res) * this.cell - this.half, Math.floor(k / this.res) * this.cell - this.half];
  }

  // 정점 값은 모두 아래 함수로 읽고 쓴다 (큰 세상은 WorldTerrain이 조각으로 바꿔 답한다)
  /** 정점 높이 (판 깊이가 반영된 값) */
  vertexY(k: number): number { return this.heights[k]; }
  setVertexY(k: number, y: number) { this.heights[k] = y; }
  dugAt(k: number): number { return this.dug[k]; }
  soilAt(k: number): number { return this.soil[k]; }
  setSoil(k: number, v: number) { this.soil[k] = v; }
  /** 파낸 깊이를 정한다 (이전 깊이와의 차이만큼 높이를 옮긴다) */
  setDug(k: number, depth: number) {
    this.heights[k] += this.dug[k] - depth;
    this.dug[k] = depth;
  }

  /** 판 자리를 모두 메운다 (새 장면·불러오기 전) — 바뀐 범위 [x0, z0, x1, z1] 또는 null */
  clearDug(): [number, number, number, number] | null {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < this.dug.length; k++) {
      if (!this.dug[k] && !this.soil[k]) continue;
      this.setDug(k, 0);
      this.soil[k] = 0;
      const [x, z] = this.vertexPos(k);
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    return x0 <= x1 ? [x0, z0, x1, z1] : null;
  }

  /** 격자 정점 높이 */
  vertexHeight(i: number, j: number): number {
    i = clamp(i, 0, this.res - 1);
    j = clamp(j, 0, this.res - 1);
    return this.heights[j * this.res + i];
  }

  /** 임의 좌표의 높이 (삼각형 보간 — 렌더 메시와 정확히 일치) */
  heightAt(x: number, z: number): number {
    if (this.patchN) { const p = this.patchAt(x, z); if (p) return p.ramp ? p.y0(x, z) : p.y; }
    return this.groundAt(x, z);
  }

  // ── 흙판 (축대·계단식 논밭 — systems/EarthworkSystem) ─────────────
  private patches: Patch[] = [];
  private patchN = 0;
  /** 칸마다 걸친 흙판 번호 (흙판이 있는 칸만) */
  private patchCells = new Map<number, number[]>();
  setPatches(list: { poly: [number, number][]; y: number; ramp?: { o: [number, number]; n: [number, number]; run: number; y0: number } }[]) {
    this.patchCells.clear();
    this.patches = list.map((p) => ({ poly: p.poly, y: p.y, ramp: !!p.ramp, y0: (x, z) => { const r = p.ramp!; const k = clamp(((x - r.o[0]) * r.n[0] + (z - r.o[1]) * r.n[1]) / r.run, 0, 1); return p.y + (r.y0 - p.y) * k; } }));
    this.patchN = list.length;
    this.patches.forEach((p, n) => {
      const xs = p.poly.map((q) => q[0]), zs = p.poly.map((q) => q[1]), c = (v: number) => clamp(Math.floor((v + this.half) / this.cell), 0, this.res - 2);
      for (let j = c(Math.min(...zs)); j <= c(Math.max(...zs)); j++) for (let i = c(Math.min(...xs)); i <= c(Math.max(...xs)); i++) {
        const k = j * this.res + i, l = this.patchCells.get(k);
        if (l) l.push(n); else this.patchCells.set(k, [n]);
      }
    });
  }
  private patchAt(x: number, z: number): Patch | null {
    const l = this.patchCells.get(Math.floor((z + this.half) / this.cell) * this.res + Math.floor((x + this.half) / this.cell));
    if (!l) return null;
    for (const n of l) {
      const p = this.patches[n].poly;
      let inside = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
      if (inside) return this.patches[n];
    }
    return null;
  }

  /** 흙판을 뺀 맨땅 높이 */
  groundAt(x: number, z: number): number {
    const fx = (x + this.half) / this.cell;
    const fz = (z + this.half) / this.cell;
    const i = clamp(Math.floor(fx), 0, this.res - 2);
    const j = clamp(Math.floor(fz), 0, this.res - 2);
    const u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1);
    const h00 = this.vertexHeight(i, j), h10 = this.vertexHeight(i + 1, j);
    const h01 = this.vertexHeight(i, j + 1), h11 = this.vertexHeight(i + 1, j + 1);
    // 메시 분할 방향: (i,j)-(i+1,j+1) 대각선
    if (u > v) return h00 + (h10 - h00) * u + (h11 - h10) * v;
    return h00 + (h11 - h01) * u + (h01 - h00) * v;
  }

  /** 경사 (높이 변화량 / 거리). 0 = 평지, 1 = 45도 */
  slopeAt(x: number, z: number): number {
    // 흙판 위는 평평하다 (돌계단은 오를 수 있는 비탈). 벽은 점유가 막는다
    if (this.patchN) { const p = this.patchAt(x, z); if (p) return p.ramp ? 0.4 : 0; }
    const e = this.cell;
    const dx = this.groundAt(x + e, z) - this.groundAt(x - e, z);
    const dz = this.groundAt(x, z + e) - this.groundAt(x, z - e);
    return Math.sqrt(dx * dx + dz * dz) / (2 * e);
  }

  isWater(x: number, z: number): boolean {
    return this.heightAt(x, z) < WATER_LEVEL + 0.3;
  }

  inBounds(x: number, z: number, margin = 0): boolean {
    const h = this.half - margin;
    return x > -h && x < h && z > -h && z < h;
  }

  /**
   * 광선과 지형의 교차점 (높이 샘플링으로 행진 후 이분 탐색).
   * Three.js 메시 레이캐스트보다 훨씬 싸다.
   */
  raycast(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    maxDist = 3000,
  ): { x: number; y: number; z: number } | null {
    const step = this.cell * 0.75;
    let prevT = 0;
    for (let t = 0; t < maxDist; t += step) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      const ground = Math.max(this.heightAt(x, z), WATER_LEVEL);
      if (y <= ground) {
        let a = prevT, b = t;
        for (let k = 0; k < 12; k++) {
          const m = (a + b) / 2;
          const mx = ox + dx * m, my = oy + dy * m, mz = oz + dz * m;
          if (my <= Math.max(this.heightAt(mx, mz), WATER_LEVEL)) b = m; else a = m;
        }
        const x2 = ox + dx * b, z2 = oz + dz * b;
        return { x: x2, y: oy + dy * b, z: z2 };
      }
      prevT = t;
    }
    return null;
  }
}
