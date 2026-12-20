import { Noise2D, clamp, lerp, smoothstep } from '../core/rng';

export interface TerrainOptions {
  seed: number;
  /** 한 변 길이(m). 맵은 (-size/2 .. size/2) */
  size: number;
  /** 높이맵 격자 간격(m) */
  cell: number;
}

export const WATER_LEVEL = 0;

/**
 * 절차적 지형 (순수 데이터, Three.js 비의존).
 * - 가장자리로 갈수록 산이 둘러싸고 (배산임수), 가운데는 완만한 평지
 * - 남북으로 굽이치는 강 하나가 평지를 가로지른다
 */
export class Terrain {
  readonly size: number;
  readonly cell: number;
  readonly res: number; // 한 변 정점 수
  readonly heights: Float32Array;
  /** 흙채취로 파낸 깊이 (정점마다, m) — heights에 이미 반영됨. 되돌릴 때 쓴다 */
  readonly dug: Float32Array;
  /** 드러난 흙 (정점마다 0~1) — 지형 색이 풀빛에서 흙빛으로 */
  readonly soil: Float32Array;
  readonly seed: number;
  private noise: Noise2D;
  private riverPhase: number;

  constructor(opts: TerrainOptions) {
    this.size = opts.size;
    this.cell = opts.cell;
    this.seed = opts.seed;
    this.res = Math.round(opts.size / opts.cell) + 1;
    this.noise = new Noise2D(opts.seed);
    this.riverPhase = (opts.seed % 1000) / 1000 * Math.PI * 2;
    this.heights = new Float32Array(this.res * this.res);
    this.dug = new Float32Array(this.res * this.res);
    this.soil = new Float32Array(this.res * this.res);
    this.generate();
  }

  get half() { return this.size / 2; }

  /** 강 중심선의 x 좌표 (z에 대한 함수) */
  riverX(z: number): number {
    const s = this.size;
    return s * 0.16
      + Math.sin(z / s * Math.PI * 2.2 + this.riverPhase) * s * 0.07
      + this.noise.fbm(z * 0.004, 37.1, 3) * s * 0.06;
  }

  riverWidth(z: number): number {
    return 7 + (this.noise.fbm(z * 0.01, 91.7, 2) + 1) * 3;
  }

  private rawHeight(x: number, z: number): number {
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
    const e = this.cell;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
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
