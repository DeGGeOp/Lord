import { BRIDGE_LOOK as L, BRIDGE_RULES as R, bridgeDef, isBridgeId, type BridgeId } from '../data/bridges';
import { clamp, mulberry32 } from '../core/rng';
import type { Deck, Terrain } from '../world/Terrain';

export type P2 = [number, number];
export type P3 = [number, number, number];
/** 놓인 다리 (저장): 양쪽 다리머리 a, b를 잇는 곧은 줄. 모양은 여기서 다시 셈한다 */
export interface BridgeState { id: number; kind: BridgeId; a: P2; b: P2 }

/** 저장된 다리 → 지금 형식 (모르는 종류나 깨진 자리는 버린다) */
export function migrateBridges(raw: unknown): BridgeState[] {
  const at = (p: unknown): p is P2 => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  return (Array.isArray(raw) ? raw as BridgeState[] : []).filter((b) => b && Number.isInteger(b.id) && isBridgeId(b.kind) && at(b.a) && at(b.b)).map((b) => ({ ...b }));
}

/** 다리 하나의 모양 (땅과 물에서 셈한 값, 저장하지 않는다). s = a에서 잰 거리 */
export interface BridgeShape extends Deck {
  kind: BridgeId; len: number; dir: P2;
  /** 물이 든 구간 · 물낯 */
  s0: number; s1: number; water: number;
  /** 물속 기둥(디딤돌·배) 자리 · 홍예 칸 수 */
  piers: number[]; arches: number;
  /** 바닥 윗면 높이 */
  top(s: number): number;
  /** 다리 가운데 줄 밑의 땅 */
  bed(s: number): number;
}

const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const TAB = 0.5;

/** 물 폭 → 물속 기둥 자리 (첫 물가에서 잰 거리) */
export function pierSpots(kind: BridgeId, wet: number): number[] {
  const d = bridgeDef(kind);
  if (kind === 'jing') { const n = Math.max(1, Math.round(wet / d.span)); return Array.from({ length: n }, (_, k) => ((k + 0.5) * wet) / n); }
  if (kind === 'bae') { const n = Math.max(1, Math.round(wet / d.span)); return Array.from({ length: n }, (_, k) => ((k + 0.5) * wet) / n); }
  const n = Math.max(1, Math.ceil(wet / d.span));
  return Array.from({ length: n - 1 }, (_, k) => ((k + 1) * wet) / n);
}

export function shapeOf(t: Terrain, kind: BridgeId, a: P2, b: P2): BridgeShape {
  const d = bridgeDef(kind), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dir: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const at = (s: number): P2 => [a[0] + dir[0] * s, a[1] + dir[1] * s];
  const bed = (s: number) => t.groundAt(...at(s));
  let s0 = Infinity, s1 = -Infinity, water = -Infinity;
  for (let s = 0; s <= len; s += 0.25) { const [x, z] = at(s); if (t.isWater(x, z, true)) { s0 = Math.min(s0, s); s1 = s; water = Math.max(water, t.waterY(x, z)); } }
  if (s1 < s0) { s0 = len / 2; s1 = len / 2; water = Math.min(bed(0), bed(len)); }
  const wet = s1 - s0, yA = bed(0), yB = bed(len), arches = kind === 'hongye' ? Math.max(1, Math.ceil(wet / d.span)) : 0;
  const need = water + d.clear + (d.rise ? (wet / arches) * d.rise + 0.45 : 0);
  // 바닥 윗면을 0.5m마다 적어 둔다 (걷는 사람마다 묻는 값)
  const n = Math.max(2, Math.ceil(len / TAB)), tab = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const s = (len * i) / n, lin = yA + ((yB - yA) * s) / len, e = Math.min(s, len - s);
    if (kind === 'jing') { tab[i] = s < s0 - 0.2 || s > s1 + 0.2 ? Math.max(bed(s), Math.min(water + d.clear, lin)) : water + d.clear; continue; }
    if (kind === 'hongye') {
      // 무지개 등: 가운데가 높고 양 끝에서 길과 만난다
      const k = Math.max(0, Math.sin((Math.PI * s) / len));
      tab[i] = lin + Math.max(0, need - (yA + yB) / 2) * k;
    } else {
      const aim = d.low ? need : Math.max(need, lin), near = s < len / 2 ? yA : yB, r = clamp(Math.abs(aim - near) / R.ramp, 1, len * 0.42);
      tab[i] = lin + (aim - lin) * smooth(e / r);
    }
    // 물가 둔덕이 바닥 위로 솟지 않게
    if (s < s0 || s > s1) tab[i] = Math.max(tab[i], bed(s) + (e < 0.3 ? 0 : 0.03));
  }
  const top = (s: number) => { const f = clamp(s / len, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)); return tab[i] + (tab[i + 1] - tab[i]) * (f - i); };
  const hw = Math.max(d.width / 2, R.minHalf);
  return {
    kind, a, b, len, dir, s0, s1, water, arches, hw, top, bed,
    piers: kind === 'hongye' ? Array.from({ length: arches - 1 }, (_, k) => s0 + ((k + 1) * wet) / arches) : pierSpots(kind, wet).map((s) => s0 + s),
    on(x, z) { const u = x - a[0], v = z - a[1], s = u * dir[0] + v * dir[1]; return s >= 0 && s <= len && Math.abs(-u * dir[1] + v * dir[0]) <= hw; },
    yAt(x, z) { return top((x - a[0]) * dir[0] + (z - a[1]) * dir[1]); },
    cart: d.cart, floodShut: d.floodShut, speed: d.speed,
  };
}

/**
 * 부재 하나. 자리는 다리 좌표 [s, 높이, 옆으로 v].
 * log = p에서 q까지 통나무(반지름 r), beam = p에서 q까지 각재(옆 폭 w, 두께 h — 윗면이 p·q 높이), rock = p가 가운데인 막돌(크기 w·h·d)
 */
export type Part = { c: number; seed?: number } & (
  | { t: 'log'; p: P3; q: P3; r: number }
  | { t: 'beam'; p: P3; q: P3; w: number; h: number }
  | { t: 'rock'; p: P3; w: number; h: number; d: number });

/** 완성된 다리의 부재들 (4단계에서 공정 차례를 붙인다) */
export function bridgeParts(S: BridgeShape, id: number): Part[] {
  const d = bridgeDef(S.kind), out: Part[] = [], rnd = mulberry32(id * 7919 + 13), W = d.width, H = W / 2, y = S.top;
  const log = (p: P3, q: P3, r: number, c: number) => out.push({ t: 'log', p, q, r, c });
  const beam = (p: P3, q: P3, w: number, h: number, c: number) => out.push({ t: 'beam', p, q, w, h, c });
  const rock = (p: P3, w: number, h: number, dd: number, c: number) => out.push({ t: 'rock', p, w, h, d: dd, c, seed: Math.floor(rnd() * 1e6) });
  const j = (a: number) => (rnd() - 0.5) * 2 * a;
  /** 바닥을 따라 가로로 놓는 부재들 */
  const across = (step: number, fn: (s: number, s2: number, k: number) => void, from = 0, to = S.len) => { const n = Math.max(1, Math.round((to - from) / step)); for (let k = 0; k < n; k++) fn(from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n, k); };
  /** 다리머리: 물가 양 끝을 받치는 단 */
  const heads = (stone: boolean, thick: number) => {
    for (const [e, w, g] of [[0, S.s0, 1], [S.len, S.s1, -1]] as const) {
      const face = w - g * 0.1, base = Math.min(S.bed(w), S.water) - 0.5;
      if (stone) {
        // 켜켜이 쌓은 돌
        const top = Math.min(y(face), y(e)) - thick, n = Math.max(1, Math.ceil((top - base) / 0.38));
        for (let k = 0; k < n; k++) { const y1 = base + ((top - base) * (k + 1)) / n; beam([e, y1, 0], [face + g * 0.05 * (n - k), y1, 0], W + 0.3 + 0.1 * (n - k), (top - base) / n - 0.02, k % 2 ? L.stone : L.stoneDark); }
        across(0.6, (a, b) => beam([a, Math.min(y(a), y(b)) - thick + 0.02, 0], [b, Math.min(y(a), y(b)) - thick + 0.02, 0], W + 0.1, 0.5, L.stoneDark), Math.min(e, face), Math.max(e, face));
      } else {
        const top = Math.min(y(face), y(e)) - thick;
        for (const v of [-H * 0.8, 0, H * 0.8]) log([face, base, v], [face, top, v], 0.11, L.logDark);
        for (let k = 0; k < 3; k++) log([face - g * 0.14, base + 0.35 + k * 0.24, -H - 0.15], [face - g * 0.14, base + 0.35 + k * 0.24, H + 0.15], 0.11, L.log);
        across(0.6, (a, b) => beam([a, Math.min(y(a), y(b)) - thick, 0], [b, Math.min(y(a), y(b)) - thick, 0], W + 0.1, 0.45, L.earth), Math.min(e, face), Math.max(e, face));
      }
    }
  };
  const supports = [S.s0 - 0.1, ...S.piers, S.s1 + 0.1];
  const rails = (post: number, h: number, stone: boolean) => {
    for (const g of [-1, 1]) {
      const v = g * (H - 0.12);
      across(post, (a, b) => {
        if (stone) { beam([a - 0.09, y(a) + h, v], [a + 0.09, y(a) + h, v], 0.18, h, L.stone); beam([a + 0.09, y(a) + h - 0.1, v], [b - 0.09, y(b) + h - 0.1, v], 0.13, 0.14, L.stone); beam([a + 0.09, y(a) + h * 0.5, v], [b - 0.09, y(b) + h * 0.5, v], 0.1, h * 0.45, L.stoneDark); }
        else { log([a, y(a) - 0.2, v], [a, y(a) + h, v], 0.05, L.logDark); for (const k of [0.55, 0.95]) log([a, y(a) + h * k, v], [b, y(b) + h * k, v], 0.04, L.log); }
      }, 0.3, S.len - 0.3);
      if (!stone) log([S.len - 0.3, y(S.len - 0.3) - 0.2, v], [S.len - 0.3, y(S.len - 0.3) + h, v], 0.05, L.logDark);
      else beam([S.len - 0.39, y(S.len) + h, v], [S.len - 0.21, y(S.len) + h, v], 0.18, h, L.stone);
    }
  };

  if (S.kind === 'jing') {
    S.piers.forEach((s, k) => { const b = Math.min(S.bed(s), S.water) - 0.15, h = y(s) - b, v = (k % 2 ? 1 : -1) * 0.07 + j(0.04); rock([s, b + h / 2, v], 0.52 + j(0.05), h, 0.66 + j(0.09), L.rock); });
    for (const [s, g] of [[S.s0, -1], [S.s1, 1]] as const) for (const v of [-0.55, 0.5]) rock([s + g * 0.3, S.bed(s + g * 0.3) + 0.03, v + j(0.1)], 0.4, 0.3, 0.42, L.rock);
  } else if (S.kind === 'seop') {
    heads(false, 0.34);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.4, tp = y(s) - 0.34;
      // 와이 꼴 기둥 둘과 멍에
      for (const g of [-1, 1]) {
        const v = g * 0.62, fork = tp - 0.34;
        log([s + j(0.05), b, v * 1.35], [s, fork, v], 0.085, L.log);
        for (const q of [-1, 1]) log([s, fork, v], [s + q * 0.13, tp - 0.02, v + g * 0.05], 0.05, L.log);
      }
      log([s, tp - 0.08, -H - 0.12], [s, tp - 0.08, H + 0.12], 0.09, L.logDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (let i = 0; i < 6; i++) { const v = -H * 0.86 + (i * 1.72 * H) / 5; log([supports[k] - 0.25, y(supports[k]) - 0.27 + j(0.015), v], [supports[k + 1] + 0.25, y(supports[k + 1]) - 0.27 + j(0.015), v + j(0.04)], 0.062, i % 2 ? L.log : L.logDark); }
    across(0.5, (a, b) => {
      beam([a, y(a) - 0.1, 0], [b, y(b) - 0.1, 0], W + 0.14, 0.11, L.pine);
      beam([a, y(a), 0], [b, y(b), 0], W - 0.16 + j(0.08), 0.1, L.earth);
      for (const g of [-1, 1]) for (let q = 0; q < 2; q++) { const s = a + (b - a) * rnd(); log([s, y(s) - 0.12, g * (H - 0.05)], [s + j(0.12), y(s) - 0.2 - rnd() * 0.09, g * (H + 0.2 + rnd() * 0.12)], 0.035, L.pine); }
    });
  } else if (S.kind === 'namu') {
    heads(false, 0.3);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.5, tp = y(s) - 0.44;
      for (const v of [-1.15, 0, 1.15]) log([s, b, v * 1.1], [s, tp, v], 0.13, L.logDark);
      log([s, b + (tp - b) * 0.45, -1.2], [s, tp - 0.12, 1.2], 0.05, L.log);
      beam([s - 0.13, y(s) - 0.26, 0], [s + 0.13, y(s) - 0.26, 0], W + 0.3, 0.2, L.logDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (const v of [-1.2, 0, 1.2]) { const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const [p, q] of [[a, m], [m, b]]) beam([p, y(p) - 0.07, v], [q, y(q) - 0.07, v], 0.2, 0.2, L.log); }
    across(0.34, (a, b, k) => beam([a + 0.012, y(a), j(0.03)], [b - 0.012, y(b), j(0.03)], W + j(0.05), 0.075, k % 3 ? L.plank : L.plankDark));
    rails(1.6, 0.85, false);
  } else if (S.kind === 'dolssak') {
    heads(true, 0.24);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.25, tp = y(s) - 0.2, n = Math.max(2, Math.round((tp - b) / 0.3));
      // 물고기 비늘처럼 안으로 물려 쌓은 막돌
      for (let k = 0; k < n; k++) {
        const u = k / n, half = 1.55 - 0.3 * u, h = (tp - b) / n;
        for (let i = 0; i < 6; i++) { const v = -half + (i + 0.5) * ((half * 2) / 6), nose = Math.abs(i - 2.5) > 2 ? 0.55 : 0.95; rock([s + j(0.05), b + (k + 0.5) * h, v + (k % 2 ? 0.08 : -0.08)], nose, h * 1.25, (half * 2) / 6 * 1.2, i % 2 ? L.rock : L.stoneDark); }
      }
    }
    for (let k = 0; k + 1 < supports.length; k++) { const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const v of [-0.78, 0, 0.78]) for (const [p, q] of [[a, m], [m, b]]) beam([p + 0.015, y(p) + j(0.012), v], [q - 0.015, y(q) + j(0.012), v], 0.75, 0.22, Math.abs(v) > 0.1 ? L.stone : L.stoneDark); }
    across(1.1, (a, b) => beam([a, y(a) + 0.01, 0], [b, y(b) + 0.01, 0], W, 0.2, L.stone), 0, S.s0 - 0.1);
    across(1.1, (a, b) => beam([a, y(a) + 0.01, 0], [b, y(b) + 0.01, 0], W, 0.2, L.stone), S.s1 + 0.1, S.len);
  } else if (S.kind === 'dolneol') {
    heads(true, 0.26);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.4, tp = y(s) - 0.52;
      for (const v of [-1.75, -0.6, 0.6, 1.75]) {
        beam([s - 0.32, b + 0.3, v], [s + 0.32, b + 0.3, v], 0.7, 0.3, L.stoneDark);
        const n = Math.max(1, Math.round((tp - b - 0.3) / 0.5));
        for (let k = 0; k < n; k++) { const y1 = b + 0.3 + ((tp - b - 0.3) * (k + 1)) / n; beam([s - 0.21, y1, v], [s + 0.21, y1, v], 0.42, (tp - b - 0.3) / n - 0.015, L.stone); }
      }
      beam([s - 0.26, y(s) - 0.24, 0], [s + 0.26, y(s) - 0.24, 0], W + 0.1, 0.3, L.stoneDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (const v of [-2, -0.67, 0.67, 2]) { const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const [p, q] of [[a, m], [m, b]]) beam([p, y(p) - 0.03, v], [q, y(q) - 0.03, v], 0.36, 0.3, L.stoneDark); }
    across(0.85, (a, b, k) => { const cut = k % 2 ? 0.35 : -0.35; for (const [v0, v1] of [[-H, cut], [cut, H]]) beam([a + 0.012, y(a), (v0 + v1) / 2], [b - 0.012, y(b), (v0 + v1) / 2], v1 - v0 - 0.025, 0.16, (k + (v0 < -1 ? 0 : 1)) % 3 ? L.stone : L.stoneDark); });
    for (const g of [-1, 1]) across(1.7, (a, b) => beam([a + 0.02, y(a) + 0.14, g * (H - 0.13)], [b - 0.02, y(b) + 0.14, g * (H - 0.13)], 0.26, 0.2, L.stone));
  } else if (S.kind === 'hongye') {
    const n = S.arches, wet = S.s1 - S.s0, sp = wet / n, pw = n > 1 ? 0.55 : 0.05, spring = S.water + 0.05;
    const slab = 0.16;
    /** 홍예 안쪽 줄: 칸 i, 각도 0~1 → [s, 높이] (반지름 r + 바깥 두께) */
    const inner = (i: number) => { const c = S.s0 + sp * (i + 0.5), half = sp / 2 - pw / 2, crown = Math.min(half, y(c) - slab - 0.42 - spring); return { c, half, crown }; };
    for (let i = 0; i < n; i++) {
      const { c, half, crown } = inner(i), N = Math.max(9, Math.round((Math.PI * half) / 0.55) | 1), ring = 0.4;
      const P = (t: number, o: number): [number, number] => [c - Math.cos(Math.PI * t) * (half + o), spring + Math.sin(Math.PI * t) * (crown + o)];
      for (let k = 0; k < N; k++) {
        // 홍예석: 안줄과 바깥줄 가운데를 잇는 각재
        const [as, ay] = P((k + 0.02) / N, ring), [bs, by] = P((k + 0.98) / N, ring);
        beam([as, ay, 0], [bs, by, 0], W, ring, k === (N - 1) / 2 ? L.stoneDark : k % 2 ? L.stone : 0x98968c);
      }
      // 홍예와 바닥 사이를 채운 돌
      across(0.4, (a, b) => {
        const m = (a + b) / 2, u = clamp((m - c) / (half + ring), -1, 1), low = spring + Math.sqrt(Math.max(0, 1 - u * u)) * (crown + ring) - 0.12, hi = Math.min(y(a), y(b)) - slab;
        const rows = Math.max(1, Math.round((hi - low) / 0.4));
        if (hi > low + 0.02) for (let q = 0; q < rows; q++) { const y1 = low + ((hi - low) * (q + 1)) / rows; beam([a, y1, 0], [b, y1, 0], W - 0.08, (hi - low) / rows - 0.012, (q + Math.round(m / 0.4)) % 2 ? L.stone : L.stoneDark); }
      }, c - sp / 2, c + sp / 2);
    }
    // 칸 사이 기둥 뿌리와 물가를 받치는 다리머리
    for (const s of S.piers) beam([s - pw / 2 - 0.25, spring + 0.05, 0], [s + pw / 2 + 0.25, spring + 0.05, 0], W + 0.5, spring + 0.05 - S.bed(s) + 0.4, L.stoneDark);
    for (const [e, w, g] of [[0, S.s0, 1], [S.len, S.s1, -1]] as const) {
      beam([Math.min(w - g * 0.6, w + g * 0.2), spring + 0.05, 0], [Math.max(w - g * 0.6, w + g * 0.2), spring + 0.05, 0], W + 0.3, spring + 0.05 - Math.min(S.bed(w), S.water) + 0.5, L.stoneDark);
      across(0.6, (a, b) => { const hi = Math.min(y(a), y(b)) - slab, low = Math.min(S.bed(a), S.bed(b), S.water) - 0.3, rows = Math.max(1, Math.round((hi - low) / 0.4)); for (let q = 0; q < rows; q++) { const y1 = low + ((hi - low) * (q + 1)) / rows; beam([a, y1, 0], [b, y1, 0], W - 0.08, (hi - low) / rows - 0.012, (q + Math.round(a / 0.6)) % 2 ? L.stone : L.stoneDark); } }, Math.min(e, w), Math.max(e, w));
    }
    across(0.7, (a, b, k) => { for (const [v0, v1] of k % 2 ? [[-H, -0.7], [-0.7, 0.7], [0.7, H]] : [[-H, 0], [0, H]]) beam([a + 0.01, y(a), (v0 + v1) / 2], [b - 0.01, y(b), (v0 + v1) / 2], v1 - v0 - 0.02, slab, k % 2 ? L.stone : 0x98968c); });
    rails(1.5, 0.62, true);
  } else {
    heads(false, 0.3);
    for (const s of S.piers) {
      const w = S.water, hull = 3.6;
      // 배: 앞뒤가 들린 바닥과 양 옆판
      const rib: [number, number, number][] = [[-hull, 0.62, 0.45], [-hull * 0.6, 0.12, 0.8], [0, 0, 0.92], [hull * 0.6, 0.12, 0.8], [hull, 0.62, 0.45]];
      for (let i = 0; i + 1 < rib.length; i++) {
        const [v0, u0, w0] = rib[i], [v1, u1, w1] = rib[i + 1], f = w - 0.35;
        for (const q of [-0.5, 0, 0.5]) log([s + q * w0, f + u0, v0], [s + q * w1, f + u1, v1], 0.16, L.hullIn);
        for (const g of [-1, 1]) for (const [o, h] of [[0.82, 0.24], [1, 0.52]]) log([s + g * w0 * o, f + u0 * 0.8 + h, v0], [s + g * w1 * o, f + u1 * 0.8 + h, v1], 0.14, L.hull);
      }
      for (const v of [-1.3, 1.3]) log([s, w - 0.2, v], [s, y(s) - 0.28, v], 0.1, L.logDark);
      beam([s - 0.12, y(s) - 0.24, 0], [s + 0.12, y(s) - 0.24, 0], W + 0.2, 0.18, L.logDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (const v of [-1.9, -0.65, 0.65, 1.9]) { const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const [p, q] of [[a, m], [m, b]]) log([p, y(p) - 0.15, v], [q, y(q) - 0.15, v], 0.1, L.log); }
    across(0.4, (a, b, k) => beam([a + 0.012, y(a), j(0.04)], [b - 0.012, y(b), j(0.04)], W + j(0.06), 0.07, k % 3 ? L.plank : L.plankDark));
    rails(2, 0.8, false);
  }
  return out;
}
