import { Color } from 'three';
import { Noise2D, clamp, mulberry32, smoothstep } from '../core/rng';
import { KOREA } from '../data/koreaWorld';
import { PALETTE } from '../render/palette';
import { KoreaTerrain, type KoreaPrep, type Pad } from './KoreaTerrain';

/** 작업자: 지형 타일 높이·색, 나무·바위 자리, 숲 덩어리 자리를 만든다 (화면이 멈추지 않게) */
export type Job =
  | { k: 'init'; prep: KoreaPrep }
  | { k: 'pads'; pads: Pad[] }
  | { k: 'tile'; id: number; x: number; z: number; size: number }
  | { k: 'nature'; id: number; x: number; z: number; size: number }
  | { k: 'clump'; id: number; x: number; z: number; size: number };
export interface TileOut { k: 'tile'; id: number; pos: Float32Array; col: Uint8Array; lo: number; hi: number }
/** 나무·바위: [x, y, z, 크기, 돌림, 밝기] × n */
export interface NatureOut { k: 'nature' | 'clump'; id: number; kinds: Float32Array[]; lo: number; hi: number }

const post = (m: unknown, t: Transferable[]) => (self as unknown as Worker).postMessage(m, t);
let T: KoreaTerrain;
let top = 100;
const tint = new Noise2D(KOREA.seed + 7), pick = new Noise2D(KOREA.seed + 70);
const c = new Color(), tmp = new Color(), basalt = new Color(0x55524d), canopy = PALETTE.pine.clone().lerp(PALETTE.leaf, 0.35).multiplyScalar(0.82);

function shade(x: number, z: number, h: number, slope: number, forest: number, jeju: boolean, far: number): Color {
  const n = tint.fbm(x * 0.03, z * 0.03, 2);
  if (h < 0.2) c.copy(PALETTE.riverBed).lerp(PALETTE.sand, smoothstep(-1.5, 0.2, h));
  else if (h < 1.3) c.copy(PALETTE.sand).lerp(PALETTE.grassLow, smoothstep(0.35, 1.2, h));
  else {
    c.copy(PALETTE.grassLow).lerp(PALETTE.grassHigh, clamp(smoothstep(3, 22, h) * 0.8 + n * 0.3, 0, 1));
    tmp.copy(jeju ? basalt : PALETTE.rock).lerp(PALETTE.rockDark, clamp(n + 0.5, 0, 1));
    c.lerp(tmp, smoothstep(0.75, 1.35, slope + n * 0.2));
    // 먼 타일은 나무를 따로 세우지 않으므로 땅에 우듬지 색을 칠한다 (산이 짙고 들이 밝게)
    c.lerp(tmp.copy(PALETTE.forestFloor).lerp(canopy, far), forest * 0.85);
    c.lerp(PALETTE.peak, smoothstep(top * 0.8, top * 1.0, h + n * 8) * 0.9);
  }
  const j = 1 + n * 0.06;
  c.r *= j; c.g *= j; c.b *= j;
  return c;
}

function tile(id: number, x0: number, z0: number, size: number) {
  const q = KOREA.tile.quads, n = q + 1, s = size / q;
  // 둘레 한 줄 더 재서 기울기를 구한다
  const H = new Float32Array((n + 2) * (n + 2));
  for (let j = 0; j < n + 2; j++) for (let i = 0; i < n + 2; i++) H[j * (n + 2) + i] = T.heightAt(x0 + (i - 1) * s, z0 + (j - 1) * s);
  const total = n * n + 4 * n, pos = new Float32Array(total * 3), col = new Uint8Array(total * 3);
  const far = smoothstep(4, 12, s);
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, a = (j + 1) * (n + 2) + i + 1, h = H[a];
    const slope = Math.hypot(H[a + 1] - H[a - 1], H[a + n + 2] - H[a - n - 2]) / (2 * s);
    const x = x0 + i * s, z = z0 + j * s;
    pos[k * 3] = i * s; pos[k * 3 + 1] = h; pos[k * 3 + 2] = j * s;
    lo = Math.min(lo, h); hi = Math.max(hi, h);
    const cc = shade(x, z, h, slope, h > 1.3 ? T.forest(x, z, h, slope) : 0, T.regionAt(x, z) === 9, far);
    if (h > 0.2 && T.islet(x, z)) cc.lerp(PALETTE.rock, 0.8);
    // sRGB로 담는다 (8비트로 어두운 색이 계단지지 않게) — 셰이더가 되돌린다
    cc.convertLinearToSRGB();
    col[k * 3] = clamp(cc.r, 0, 1) * 255; col[k * 3 + 1] = clamp(cc.g, 0, 1) * 255; col[k * 3 + 2] = clamp(cc.b, 0, 1) * 255;
  }
  // 치마: 가장자리에서 아래로 (단계가 다른 이웃과의 틈 가리기)
  const drop = Math.max(2, s * 1.6);
  let k = n * n;
  const edge = (src: number) => { for (let d = 0; d < 3; d++) { pos[k * 3 + d] = pos[src * 3 + d]; col[k * 3 + d] = col[src * 3 + d]; } pos[k * 3 + 1] -= drop; k++; };
  for (let i = 0; i < n; i++) edge(i);
  for (let i = 0; i < n; i++) edge((n - 1) * n + i);
  for (let j = 0; j < n; j++) edge(j * n);
  for (let j = 0; j < n; j++) edge(j * n + n - 1);
  post({ k: 'tile', id, pos, col, lo: lo - drop, hi } satisfies TileOut, [pos.buffer, col.buffer]);
}

const slopeAt = (x: number, z: number, h: number) => Math.hypot(T.heightAt(x + 2, z) - h, T.heightAt(x, z + 2) - h) / 2;
const seedOf = (x: number, z: number) => (Math.imul(Math.round(x) + 1e6, 73856093) ^ Math.imul(Math.round(z) + 1e6, 19349663) ^ KOREA.seed) >>> 0;

function nature(k: 'nature' | 'clump', id: number, x0: number, z0: number, size: number) {
  const F = KOREA.forest, rand = mulberry32(seedOf(x0, z0) ^ (k === 'clump' ? 77 : 0));
  const out: number[][] = [[], [], []];
  let lo = Infinity, hi = -Infinity;
  const put = (kind: number, x: number, y: number, z: number, sc: number) => { out[kind].push(x - x0, y, z - z0, sc, rand() * 6.283, 0.88 + rand() * 0.24); lo = Math.min(lo, y); hi = Math.max(hi, y); };
  if (k === 'clump') {
    const g = KOREA.nature.clumpGap, m = Math.round(size / g);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const x = x0 + (i + rand()) * g, z = z0 + (j + rand()) * g;
      const h = T.heightAt(x, z); if (h < 1.4) continue;
      const f = T.forest(x, z, h, slopeAt(x, z, h));
      if (rand() < f * 1.4 - 0.38) put(pineLand(x, z, h) ? 0 : 1, x, h, z, 0.45 + f * 0.95 + rand() * 0.25);
    }
  } else {
    const area = (size * size) / 1e4;
    for (let t = Math.round(area * F.treesPer10k); t > 0; t--) {
      const x = x0 + rand() * size, z = z0 + rand() * size, r = rand();
      const h = T.heightAt(x, z); if (h < 1.4) continue;
      if (r < T.forest(x, z, h, slopeAt(x, z, h)) + 0.02 && !inPad(x, z)) put(rand() < (pineLand(x, z, h) ? 0.85 : 0.35) ? 0 : 1, x, h, z, 0.75 + rand() * 0.7);
    }
    for (let t = Math.round(area * F.rocksPer10k); t > 0; t--) {
      const x = x0 + rand() * size, z = z0 + rand() * size, r = rand();
      const h = T.heightAt(x, z); if (h < 0.6 || T.river(x, z).edge < 0.5 || inPad(x, z)) continue;
      if (r < 0.12 + T.roughAt(x, z)) put(2, x, h, z, 0.5 + rand() * 1.3);
    }
  }
  const kinds = out.map((a) => new Float32Array(a));
  post({ k, id, kinds, lo, hi } satisfies NatureOut, kinds.map((a) => a.buffer));
}
/** 솔밭인가: 북쪽·높은 곳일수록 */
function pineLand(x: number, z: number, h: number) { return pick.fbm(x / 160, z / 160, 2) * 0.5 + h / top + (0.2 - z / T.halfZ) * 0.35 > 0.28; }
const inPad = (x: number, z: number) => T.islet(x, z) || T.p.clear.some((q) => Math.hypot(x - q.x, z - q.z) < q.r) || T.p.pads.some((q) => Math.hypot(x - q.x, z - q.z) < q.r);

self.onmessage = (e: MessageEvent<Job>) => {
  const m = e.data;
  if (m.k === 'init') { T = new KoreaTerrain(m.prep); top = m.prep.top; } else if (m.k === 'pads') T.p.pads = m.pads;
  else if (m.k === 'tile') tile(m.id, m.x, m.z, m.size);
  else nature(m.k, m.id, m.x, m.z, m.size);
};
