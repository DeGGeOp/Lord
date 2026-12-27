import { Noise2D, clamp, lerp, smoothstep } from '../core/rng';
import { WATERWAYS } from '../data/waterways';
import { depthOf } from '../world/Waterways';
import { KOREA } from '../data/koreaWorld';
import { settleGrow } from '../data/worldSizes';
import { LAND_CURVE, LAND_RULES, SETTLE_ZONES } from '../data/settlements';

/** 변환 도구(tools/korea/build.py)가 낸 줄기 자료 */
export interface KoreaVectors {
  w: number; h: number; x0: number; z0: number;
  ids: string[];
  regions: Record<string, { km2: number; c: [number, number]; top: number }>;
  borders: { a: number; b: number; p: [number, number][] }[];
  rivers: { n: string; a: number; p: [number, number, number][] }[];
}
export interface KoreaRaw { v: KoreaVectors; height: Float32Array; sdf: Float32Array; reg: Uint8Array }

/** 강 한 줄기 (게임 m): 점마다 [x, z, 폭, 물 높이] — 하구에서 상류로 */
export interface RiverLine { name: string; main: boolean; pts: Float32Array }
export interface Pad { x: number; z: number; r: number; y: number }

/** 크기 하나로 준비한 자료 — 작업자에게 그대로 넘긴다 */
/** 줄이 강을 가로지르는 곳: 자리 · 폭 · 강 · 흐르는 쪽 · 줄 위의 자리(0~1) */
export interface RiverCross { x: number; z: number; w: number; ri: number; river: string; dx: number; dz: number; u: number }
/** 여울: 강을 가로질러 걸어서 건너는 얕은 자리. (dx, dz) = 강이 뻗은 방향, half = 강을 따라 얕은 길이의 절반 */
export interface Ford { x: number; z: number; dx: number; dz: number; w: number; y: number; half: number; river: string }

export interface KoreaPrep {
  scale: number;
  /** 실제 1km = 게임 m */
  km: number;
  w: number; h: number; x0: number; z0: number;
  macro: Float32Array; rough: Float32Array; sdf: Float32Array; reg: Uint8Array; beyond: Float32Array;
  /** 정착 지대 0~1 · 지대 번호+1 (0 = 없음) */
  settle: Float32Array; zone: Uint8Array;
  rivers: RiverLine[];
  pads: Pad[];
  /** v33까지의 저장: 고을 터 둘레가 강바닥까지 메운 예전 땅 그대로 */
  fill?: boolean;
  /** 여울 (korea/fords — 땅과 마을 자리가 정해진 뒤 고른다) */
  fords: Ford[];
  /** 가장 높은 땅 (뭉갠 높이, m) — 꼭대기 색·숲 한계선의 기준 */
  top: number;
  /** 나무를 비우는 자리 (장승·표지 둘레) */
  clear: { x: number; z: number; r: number }[];
}

export async function loadKorea(): Promise<KoreaRaw> {
  const [bin, v] = await Promise.all([
    fetch(new URL('./data/korea.bin', import.meta.url).href).then((r) => new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
    fetch(new URL('./data/korea.json', import.meta.url).href).then((r) => r.json() as Promise<KoreaVectors>),
  ]);
  const n = v.w * v.h, b = new Uint8Array(bin);
  const height = new Float32Array(n), sdf = new Float32Array(n), reg = b.slice(n * 3, n * 4);
  for (let j = 0; j < v.h; j++) {
    let a = 0;
    for (let i = 0; i < v.w; i++) {
      const k = j * v.w + i;
      a = ((a + (b[k] | (b[n + k] << 8))) << 16) >> 16;   // 2m 단위 차이값
      height[k] = a * 2;
      const s = ((b[n * 2 + k] << 24) >> 24) / 127;
      sdf[k] = Math.sign(s) * s * s * 30;
    }
  }
  return { v, height, sdf, reg };
}

/** 상자 흐림 세 번 ≈ 가우스 (sigma 칸). weight가 있으면 그 칸만 섞는다 */
function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round(sigma));
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < h; j++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[j * w + clamp(i, 0, w - 1)];
      for (let i = 0; i < w; i++) { b[j * w + i] = s / (2 * r + 1); s += a[j * w + Math.min(w - 1, i + r + 1)] - a[j * w + Math.max(0, i - r)]; }
    }
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += b[clamp(j, 0, h - 1) * w + i];
      for (let j = 0; j < h; j++) { a[j * w + i] = s / (2 * r + 1); s += b[Math.min(h - 1, j + r + 1) * w + i] - b[Math.max(0, j - r) * w + i]; }
    }
  }
  return a;
}

/** 부드러운 격자 읽기 (이차 B-스플라인 — 칸 경계에서 꺾이지 않는다). u, v = 칸 좌표 */
function sample(a: Float32Array, w: number, h: number, u: number, v: number): number {
  u = clamp(u, 1, w - 2.001); v = clamp(v, 1, h - 2.001);
  const i = Math.round(u), j = Math.round(v), fx = u - i, fz = v - j;
  const x0 = 0.5 * (0.5 - fx) ** 2, x2 = 0.5 * (0.5 + fx) ** 2, x1 = 1 - x0 - x2;
  const z0 = 0.5 * (0.5 - fz) ** 2, z2 = 0.5 * (0.5 + fz) ** 2, z1 = 1 - z0 - z2;
  const k = j * w + i;
  return z0 * (x0 * a[k - w - 1] + x1 * a[k - w] + x2 * a[k - w + 1]) + z1 * (x0 * a[k - 1] + x1 * a[k] + x2 * a[k + 1]) + z2 * (x0 * a[k + w - 1] + x1 * a[k + w] + x2 * a[k + w + 1]);
}

/** 둘레 r칸에서 가장 낮은 값 */
function minFilter(src: Float32Array, w: number, h: number, r: number, ok: (k: number) => boolean): Float32Array {
  const a = new Float32Array(src.length), b = new Float32Array(src.length);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let m = Infinity; for (let q = Math.max(0, i - r); q <= Math.min(w - 1, i + r); q++) { const k = j * w + q; if (ok(k) && src[k] < m) m = src[k]; } a[j * w + i] = m; }
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { let m = Infinity; for (let q = Math.max(0, j - r); q <= Math.min(h - 1, j + r); q++) m = Math.min(m, a[q * w + i]); b[j * w + i] = m === Infinity ? 0 : m; }
  return b;
}
/** 줄기까지 거리(km)를 둘레 칸에 돌린다 */
function nearLine(raw: KoreaRaw, p: number[][], reach: number, put: (k: number, d: number) => void) {
  const { w, h, x0, z0 } = raw.v;
  let ax = Infinity, bx = -Infinity, az = Infinity, bz = -Infinity;
  for (const q of p) { ax = Math.min(ax, q[0]); bx = Math.max(bx, q[0]); az = Math.min(az, q[1]); bz = Math.max(bz, q[1]); }
  for (let j = Math.max(0, Math.floor(az - reach - z0)); j <= Math.min(h - 1, Math.ceil(bz + reach - z0)); j++) for (let i = Math.max(0, Math.floor(ax - reach - x0)); i <= Math.min(w - 1, Math.ceil(bx + reach - x0)); i++) {
    const x = i + x0, z = j + z0; let d = Infinity;
    for (let n = 0; n < Math.max(1, p.length - 1); n++) {
      const a = p[n], b = p[n + 1] ?? a, dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L, 0, 1) : 0;
      d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
    }
    if (d < reach) put(j * w + i, d);
  }
}
/** 정착 지대 칸마다 짙기(0~1)와 번호 */
function settleMask(raw: KoreaRaw, grow: (region: number) => number) {
  const settle = new Float32Array(raw.reg.length), zone = new Uint8Array(raw.reg.length);
  SETTLE_ZONES.forEach((q, i) => {
    const p = q.p.map(([a, b]) => lonLat(a, b)), home = zoneRegion(raw, i), r = q.r * grow(home);
    nearLine(raw, p, r * LAND_CURVE.edge, (k, d) => {
      if (raw.reg[k] === 0 || raw.reg[k] === 10) return;
      const v = 1 - smoothstep(r * 0.75, r * LAND_CURVE.edge, d);
      if (v > settle[k]) { settle[k] = v; zone[k] = i + 1; }
    });
  });
  return { settle, zone };
}
/** 지대가 속한 지역 번호 (한가운데 칸, 바다면 둘레에서) */
export function zoneRegion(raw: KoreaRaw, i: number): number {
  const p = SETTLE_ZONES[i].p, [x, z] = lonLat(p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length);
  const n = new Map<number, number>();
  nearLine(raw, [[x, z]], 5, (k) => { const r = raw.reg[k]; if (r > 0 && r < 10) n.set(r, (n.get(r) ?? 0) + 1); });
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/**
 * 지형 보정: 실제 높이를 골 바닥에서 잰 높이로 나누어, 낮은 땅은 펴고 산은 그대로 세우고 그 사이는 산자락으로 잇는다.
 * 정착 지대와 강 골짜기에서는 더 넓고 더 평평하게. macro(실제 m)를 게임 m로 바꿔 놓고 rough(잔 능선)를 줄인다.
 */
function shapeLand(raw: KoreaRaw, macro: Float32Array, rough: Float32Array, scale: number) {
  const { w, h, ids } = raw.v, n = w * h, C = LAND_CURVE, reg = raw.reg;
  const home = (k: number) => reg[k] > 0 && reg[k] < 10;
  const rule = (r: number) => LAND_RULES[ids[r - 1]];
  const more = settleGrow(scale);   // 작은 지도: 지대와 골짜기 바닥을 더 넓게
  const { settle, zone } = settleMask(raw, (r) => (rule(r)?.grow ?? 1) * more);
  // 지역 값은 국경에서 턱이 지지 않게 섞는다
  const soft = (f: (r: number) => number, other: number) => {
    const a = new Float32Array(n), m = new Float32Array(n);
    for (let k = 0; k < n; k++) if (reg[k]) { m[k] = 1; a[k] = home(k) ? f(reg[k]) : other; }
    const x = blur(a, w, h, 7), y = blur(m, w, h, 7);
    for (let k = 0; k < n; k++) x[k] = y[k] > 0.001 ? x[k] / y[k] : other;
    return x;
  };
  const hk = soft((r) => rule(r).heightK, KOREA.heightK), ridge = soft((r) => rule(r).ridge, 1), vk = soft((r) => rule(r).valley * more, 0);
  // 강 골짜기: 물이 많이 모일수록 넓은 바닥
  const valley = new Float32Array(n);
  for (const r of raw.v.rivers) for (let q = 0; q + 1 < r.p.length; q++) {
    const a = r.p[q], b = r.p[q + 1], big = clamp(Math.sqrt(a[2] / 2500), 0.5, 1.8);
    nearLine(raw, [a, b], 11, (k, d) => { const s = vk[k] * big; if (s > 0) valley[k] = Math.max(valley[k], 1 - smoothstep(s, s * 2.4 + 0.5, d)); });
  }
  const base = blur(minFilter(macro, w, h, C.baseKm, (k) => reg[k] > 0), w, h, C.baseKm * 0.6);
  const F = C.foot, foots = SETTLE_ZONES.map((q) => (q.kind === 'valley' ? F.valleyZone : F[q.kind]));
  for (let k = 0; k < n; k++) {
    const s = settle[k], v = valley[k], in01 = Math.max(s, v);
    const foot = Math.max(lerp(F.open, F.valley, v), zone[k] ? lerp(F.open, foots[zone[k] - 1], s) : 0);
    const keep = lerp(C.keep.open, C.keep.zone, in01), b = Math.min(base[k], macro[k]), rel = macro[k] - b;
    const over = Math.max(0, rel - foot), hill = (over * over) / (over + foot);
    // 산은 편 만큼 다시 높인다 (멀리서 본 줄기의 높이가 줄지 않게)
    const y = b + keep * rel + (1 - keep) * hill * (1 + foot / (foot + rel));
    const flat = (1 - smoothstep(foot * 0.8, foot * 2.4, rel)) * lerp(0.35, 1, in01);
    macro[k] = y * scale * hk[k];
    rough[k] *= ridge[k] * (1 - flat * 0.98);
  }
  const U = C.talus, cell = 1000 * scale;
  for (let q = 0; q < U.passes; q++) {
    const soft1 = blur(macro, w, h, 1), src = Float32Array.from(macro);
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const k = j * w + i; if (!home(k)) continue;
      const g = Math.hypot(src[k + 1] - src[k - 1], src[k + w] - src[k - w]) / (2 * cell);
      if (g > U.from) macro[k] = lerp(src[k], soft1[k], smoothstep(U.from, U.to, g) * U.mix);
    }
  }
  return { settle, zone };
}

/** 축소 비율로 큰 모양 준비 (높이 뭉개기·험한 정도·국경 너머 거리·강 높이) */
export function prepare(raw: KoreaRaw, scale: number, reshape = true): KoreaPrep {
  const { w, h, x0, z0 } = raw.v, n = w * h, km = 1000 * scale;
  const land = new Float32Array(n), hl = new Float32Array(n);
  for (let k = 0; k < n; k++) { land[k] = raw.sdf[k] > 0 ? 1 : 0; hl[k] = land[k] ? raw.height[k] : 0; }
  const sig = KOREA.smoothM / km;
  const bh = blur(hl, w, h, sig), bl = blur(land, w, h, sig);
  const macro = new Float32Array(n);
  for (let k = 0; k < n; k++) macro[k] = bl[k] > 0.02 ? bh[k] / bl[k] : 0;
  // 험한 정도: 뭉갠 높이와 실제 높이의 차이가 큰 곳
  const dev = new Float32Array(n);
  for (let k = 0; k < n; k++) dev[k] = land[k] ? Math.abs(raw.height[k] - macro[k]) * 1.6 + macro[k] * 0.22 : 0;
  const rough = blur(dev, w, h, Math.max(1, sig * 1.2));
  const R = KOREA.rough;
  for (let k = 0; k < n; k++) { rough[k] = smoothstep(R.lo, R.hi, rough[k] / Math.max(0.2, bl[k])); if (!reshape) macro[k] *= scale * KOREA.heightK; }
  const land2 = reshape ? shapeLand(raw, macro, rough, scale) : settleMask(raw, () => 1);
  // 국경 너머 거리 (km): 우리 땅·바다 = 0
  const beyond = new Float32Array(n);
  for (let k = 0; k < n; k++) beyond[k] = raw.reg[k] === 10 ? 999 : 0;
  const relax = (k: number, o: number, d: number) => { const t = beyond[o] + d; if (t < beyond[k]) beyond[k] = t; };
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; if (beyond[k]) { relax(k, k - 1, 1); relax(k, k - w, 1); relax(k, k - w - 1, 1.414); relax(k, k - w + 1, 1.414); } }
  for (let j = h - 2; j > 0; j--) for (let i = w - 2; i > 0; i--) { const k = j * w + i; if (beyond[k]) { relax(k, k + 1, 1); relax(k, k + w, 1); relax(k, k + w + 1, 1.414); relax(k, k + w - 1, 1.414); } }

  const { settle, zone } = land2;
  const at = (x: number, z: number) => sample(macro, w, h, x / km - x0, z / km - z0);
  const RV = KOREA.river, rivers: RiverLine[] = [];
  const levels: { x: number; z: number; y: number }[] = [];
  const ordered = raw.v.rivers;   // 본류가 지류보다 먼저 나온다
  for (const r of ordered) {
    // 모서리 깎기 (게임 m)
    let p = r.p.map(([x, z, a]) => [x * km, z * km, a]);
    for (let c = 0; c < 2; c++) {
      const q = [p[0]];
      for (let k = 0; k < p.length - 1; k++) for (const t of [0.25, 0.75]) q.push([0, 1, 2].map((d) => lerp(p[k][d], p[k + 1][d], t)));
      q.push(p[p.length - 1]); p = q;
    }
    const pts = new Float32Array(p.length * 4);
    let base = 0, bd = 40 * 40;   // 합쳐지는 자리의 본류 물 높이
    for (const l of levels) { const d = (l.x - p[0][0]) ** 2 + (l.z - p[0][1]) ** 2; if (d < bd) { bd = d; base = l.y; } }
    let low = Infinity;
    for (let k = p.length - 1; k >= 0; k--) {
      low = Math.min(low, at(p[k][0], p[k][1]) * 0.92 - 0.6);
      const taper = 0.12 + 0.88 * Math.min(1, (p.length - 1 - k) / 10);
      pts.set([p[k][0], p[k][1], Math.max(RV.minW * taper, RV.widthA * Math.sqrt(p[k][2]) * km * RV.widthK * taper), Math.max(base, low, 0)], k * 4);
    }
    if (bd < 1600) { pts[0] = p[0][0]; pts[3] = base; }
    for (let k = 0; k < p.length; k++) levels.push({ x: pts[k * 4], z: pts[k * 4 + 1], y: pts[k * 4 + 3] });
    rivers.push({ name: r.n, main: r.a >= RV.mainKm2, pts });
  }
  return { scale, km, w, h, x0, z0, macro, rough, sdf: raw.sdf, reg: raw.reg, beyond, settle, zone, rivers, pads: [], fords: [], top: macro.reduce((m, y, k) => (raw.reg[k] > 0 && raw.reg[k] < 10 && y > m ? y : m), 1), clear: [] };
}

const LON0 = 127.5, LAT0 = 38.05, KM = 111.195;   // tools/korea/build.py 와 같은 투영
/** 동경·북위 → 실제 km 자리 (동쪽 +x, 남쪽 +z) */
export const lonLat = (lon: number, lat: number): [number, number] => [(lon - LON0) * Math.cos((lat * Math.PI) / 180) * KM, (LAT0 - lat) * KM];

const CELL = 64;


/**
 * 한반도 지형 함수 (순수 계산 — 화면·작업자 양쪽에서 쓴다).
 * 큰 모양은 실제 자료, 작은 능선·골·언덕은 시드 노이즈. 강 줄기를 따라 땅을 깎는다.
 */
export class KoreaTerrain {
  readonly km: number;
  readonly halfX: number;
  readonly halfZ: number;
  private n1 = new Noise2D(KOREA.seed);
  private n2 = new Noise2D(KOREA.seed + 11);
  private n3 = new Noise2D(KOREA.seed + 29);
  /** 강 토막 격자 (칸 → [x1,z1,w1,y1,x2,z2,w2,y2] 자리) */
  private hash = new Map<number, number[]>();
  private segs: number[] = [];
  /** 토막마다 강 번호 · 물 기울기 */
  private segRiver: number[] = [];
  private segGrad: number[] = [];
  private fordHash = new Map<number, Ford[]>();
  readonly islets: { x: number; z: number; r: number; h: number }[];
  constructor(readonly p: KoreaPrep) {
    this.km = p.km;
    // 둘 사이가 붙지 않게 서쪽 섬을 기준으로 조금 벌린다
    this.islets = KOREA.islets.map(([, lon, lat, r, h], i) => { const [x, z] = lonLat(lon, lat); return { x: x * p.km + (i % 2 ? 30 : 0), z: z * p.km, r, h }; });
    this.halfX = (p.w * p.km) / 2;
    this.halfZ = (p.h * p.km) / 2;
    const R = KOREA.river;
    this.useFords(p.fords);
    p.rivers.forEach((r, ri) => { for (let k = 0; k + 7 < r.pts.length; k += 4) {
      const id = this.segs.length, s = r.pts.subarray(k, k + 8);
      this.segs.push(...s);
      this.segRiver.push(ri); this.segGrad.push(Math.abs(s[7] - s[3]) / Math.max(1, Math.hypot(s[4] - s[0], s[5] - s[1])));
      const reach = Math.max(s[2], s[6]) * (0.5 + R.bankK) + R.bank;
      const x0 = Math.floor((Math.min(s[0], s[4]) - reach) / CELL), x1 = Math.floor((Math.max(s[0], s[4]) + reach) / CELL);
      const z0 = Math.floor((Math.min(s[1], s[5]) - reach) / CELL), z1 = Math.floor((Math.max(s[1], s[5]) + reach) / CELL);
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
        const key = (j + 2048) * 4096 + i + 2048;
        const l = this.hash.get(key); if (l) l.push(id); else this.hash.set(key, [id]);
      }
    } });
  }

  /** 여울 자리를 넣는다: 그 자리 강바닥이 얕아진다 */
  useFords(fords: Ford[]) {
    this.p.fords = fords; this.fordHash.clear();
    for (const f of fords) {
      const R = f.w / 2 + f.half + WATERWAYS.ford.blend + 4;
      for (let j = Math.floor((f.z - R) / CELL); j <= Math.floor((f.z + R) / CELL); j++) for (let i = Math.floor((f.x - R) / CELL); i <= Math.floor((f.x + R) / CELL); i++) {
        const key = (j + 2048) * 4096 + i + 2048, l = this.fordHash.get(key);
        if (l) l.push(f); else this.fordHash.set(key, [f]);
      }
    }
  }
  /** 여울 얕기 0~1 (1 = 걸어서 건너는 자리). 물 안에서만 뜻이 있다 */
  private shoal(f: Ford, x: number, z: number): number {
    const a = x - f.x, b = z - f.z;
    if (Math.abs(a * f.dz - b * f.dx) > f.w / 2 + 6) return 0;
    return 1 - smoothstep(f.half, f.half + WATERWAYS.ford.blend, Math.abs(a * f.dx + b * f.dz));
  }
  private shoalAt(x: number, z: number): number {
    const l = this.fordHash.get((Math.floor(z / CELL) + 2048) * 4096 + Math.floor(x / CELL) + 2048);
    let m = 0; if (l) for (const f of l) m = Math.max(m, this.shoal(f, x, z));
    return m;
  }
  /** 이 자리의 여울 (걸어서 건너는 폭 안) */
  fordAt(x: number, z: number): Ford | null {
    const l = this.fordHash.get((Math.floor(z / CELL) + 2048) * 4096 + Math.floor(x / CELL) + 2048);
    return l?.find((f) => this.shoal(f, x, z) >= 1) ?? null;
  }

  private grid(a: Float32Array, x: number, z: number) { return sample(a, this.p.w, this.p.h, x / this.km - this.p.x0, z / this.km - this.p.z0); }
  /** 지역 번호 (0 바다, 1~9, 10 국경 너머) */
  regionAt(x: number, z: number): number {
    const i = Math.round(x / this.km - this.p.x0), j = Math.round(z / this.km - this.p.z0);
    return i < 0 || j < 0 || i >= this.p.w || j >= this.p.h ? 0 : this.p.reg[j * this.p.w + i];
  }
  /** 해안까지 (m, + 뭍) */
  coast(x: number, z: number): number {
    let d = this.grid(this.p.sdf, x, z) * this.km;
    for (const i of this.islets) if (Math.abs(x - i.x) < 80) d = Math.max(d, i.r - Math.hypot(x - i.x, z - i.z));
    return d;
  }
  islet(x: number, z: number): boolean { return this.islets.some((i) => Math.hypot(x - i.x, z - i.z) < i.r + 6); }
  settleAt(x: number, z: number): number { return this.grid(this.p.settle, x, z); }
  zoneAt(x: number, z: number): number { const i = Math.round(x / this.km - this.p.x0), j = Math.round(z / this.km - this.p.z0); return i < 0 || j < 0 || i >= this.p.w || j >= this.p.h ? 0 : this.p.zone[j * this.p.w + i]; }
  roughAt(x: number, z: number): number { return this.grid(this.p.rough, x, z); }
  beyondAt(x: number, z: number): number { return this.grid(this.p.beyond, x, z) * this.km; }

  /** 두 점을 이은 줄이 강 가운데를 가로지르는 곳들 (강 번호 · 그곳의 폭 · 흐르는 쪽) */
  crossings(ax: number, az: number, bx: number, bz: number): RiverCross[] {
    const out: RiverCross[] = [], s = this.segs, X = bx - ax, Z = bz - az, seen = new Set<number>();
    for (let j = Math.floor(Math.min(az, bz) / CELL); j <= Math.floor(Math.max(az, bz) / CELL); j++) for (let i = Math.floor(Math.min(ax, bx) / CELL); i <= Math.floor(Math.max(ax, bx) / CELL); i++) for (const k of this.hash.get((j + 2048) * 4096 + i + 2048) ?? []) {
      if (seen.has(k)) continue; seen.add(k);
      const ex = s[k + 4] - s[k], ez = s[k + 5] - s[k + 1], D = X * ez - Z * ex; if (!D) continue;
      const u = ((s[k] - ax) * ez - (s[k + 1] - az) * ex) / D, v = ((s[k] - ax) * Z - (s[k + 1] - az) * X) / D; if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const L = Math.hypot(ex, ez), ri = this.segRiver[k / 8];
      out.push({ x: ax + X * u, z: az + Z * u, w: lerp(s[k + 2], s[k + 6], v), ri, river: this.p.rivers[ri].name, dx: -ex / L, dz: -ez / L, u });
    }
    return out.sort((a, b) => a.u - b.u);
  }

  /** 가장 가까운 물줄기: [물가까지 거리(음수 = 물 안), 폭, 물 높이] */
  readonly rv = { edge: Infinity, w: 0, y: 0, t: 1, grad: 0, name: '', /** 강 번호 */ ri: -1, /** 흘러 내려가는 쪽 */ dx: 0, dz: 0 };
  river(x: number, z: number) {
    const o = this.rv; o.edge = Infinity; o.t = 1; o.ri = -1;
    const l = this.hash.get((Math.floor(z / CELL) + 2048) * 4096 + Math.floor(x / CELL) + 2048);
    if (!l) return o;
    let id = -1;
    const s = this.segs, R = KOREA.river;
    for (const k of l) {
      const dx = s[k + 4] - s[k], dz = s[k + 5] - s[k + 1], L = dx * dx + dz * dz;
      const t = L ? clamp(((x - s[k]) * dx + (z - s[k + 1]) * dz) / L, 0, 1) : 0;
      const w = lerp(s[k + 2], s[k + 6], t);
      const e = Math.hypot(x - s[k] - dx * t, z - s[k + 1] - dz * t) - w / 2;
      // 물 안이면 더 깊은 쪽, 밖이면 물가 폭에 견준 가까움으로 고른다
      if (e < o.edge) { id = k; o.edge = e; o.w = w; o.y = lerp(s[k + 3], s[k + 7], t); o.t = clamp(e / (R.bank + w * R.bankK), 0, 1); }
    }
    // 강 점은 어귀에서 위로 세므로 흐르는 쪽은 거꾸로다
    if (id >= 0) { o.grad = this.segGrad[id / 8]; o.ri = this.segRiver[id / 8]; o.name = this.p.rivers[o.ri].name; const dx = s[id] - s[id + 4], dz = s[id + 1] - s[id + 5], l = Math.sqrt(dx * dx + dz * dz) || 1; o.dx = dx / l; o.dz = dz / l; }
    return o;
  }

  heightAt(x: number, z: number): number { return this.height(x, z, true); }
  height(x: number, z: number, pads: boolean): number {
    const D = KOREA.detail, C = KOREA.coast;
    const d = this.coast(x, z) + this.n3.fbm(x / 38, z / 38, 3) * C.wobble;
    if (d < -60) return -Math.min(C.maxDepth, 0.4 - d * C.depthK);
    const rough = this.roughAt(x, z);
    let y = this.grid(this.p.macro, x, z);
    const b = this.beyondAt(x, z), B = KOREA.beyond;
    let amp = rough;
    if (b > 0) { const t = smoothstep(B.rise[0], B.rise[1], b); y = lerp(y, Math.max(y * 0.7, 0) + B.height, t); amp = lerp(amp, 1.5, t); }
    y += (this.n1.ridge(x / D.ridgeLen, z / D.ridgeLen, 4) - 0.6) * D.ridgeAmp * 2 * amp
      + this.n2.fbm(x / D.hillLen, z / D.hillLen, 3) * D.hillAmp * (amp * 0.9 + 0.1)
      + this.n2.fbm(x / D.plainLen + 9, z / D.plainLen, 2) * D.plainAmp;
    // 바닷가: 물가에서 0, 안으로 갈수록 제 높이
    const s = smoothstep(0, C.ramp * (0.35 + rough * 0.65), d);
    y = d > 0 ? 0.35 + Math.min(1.6, d * 0.09) + Math.max(-0.3, y) * s : -Math.min(C.maxDepth, 0.4 - d * C.depthK);
    for (const i of this.islets) if (d > 0 && Math.abs(x - i.x) < 80) { const e = 1 - Math.hypot(x - i.x, z - i.z) / i.r; if (e > 0) y += i.h * Math.sqrt(e) * (0.7 + 0.5 * this.n2.ridge(x / 9, z / 9, 2)); }
    if (d > 0 && y < 0.5) y = Math.min(0.5, 0.35 + d * 0.05);
    const r = this.river(x, z);
    if (r.t < 1) {
      if (r.edge < 0) {
        const W = WATERWAYS, mid = lerp(depthOf(r.w), Math.min(W.ford.depth, depthOf(r.w)), this.shoalAt(x, z));
        y = Math.min(y, r.y - W.edgeDepth - (mid - W.edgeDepth) * (1 - (1 + (2 * r.edge) / r.w) ** 2));
      }
      else { const t = smoothstep(0, 1, r.t), bank = lerp(r.y + 0.15 + Math.min(0.9, r.edge * 0.14), y, t); y = d > 0 ? bank : Math.min(y, bank); }
    }
    if (pads) for (const q of this.p.pads) {
      const e = Math.hypot(x - q.x, z - q.z);
      // 강과 물가는 터에 메워지지 않는다
      if (e < q.r * 2) y = lerp(q.y, y, Math.max(smoothstep(q.r, q.r * 2, e), this.p.fill ? 0 : 1 - smoothstep(0, KOREA.padBank, r.edge)));
    }
    return y;
  }
  /** 물이면 물 높이 (바다 0, 강 y), 뭍이면 -Infinity */
  waterAt(x: number, z: number): number {
    const r = this.river(x, z);
    if (r.edge < 0) return r.y;
    return this.height(x, z, true) < 0 ? 0 : -Infinity;
  }

  /** 숲 짙기 0~1: 산에 짙고 들·물가·높은 꼭대기에 옅다 */
  forest(x: number, z: number, y: number, slope: number): number {
    if (y < 1.4) return 0;
    const r = this.river(x, z);
    if (r.t < 0.35) return 0;
    let near = 1;
    for (const q of this.p.pads) { const e = Math.hypot(x - q.x, z - q.z); if (e < q.r * 1.8) near = smoothstep(q.r * 0.95, q.r * 1.8, e); }
    if (!near) return 0;
    const b = this.beyondAt(x, z), M = KOREA.beyond.mist;
    if (b > 0) near *= 1 - smoothstep(M[0], M[0] + (M[1] - M[0]) * 0.4, b);
    for (const q of this.p.clear) if (Math.hypot(x - q.x, z - q.z) < q.r) return 0;
    if (this.islet(x, z)) return 0;
    const top = this.p.top * KOREA.forest.treeLine;
    const patch = this.n3.fbm(x / 120 + 50, z / 120, 3);
    const rough = this.roughAt(x, z);
    return clamp((smoothstep(0.02, 0.5, rough) * 1.05 + 0.1 + patch * 0.85) * smoothstep(1.5, 0.9, slope) * smoothstep(top, top * 0.8, y), 0, 1) * near;
  }
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number) {
    let t = 0;
    for (let i = 0; i < 600; i++) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      const h = Math.max(0, this.heightAt(x, z)), gap = y - h;
      if (gap < 0.05 + t * 0.0004) return { x, y: h, z };
      if (t > 60000) break;
      t += Math.max(0.3, gap * 0.45 / Math.max(0.2, -dy + 0.4));
    }
    return null;
  }
}
