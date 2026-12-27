import { BRIDGE_LOOK as L, BRIDGE_RULES as R, bridgeDef, isBridgeId, type BridgeId } from '../data/bridges';
import { BRIDGE_STAGES } from '../data/bridgeStages';
import { BRIDGE_WEAR as W, type BridgeDown } from '../data/bridgeWear';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import { clamp, mulberry32 } from '../core/rng';
import type { Deck, Terrain } from '../world/Terrain';

export type P2 = [number, number];
export type P3 = [number, number, number];
export type { BridgeDown };
const DOWNS: BridgeDown[] = ['stow', 'wash', 'fall', 'burn', 'cut'];
/** 놓인 다리 (저장): 양쪽 다리머리 a, b를 잇는 곧은 줄. 모양은 여기서 다시 셈한다 */
export interface BridgeState {
  id: number; kind: BridgeId; a: P2; b: P2;
  /** 짓는 중: 공정 단계(data/bridgeStages의 번째) · 그 단계의 진행(0~1) · 자재를 썼는가. 없으면 다 된 다리 */
  stage?: number; work?: number; paid?: boolean;
  /** 남은 튼튼함 (없으면 온전) */
  hp?: number;
  /** 고치는 중 · 자재를 이미 쓴 몫 (0~1, 내구도) · 저절로 고치지 않는다 */
  fix?: boolean; fixPaid?: number; noFix?: boolean;
  /** 걷거나 헐어 내리는 중 (work 0~1). clear = 다 내리면 자리까지 치운다 */
  take?: { why: 'stow' | 'cut'; work: number; clear?: boolean };
  /** 건널 수 없게 된 다리: 자리와 길은 남아 다시 놓을 수 있다. at = 그날 */
  down?: { why: BridgeDown; at: number };
  /** 걷어서 물가에 쌓아 둔 자재 (다시 놓을 때 먼저 쓴다) */
  kept?: Partial<Record<ResourceId, number>>;
  /** 이미 겪은 큰물 (그 큰물이 끝나는 날) */
  flood?: number;
  /** 놓은 세력 (없으면 이 고을) · 군대가 놓은 임시 다리 · 지금 일(놓기·헐기)을 맡은 부대 (그러면 인부는 손대지 않는다) */
  faction?: string; temp?: boolean; by?: number;
  /** 불타는 중: 번진 정도 0~1 · 불이 붙은 곳 (a에서 잰 거리) */
  burn?: { p: number; s: number };
}

/** 저장된 다리 → 지금 형식 (모르는 종류나 깨진 자리는 버린다). 7단계 전의 다리는 온전한 채로 열린다 */
export function migrateBridges(raw: unknown): BridgeState[] {
  const at = (p: unknown): p is P2 => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite), num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return (Array.isArray(raw) ? raw as BridgeState[] : []).filter((b) => b && Number.isInteger(b.id) && isBridgeId(b.kind) && at(b.a) && at(b.b)).map((q) => {
    const { id, kind, a, b } = q, o: BridgeState = { id, kind, a: [...a], b: [...b] };
    if (num(q.stage) && q.stage >= 0) { o.stage = Math.min(Math.floor(q.stage), BRIDGE_STAGES[kind].length - 1); o.work = num(q.work) ? clamp(q.work, 0, 1) : 0; if (q.paid) o.paid = true; }
    else {
      if (num(q.hp)) o.hp = clamp(q.hp, 0, bridgeDef(kind).hp * 10);
      if (q.fix) o.fix = true;
      if (num(q.fixPaid) && q.fixPaid > 0) o.fixPaid = Math.min(1, q.fixPaid);
      if (q.take && (q.take.why === 'stow' || q.take.why === 'cut')) o.take = { why: q.take.why, work: num(q.take.work) ? clamp(q.take.work, 0, 1) : 0, ...(q.take.clear ? { clear: true } : {}) };
      if (q.down && DOWNS.includes(q.down.why)) o.down = { why: q.down.why, at: num(q.down.at) ? q.down.at : 0 };
    }
    if (q.noFix) o.noFix = true;
    if (q.temp) o.temp = true;
    if (typeof q.faction === 'string') o.faction = q.faction;
    if (Number.isInteger(q.by) && (o.stage !== undefined || o.take)) o.by = q.by;
    if (q.burn && num(q.burn.p) && num(q.burn.s) && o.stage === undefined && !o.down) o.burn = { p: clamp(q.burn.p, 0, 1), s: q.burn.s };
    if (num(q.flood)) o.flood = q.flood;
    const kept = Object.entries(q.kept ?? {}).filter(([r, v]) => r in RES_BY_ID && num(v) && v > 0);
    if (kept.length) o.kept = Object.fromEntries(kept);
    return o;
  });
}

/** 다리 하나의 모양 (땅과 물에서 셈한 값, 저장하지 않는다). s = a에서 잰 거리 */
export interface BridgeShape extends Deck {
  kind: BridgeId; len: number; dir: P2;
  /** 물이 든 구간 · 물낯 */
  s0: number; s1: number; water: number;
  /** 가장 깊은 곳 (m) */
  depth: number;
  /** 물속 기둥(디딤돌·배) 자리 · 홍예 칸 수 */
  piers: number[]; arches: number;
  /** 바닥 윗면 높이 */
  top(s: number): number;
  /** 다리 가운데 줄 밑의 땅 */
  bed(s: number): number;
  /** 가운데 줄에서 옆으로 v 떨어진 땅 */
  ground(s: number, v: number): number;
  /** 물이 불면 따라 떠오르는 몫 0~1 (배다리의 물 위 부분) */
  float(s: number): number;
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

/** 물 가운데 mid에서 dir 쪽 양옆으로 마른 땅이 나올 때까지 가서, 다시 head만큼 물러난 두 자리 */
export function bankEnds(t: Terrain, [mx, mz]: P2, [dx, dz]: P2, w: number, head: number): [P2, P2] {
  const end = (g: number): P2 => { let s = 0; for (let k = 0; k <= w / 2 + 12; k += 0.5) if (t.isWater(mx + g * dx * k, mz + g * dz * k, true)) s = k + 0.5; return [mx + g * dx * (s + head), mz + g * dz * (s + head)]; };
  return [end(-1), end(1)];
}

/** swell = 지금 물이 불어 오른 높이 (배다리는 그만큼 떠오른다) */
export function shapeOf(t: Terrain, kind: BridgeId, a: P2, b: P2, swell: () => number = () => 0): BridgeShape {
  const d = bridgeDef(kind), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dir: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const at = (s: number): P2 => [a[0] + dir[0] * s, a[1] + dir[1] * s];
  const bed = (s: number) => t.groundAt(...at(s)), ground = (s: number, v: number) => t.groundAt(a[0] + dir[0] * s - dir[1] * v, a[1] + dir[1] * s + dir[0] * v);
  let s0 = Infinity, s1 = -Infinity, water = -Infinity, depth = 0;
  for (let s = 0; s <= len; s += 0.25) { const [x, z] = at(s); if (t.isWater(x, z, true)) { s0 = Math.min(s0, s); s1 = s; water = Math.max(water, t.waterY(x, z)); depth = Math.max(depth, t.waterY(x, z) - t.groundAt(x, z)); } }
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
  const hw = Math.max(d.width / 2, R.minHalf), float = kind === 'bae' ? (s: number) => smooth(Math.min(s / Math.max(0.5, s0), (len - s) / Math.max(0.5, len - s1))) : () => 0;
  return {
    kind, a, b, len, dir, s0, s1, water, depth, arches, hw, top, bed, ground, float,
    piers: kind === 'hongye' ? Array.from({ length: arches - 1 }, (_, k) => s0 + ((k + 1) * wet) / arches) : pierSpots(kind, wet).map((s) => s0 + s),
    on(x, z) { const u = x - a[0], v = z - a[1], s = u * dir[0] + v * dir[1]; return s >= 0 && s <= len && Math.abs(-u * dir[1] + v * dir[0]) <= hw; },
    yAt: kind === 'bae' ? (x, z) => { const s = (x - a[0]) * dir[0] + (z - a[1]) * dir[1]; return top(s) + float(s) * swell(); } : (x, z) => top((x - a[0]) * dir[0] + (z - a[1]) * dir[1]),
    cart: d.cart, floodShut: d.floodShut, speed: d.speed,
  };
}

/**
 * 부재 하나. 자리는 다리 좌표 [s, 높이, 옆으로 v].
 * log = p에서 q까지 통나무(반지름 r), beam = p에서 q까지 각재(옆 폭 w, 두께 h — 윗면이 p·q 높이), rock = p가 가운데인 막돌(크기 w·h·d)
 */
export type Part = {
  c: number; seed?: number;
  /** 공정 단계 · 단계 안의 조각 번호 (같은 번호는 함께 들어온다) · 걷어 낼 임시 부재 */
  g: number; n: number; tmp?: boolean;
} & (
  | { t: 'log'; p: P3; q: P3; r: number }
  | { t: 'beam'; p: P3; q: P3; w: number; h: number }
  | { t: 'rock'; p: P3; w: number; h: number; d: number });

type Raw = Part extends infer P ? P extends Part ? Omit<P, 'g' | 'n'> : never : never;

/** 다리의 모든 부재, 짓는 차례대로 (임시 홍예틀도 tmp로 들어 있다 — 다 된 다리는 finished로 거른다) */
export function bridgeParts(S: BridgeShape, id: number): Part[] {
  const names = BRIDGE_STAGES[S.kind].map((q) => q.id), all: { P: Raw; g: number; o: number; k: number }[] = [];
  let g = 0, o = 0, k = 0;
  /** 여기부터 새 조각: 단계 · 단계 안의 차례 */
  const pc = (stage: string, order = 0) => { g = names.indexOf(stage); o = order; k++; if (g < 0) throw new Error(`${S.kind}에 없는 공정: ${stage}`); };
  const out = { push: (P: Raw) => all.push({ P, g, o, k }) };
  drawParts(S, id, out, pc);
  all.sort((a, b) => a.g - b.g || a.o - b.o || a.k - b.k);
  let pg = -1, pk = -1, n = -1;
  return all.map((q) => { if (q.g !== pg) { pg = q.g; n = -1; pk = -1; } if (q.k !== pk) { pk = q.k; n++; } return { ...q.P, g: q.g, n } as Part; });
}
export const finished = (parts: Part[]) => parts.filter((p) => !p.tmp);

/** 겉모습 단계: 0 멀쩡 · 1 낡음 · 2 위태로움 (수레가 못 건넌다) */
export const wearLevel = (ratio: number): 0 | 1 | 2 => (ratio >= W.worn ? 0 : ratio >= W.cart ? 1 : 2);
const dim = (c: number, k: number) => { const f = (v: number) => Math.round(v * k); return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255); };
/** 빠져도 되는 부재 (바닥과 난간). 뼈대는 늘 남는다 */
const LOOSE: Record<BridgeId, string[]> = { jing: [], seop: ['pine', 'earth'], namu: ['plank', 'rail'], dolssak: ['slab'], dolneol: ['slab', 'rail'], hongye: ['rail'], bae: ['plank', 'rail'] };
/** 낡은 모습: 바닥과 난간이 군데군데 빠지고 어둡다 */
export function wornParts(S: BridgeShape, id: number, level: 0 | 1 | 2): Part[] {
  const parts = finished(bridgeParts(S, id));
  if (!level) return parts;
  const names = BRIDGE_STAGES[S.kind].map((q) => q.id), rnd = mulberry32(id * 977 + 5), stone = S.kind.startsWith('dol') || S.kind === 'hongye', gone = new Map<string, boolean>();
  const miss = (st: string) => (LOOSE[S.kind].includes(st) ? (st === 'rail' ? [0, 0.2, 0.55] : stone ? [0, 0.04, 0.14] : [0, 0.1, 0.24])[level] : 0);
  return parts.filter((p) => { const k = `${p.g}|${p.n}`; let g = gone.get(k); if (g === undefined) gone.set(k, (g = rnd() < miss(names[p.g]))); return !g; }).map((p) => ({ ...p, c: dim(p.c, stone ? 1 - level * 0.05 : 1 - level * 0.13) }));
}
/** 건널 수 없게 된 다리에 남은 것: 다리머리와, 까닭에 따라 부러지거나 탄 기둥 밑동. 걷어 둔 것은 물가에 쌓은 통나무 */
export function ruinParts(S: BridgeShape, id: number, why: BridgeDown, logs = 0): Part[] {
  const names = BRIDGE_STAGES[S.kind].map((q) => q.id), rnd = mulberry32(id * 1301 + 3), out: Part[] = [], stone = S.kind.startsWith('dol') || S.kind === 'hongye';
  const dry = (s: number) => s <= S.s0 + 0.35 || s >= S.s1 - 0.35;
  for (const p of finished(bridgeParts(S, id))) {
    const st = names[p.g], q = p.t === 'rock' ? p.p : p.q, s = (p.p[0] + q[0]) / 2;
    if (st === 'head') { if (S.kind !== 'bae' ? S.kind !== 'hongye' || dry(s) || p.p[1] < S.water + 0.2 : dry(p.p[0]) && dry(q[0]) && why !== 'burn') out.push(why === 'burn' && p.t === 'log' ? { ...p, c: 0x2b2521 } : p); continue; }
    if (why === 'stow') continue;
    // 돌다리: 교각과 물가 쪽 돌은 남고 바닥이 빠진다. 나무다리: 기둥 밑동만 들쭉날쭉
    if (stone) { if (st === 'pier' || (S.kind === 'hongye' && (st === 'ring' || st === 'fill') && Math.min(s - S.s0, S.s1 - s) < (S.s1 - S.s0) * 0.16 && p.p[1] < S.water + 1.2)) out.push(p); continue; }
    if ((st === 'post' || st === 'pile') && p.t === 'log' && (why !== 'wash' || rnd() < 0.45)) {
      const up = p.q[1] > p.p[1] ? p : { ...p, p: p.q, q: p.p }, hi = Math.min(up.q[1], S.water + 0.1 + rnd() * 0.6), f = (hi - up.p[1]) / Math.max(0.01, up.q[1] - up.p[1]);
      if (f > 0.15 && Math.abs(up.q[1] - up.p[1]) > 0.6) out.push({ ...up, q: [up.p[0] + (up.q[0] - up.p[0]) * f, hi, up.p[2] + (up.q[2] - up.p[2]) * f], c: why === 'burn' ? 0x2b2521 : up.c });
    }
  }
  // 걷어 둔 통나무 더미: 다리머리 옆 뭍에 나란히 눕힌다
  const n = Math.min(14, Math.ceil(logs / 1.5)), base = 5;
  for (let k = 0, row = 0, i = 0; k < n; k++) {
    const wide = base - row, v = S.hw + 1.1 + row * 0.12 + i * 0.24, y = 0.1 + row * 0.21, s = -3 + (k % 3) * 0.1, e = -0.1 + (k % 2) * 0.15;
    out.push({ t: 'log', p: [s, S.ground(s, S.hw + 1.6) + y, v], q: [e, S.ground(e, S.hw + 1.6) + y, v], r: 0.115, c: k % 2 ? L.log : L.logDark, g: 0, n: 900 + k });
    if (++i >= wide) { i = 0; row = Math.min(base - 1, row + 1); }
  }
  return out;
}

function drawParts(S: BridgeShape, id: number, out: { push(P: Raw): void }, pc: (stage: string, order?: number) => void) {
  const d = bridgeDef(S.kind), rnd = mulberry32(id * 7919 + 13), W = d.width, H = W / 2, y = S.top;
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
        for (let k = 0; k < n; k++) { const y1 = base + ((top - base) * (k + 1)) / n; pc('head', k); beam([e, y1, 0], [face + g * 0.05 * (n - k), y1, 0], W + 0.3 + 0.1 * (n - k), (top - base) / n - 0.02, k % 2 ? L.stone : L.stoneDark); }
        pc('head', 50);
        across(0.6, (a, b) => beam([a, Math.min(y(a), y(b)) - thick + 0.02, 0], [b, Math.min(y(a), y(b)) - thick + 0.02, 0], W + 0.1, 0.5, L.stoneDark), Math.min(e, face), Math.max(e, face));
      } else {
        const top = Math.min(y(face), y(e)) - thick;
        for (const v of [-H * 0.8, 0, H * 0.8]) { pc('head', 0); log([face, base, v], [face, top, v], 0.11, L.logDark); }
        for (let k = 0; k < 3; k++) { pc('head', 1 + k); log([face - g * 0.14, base + 0.35 + k * 0.24, -H - 0.15], [face - g * 0.14, base + 0.35 + k * 0.24, H + 0.15], 0.11, L.log); }
        // 흙은 땅까지 채운다 (둑이 가파르면 그만큼 두껍다)
        across(0.6, (a, b) => { const t = Math.min(y(a), y(b)) - thick; pc('head', 10); beam([a, t, 0], [b, t, 0], W + 0.1, Math.max(0.45, t - Math.max(base, Math.min(S.bed(a), S.bed(b))) + 0.1), L.earth); }, Math.min(e, face), Math.max(e, face));
      }
    }
  };
  const supports = [S.s0 - 0.1, ...S.piers, S.s1 + 0.1];
  const rails = (post: number, h: number, stone: boolean) => {
    for (const g of [-1, 1]) {
      const v = g * (H - 0.12);
      across(post, (a, b) => {
        if (S.kind === 'bae' && (a < S.s0 - 0.3 || b > S.s1 + 0.3)) pc('head', 200 + a); else pc('rail', a);
        if (stone) { beam([a - 0.09, y(a) + h, v], [a + 0.09, y(a) + h, v], 0.18, h, L.stone); beam([a + 0.09, y(a) + h - 0.1, v], [b - 0.09, y(b) + h - 0.1, v], 0.13, 0.14, L.stone); beam([a + 0.09, y(a) + h * 0.5, v], [b - 0.09, y(b) + h * 0.5, v], 0.1, h * 0.45, L.stoneDark); }
        else { log([a, y(a) - 0.2, v], [a, y(a) + h, v], 0.05, L.logDark); for (const k of [0.55, 0.95]) log([a, y(a) + h * k, v], [b, y(b) + h * k, v], 0.04, L.log); }
      }, 0.3, S.len - 0.3);
      pc(S.kind === 'bae' ? 'head' : 'rail', 300 + S.len);
      if (!stone) log([S.len - 0.3, y(S.len - 0.3) - 0.2, v], [S.len - 0.3, y(S.len - 0.3) + h, v], 0.05, L.logDark);
      else beam([S.len - 0.39, y(S.len) + h, v], [S.len - 0.21, y(S.len) + h, v], 0.18, h, L.stone);
    }
  };

  if (S.kind === 'jing') {
    S.piers.forEach((s, k) => { const v = (k % 2 ? 1 : -1) * 0.07 + j(0.04), b = Math.min(S.bed(s), S.ground(s, v), S.water) - 0.15, h = y(s) - b; pc('lay', s); rock([s, b + h / 2, v], 0.52 + j(0.05), h, 0.66 + j(0.09), L.rock); });
    for (const [s, g] of [[S.s0, -1], [S.s1, 1]] as const) for (const v of [-0.55, 0.5]) { pc('lay', s + g * 0.3); rock([s + g * 0.3, S.bed(s + g * 0.3) + 0.03, v + j(0.1)], 0.4, 0.3, 0.42, L.rock); }
  } else if (S.kind === 'seop') {
    heads(false, 0.34);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.4, tp = y(s) - 0.34;
      // 와이 꼴 기둥 둘과 멍에
      for (const g of [-1, 1]) {
        const v = g * 0.62, fork = tp - 0.34;
        pc('post', s);
        log([s + j(0.05), b, v * 1.35], [s, fork, v], 0.085, L.log);
        for (const q of [-1, 1]) log([s, fork, v], [s + q * 0.13, tp - 0.02, v + g * 0.05], 0.05, L.log);
      }
      pc('cross', s);
      log([s, tp - 0.08, -H - 0.12], [s, tp - 0.08, H + 0.12], 0.09, L.logDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (let i = 0; i < 6; i++) { const v = -H * 0.86 + (i * 1.72 * H) / 5; pc('long', k * 10 + i); log([supports[k] - 0.25, y(supports[k]) - 0.27 + j(0.015), v], [supports[k + 1] + 0.25, y(supports[k + 1]) - 0.27 + j(0.015), v + j(0.04)], 0.062, i % 2 ? L.log : L.logDark); }
    across(0.5, (a, b) => {
      pc('pine', a);
      beam([a, y(a) - 0.1, 0], [b, y(b) - 0.1, 0], W + 0.14, 0.11, L.pine);
      for (const g of [-1, 1]) for (let q = 0; q < 2; q++) { const s = a + (b - a) * rnd(); log([s, y(s) - 0.12, g * (H - 0.05)], [s + j(0.12), y(s) - 0.2 - rnd() * 0.09, g * (H + 0.2 + rnd() * 0.12)], 0.035, L.pine); }
      pc('earth', a);
      beam([a, y(a), 0], [b, y(b), 0], W - 0.16 + j(0.08), 0.1, L.earth);
    });
  } else if (S.kind === 'namu') {
    heads(false, 0.3);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.5, tp = y(s) - 0.44;
      for (const v of [-1.15, 0, 1.15]) { pc('pile', s); log([s, b, v * 1.1], [s, tp, v], 0.13, L.logDark); }
      pc('pile', s + 0.1);
      log([s, b + (tp - b) * 0.45, -1.2], [s, tp - 0.12, 1.2], 0.05, L.log);
      pc('cap', s);
      beam([s - 0.13, y(s) - 0.26, 0], [s + 0.13, y(s) - 0.26, 0], W + 0.3, 0.2, L.logDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (const v of [-1.2, 0, 1.2]) { pc('beam', k); const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const [p, q] of [[a, m], [m, b]]) beam([p, y(p) - 0.07, v], [q, y(q) - 0.07, v], 0.2, 0.2, L.log); }
    across(0.34, (a, b, k) => { pc('plank', a); beam([a + 0.012, y(a), j(0.03)], [b - 0.012, y(b), j(0.03)], W + j(0.05), 0.075, k % 3 ? L.plank : L.plankDark); });
    rails(1.6, 0.85, false);
  } else if (S.kind === 'dolssak') {
    heads(true, 0.24);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.25, tp = y(s) - 0.2, n = Math.max(2, Math.round((tp - b) / 0.3));
      // 물고기 비늘처럼 안으로 물려 쌓은 막돌
      for (let k = 0; k < n; k++) {
        const u = k / n, half = 1.55 - 0.3 * u, h = (tp - b) / n;
        for (let i = 0; i < 6; i++) { const v = -half + (i + 0.5) * ((half * 2) / 6), nose = Math.abs(i - 2.5) > 2 ? 0.55 : 0.95; pc('pier', s * 100 + k); const at = v + (k % 2 ? 0.08 : -0.08), low = k ? 0 : Math.max(0, b - S.ground(s, at) + 0.12); rock([s + j(0.05), b + (k + 0.5) * h - low / 2, at], nose, h * 1.25 + low, (half * 2) / 6 * 1.2, i % 2 ? L.rock : L.stoneDark); }
      }
    }
    for (let k = 0; k + 1 < supports.length; k++) { const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const v of [-0.78, 0, 0.78]) for (const [p, q] of [[a, m], [m, b]]) { pc('slab', p); beam([p + 0.015, y(p) + j(0.012), v], [q - 0.015, y(q) + j(0.012), v], 0.75, 0.22, Math.abs(v) > 0.1 ? L.stone : L.stoneDark); } }
    across(1.1, (a, b) => { pc('slab', a); beam([a, y(a) + 0.01, 0], [b, y(b) + 0.01, 0], W, 0.2, L.stone); }, 0, S.s0 - 0.1);
    across(1.1, (a, b) => { pc('slab', a); beam([a, y(a) + 0.01, 0], [b, y(b) + 0.01, 0], W, 0.2, L.stone); }, S.s1 + 0.1, S.len);
  } else if (S.kind === 'dolneol') {
    heads(true, 0.26);
    for (const s of S.piers) {
      const b = S.bed(s) - 0.4, tp = y(s) - 0.52;
      for (const v of [-1.75, -0.6, 0.6, 1.75]) {
        pc('pier', s * 100);
        beam([s - 0.32, b + 0.3, v], [s + 0.32, b + 0.3, v], 0.7, 0.3, L.stoneDark);
        const n = Math.max(1, Math.round((tp - b - 0.3) / 0.5));
        for (let k = 0; k < n; k++) { const y1 = b + 0.3 + ((tp - b - 0.3) * (k + 1)) / n; pc('pier', s * 100 + 1 + k); beam([s - 0.21, y1, v], [s + 0.21, y1, v], 0.42, (tp - b - 0.3) / n - 0.015, L.stone); }
      }
      pc('cap', s);
      beam([s - 0.26, y(s) - 0.24, 0], [s + 0.26, y(s) - 0.24, 0], W + 0.1, 0.3, L.stoneDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (const v of [-2, -0.67, 0.67, 2]) { pc('cap', 1000 + k); const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const [p, q] of [[a, m], [m, b]]) beam([p, y(p) - 0.03, v], [q, y(q) - 0.03, v], 0.36, 0.3, L.stoneDark); }
    across(0.85, (a, b, k) => { const cut = k % 2 ? 0.35 : -0.35; for (const [v0, v1] of [[-H, cut], [cut, H]]) { pc('slab', a); beam([a + 0.012, y(a), (v0 + v1) / 2], [b - 0.012, y(b), (v0 + v1) / 2], v1 - v0 - 0.025, 0.16, (k + (v0 < -1 ? 0 : 1)) % 3 ? L.stone : L.stoneDark); } });
    for (const g of [-1, 1]) across(1.7, (a, b) => { pc('rail', a); beam([a + 0.02, y(a) + 0.14, g * (H - 0.13)], [b - 0.02, y(b) + 0.14, g * (H - 0.13)], 0.26, 0.2, L.stone); });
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
        if (k === (N - 1) / 2) pc('key', i); else pc('ring', Math.min(k, N - 1 - k));
        beam([as, ay, 0], [bs, by, 0], W, ring, k === (N - 1) / 2 ? L.stoneDark : k % 2 ? L.stone : 0x98968c);
      }
      // 임시 홍예틀: 갈비 셋(굽은 통나무·밑동·버팀기둥)과 그 위에 가로로 깐 널. 돌이 다 맞물리면 걷는다
      const ribs = 8, Q = (t: number): [number, number] => P(t, -0.13), foot = Math.min(...[0.25, 0.5, 0.75].map((t) => S.bed(P(t, 0)[0])), S.water) - 0.3;
      const tmp = (p: P3, q: P3, rr: number, col: number) => out.push({ t: 'log', p, q, r: rr, c: col, tmp: true });
      for (const v of [-H + 0.35, 0, H - 0.35]) {
        pc('frame', 0);
        for (const t of [0.22, 0.5, 0.78]) { const [s] = Q(t); tmp([s, foot, v], [s, spring - 0.05, v], 0.09, L.logDark); }
        tmp([c - half + 0.15, spring, v], [c + half - 0.15, spring, v], 0.1, L.logDark);
        pc('frame', 1);
        for (let k = 0; k < ribs; k++) { const [s0, y0] = Q(k / ribs), [s1, y1] = Q((k + 1) / ribs); tmp([s0, y0, v], [s1, y1, v], 0.08, L.log); }
        for (const t of [0.25, 0.5, 0.75]) { const [s, yy] = Q(t); tmp([c + (s - c) * 0.35, spring, v], [s, yy, v], 0.07, L.log); }
      }
      for (let k = 0; k < 14; k++) { const [s, yy] = P((k + 0.5) / 14, -0.045); pc('frame', 2 + Math.min(k, 13 - k)); tmp([s, yy, -H + 0.1], [s, yy, H - 0.1], 0.045, L.plank); }
      // 홍예와 바닥 사이를 채운 돌
      across(0.4, (a, b) => {
        const m = (a + b) / 2, u = clamp((m - c) / (half + ring), -1, 1), low = spring + Math.sqrt(Math.max(0, 1 - u * u)) * (crown + ring) - 0.12, hi = Math.min(y(a), y(b)) - slab;
        const rows = Math.max(1, Math.round((hi - low) / 0.4));
        if (hi > low + 0.02) for (let q = 0; q < rows; q++) { const y1 = low + ((hi - low) * (q + 1)) / rows; pc('fill', m + q * 0.001); beam([a, y1, 0], [b, y1, 0], W - 0.08, (hi - low) / rows - 0.012, (q + Math.round(m / 0.4)) % 2 ? L.stone : L.stoneDark); }
      }, c - sp / 2, c + sp / 2);
    }
    // 칸 사이 기둥 뿌리와 물가를 받치는 다리머리
    for (const s of S.piers) { pc('head', 1); beam([s - pw / 2 - 0.25, spring + 0.05, 0], [s + pw / 2 + 0.25, spring + 0.05, 0], W + 0.5, spring + 0.05 - S.bed(s) + 0.4, L.stoneDark); }
    for (const [e, w, g] of [[0, S.s0, 1], [S.len, S.s1, -1]] as const) {
      pc('head', 0);
      beam([Math.min(w - g * 0.6, w + g * 0.2), spring + 0.05, 0], [Math.max(w - g * 0.6, w + g * 0.2), spring + 0.05, 0], W + 0.3, spring + 0.05 - Math.min(S.bed(w), S.water) + 0.5, L.stoneDark);
      across(0.6, (a, b) => { const hi = Math.min(y(a), y(b)) - slab, low = Math.min(S.bed(a), S.bed(b), S.water) - 0.3, rows = Math.max(1, Math.round((hi - low) / 0.4)); for (let q = 0; q < rows; q++) { const y1 = low + ((hi - low) * (q + 1)) / rows; pc(q < rows - 1 ? 'head' : 'fill', q < rows - 1 ? 2 + q : a); beam([a, y1, 0], [b, y1, 0], W - 0.08, (hi - low) / rows - 0.012, (q + Math.round(a / 0.6)) % 2 ? L.stone : L.stoneDark); } }, Math.min(e, w), Math.max(e, w));
    }
    across(0.7, (a, b, k) => { for (const [v0, v1] of k % 2 ? [[-H, -0.7], [-0.7, 0.7], [0.7, H]] : [[-H, 0], [0, H]]) { pc('fill', b + 0.25); beam([a + 0.01, y(a), (v0 + v1) / 2], [b - 0.01, y(b), (v0 + v1) / 2], v1 - v0 - 0.02, slab, k % 2 ? L.stone : 0x98968c); } });
    rails(1.5, 0.62, true);
  } else {
    heads(false, 0.3);
    for (const s of S.piers) {
      const w = S.water, hull = 3.6;
      pc('boat', s);
      // 배: 앞뒤가 들린 바닥과 양 옆판
      const rib: [number, number, number][] = [[-hull, 0.62, 0.45], [-hull * 0.6, 0.12, 0.8], [0, 0, 0.92], [hull * 0.6, 0.12, 0.8], [hull, 0.62, 0.45]];
      for (let i = 0; i + 1 < rib.length; i++) {
        const [v0, u0, w0] = rib[i], [v1, u1, w1] = rib[i + 1], f = w - 0.35;
        for (const q of [-0.5, 0, 0.5]) log([s + q * w0, f + u0, v0], [s + q * w1, f + u1, v1], 0.16, L.hullIn);
        for (const g of [-1, 1]) for (const [o, h] of [[0.82, 0.24], [1, 0.52]]) log([s + g * w0 * o, f + u0 * 0.8 + h, v0], [s + g * w1 * o, f + u1 * 0.8 + h, v1], 0.14, L.hull);
      }
      // 물 위쪽으로 내린 닻줄
      log([s, w + 0.35, -hull + 0.1], [s, Math.max(S.bed(s), w - 1.6), -hull - 3.4], 0.03, L.rope);
      pc('beam', s);
      for (const v of [-1.3, 1.3]) log([s, w - 0.2, v], [s, y(s) - 0.28, v], 0.1, L.logDark);
      beam([s - 0.12, y(s) - 0.24, 0], [s + 0.12, y(s) - 0.24, 0], W + 0.2, 0.18, L.logDark);
    }
    for (let k = 0; k + 1 < supports.length; k++) for (const v of [-1.9, -0.65, 0.65, 1.9]) { pc('beam', (supports[k] + supports[k + 1]) / 2); const [a, b] = [supports[k], supports[k + 1]], m = (a + b) / 2; for (const [p, q] of [[a, m], [m, b]]) log([p, y(p) - 0.15, v], [q, y(q) - 0.15, v], 0.1, L.log); }
    const dry = (s: number) => s < S.s0 - 0.3 || s > S.s1 + 0.3;
    across(0.4, (a, b, k) => { if (dry((a + b) / 2)) pc('head', 20 + a); else pc('plank', a); beam([a + 0.012, y(a), j(0.04)], [b - 0.012, y(b), j(0.04)], W + j(0.06), 0.07, k % 3 ? L.plank : L.plankDark); });
    rails(2, 0.8, false);
  }
}
