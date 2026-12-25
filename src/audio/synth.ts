import type { SfxId } from '../data/sound';

/**
 * 소리 합성 (파일 없이 코드로): 잡음·사인·필터·포락선만으로 만든다. 변형마다 시드를 달리해 조금씩 다르게.
 * 결과는 모노 Float32Array (샘플 비율 sr). docs/ASSETS.md에 소리마다 만든 방법을 적었다.
 */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 2차 필터 (RBJ 공식) — 'lp' | 'hp' | 'bp' */
class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(private sr: number, private kind: 'lp' | 'hp' | 'bp') {}
  set(f: number, q: number) {
    const w = (2 * Math.PI * Math.min(f, this.sr * 0.45)) / this.sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
    let b0: number, b1: number, b2: number;
    if (this.kind === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
    else if (this.kind === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * cs) / a0; this.a2 = (1 - al) / a0;
  }
  run(x: number) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

const buf = (sr: number, sec: number) => new Float32Array(Math.ceil(sr * sec));
/** 쇠 울림: 어긋난 배음들이 따로 줄어든다 */
function ring(out: Float32Array, sr: number, base: number, parts: number[], decay: number, amp: number, r: () => number, at = 0) {
  const ph = parts.map(() => r() * 6.28);
  for (let i = Math.floor(at * sr); i < out.length; i++) {
    const t = i / sr - at;
    let v = 0;
    parts.forEach((m, k) => { v += Math.sin(2 * Math.PI * base * m * t + ph[k]) * Math.exp(-t / (decay / (1 + k * 0.35))) / (1 + k * 0.6); });
    out[i] += v * amp;
  }
}
/** 쿵: 음높이가 내려가는 사인 */
function thump(out: Float32Array, sr: number, f0: number, f1: number, decay: number, amp: number, at = 0) {
  let ph = 0;
  for (let i = Math.floor(at * sr); i < out.length; i++) {
    const t = i / sr - at;
    const f = f1 + (f0 - f1) * Math.exp(-t / (decay * 0.5));
    ph += (2 * Math.PI * f) / sr;
    out[i] += Math.sin(ph) * Math.exp(-t / decay) * amp;
  }
}
/** 걸러진 잡음 덩이 (fc 함수로 시간에 따라 필터를 훑는다) */
function noise(out: Float32Array, sr: number, kind: 'lp' | 'hp' | 'bp', fc: (t: number) => number, q: number, env: (t: number) => number, amp: number, r: () => number, at = 0, dur = 9) {
  const f = new Biquad(sr, kind);
  const end = Math.min(out.length, Math.floor((at + dur) * sr));
  for (let i = Math.floor(at * sr); i < end; i++) {
    const t = i / sr - at;
    if ((i & 31) === 0) f.set(fc(t), q);
    out[i] += f.run(r() * 2 - 1) * env(t) * amp;
  }
}
const att = (a: number, d: number) => (t: number) => (t < a ? t / a : Math.exp(-(t - a) / d));

/** 소리 하나 만들기 */
export function synth(id: SfxId, v: number, sr: number): Float32Array {
  const r = rng(v * 7919 + id.length * 131 + id.charCodeAt(0));
  const j = (k: number) => 1 + (r() - 0.5) * 2 * k;
  let o: Float32Array;
  switch (id) {
    case 'whoosh': case 'swing': {
      // 찌르기·휘두르기: 띠 거르기를 빠르게 올렸다 내린 잡음
      const len = (id === 'whoosh' ? 0.24 : 0.32) * j(0.15);
      o = buf(sr, len + 0.05);
      const lo = (id === 'whoosh' ? 500 : 300) * j(0.2), hi = (id === 'whoosh' ? 2200 : 1400) * j(0.2);
      noise(o, sr, 'bp', (t) => lo + (hi - lo) * Math.sin(Math.min(1, t / len) * Math.PI), 1.6, (t) => Math.sin(Math.min(1, t / len) * Math.PI) ** 1.5, 0.9, r);
      break;
    }
    case 'hitBody': {
      o = buf(sr, 0.3);
      thump(o, sr, 140 * j(0.2), 60, 0.07, 0.9);
      noise(o, sr, 'lp', () => 900 * j(0.3), 0.8, att(0.003, 0.04), 0.7, r);
      break;
    }
    case 'hitWood': {
      o = buf(sr, 0.25);
      ring(o, sr, 620 * j(0.15), [1, 1.73, 2.6], 0.035, 0.6, r);
      noise(o, sr, 'bp', () => 2500, 1.2, att(0.001, 0.012), 0.6, r);
      thump(o, sr, 180, 90, 0.04, 0.4);
      break;
    }
    case 'ram': {
      // 통나무가 성문을 치는 소리: 낮은 쿵 + 나무 울림
      o = buf(sr, 0.7);
      thump(o, sr, 95, 42, 0.16, 1);
      ring(o, sr, 210 * j(0.1), [1, 1.62, 2.4, 3.3], 0.09, 0.45, r);
      noise(o, sr, 'bp', () => 900, 0.9, att(0.001, 0.05), 0.5, r);
      break;
    }
    case 'crash': {
      // 돌이 부딪고 무너지는 소리
      o = buf(sr, 1.0);
      thump(o, sr, 120, 45, 0.12, 0.9);
      noise(o, sr, 'bp', () => 700, 0.6, att(0.002, 0.22), 0.8, r);
      ring(o, sr, 480 * j(0.3), [1, 1.4, 2.1], 0.05, 0.3, r);
      break;
    }
    case 'clashMetal': {
      o = buf(sr, 0.7);
      ring(o, sr, 1150 * j(0.2), [1, 1.51, 2.27, 2.93, 3.87], 0.16 * j(0.3), 0.55, r);
      noise(o, sr, 'hp', () => 3000, 0.7, att(0.001, 0.01), 0.8, r);
      break;
    }
    case 'clashWood': {
      // 쇠와 나무 (당파 자루에 몽둥이·칼): 짧은 쇠 울림 + 나무 딱 + 긁힘
      o = buf(sr, 0.4);
      ring(o, sr, 950 * j(0.2), [1, 1.62, 2.4], 0.05, 0.35, r);
      ring(o, sr, 520 * j(0.15), [1, 1.8], 0.03, 0.5, r);
      noise(o, sr, 'bp', () => 1800, 1, att(0.002, 0.03), 0.5, r);
      break;
    }
    case 'parry': {
      // 걸어 막기: 쇠끼리 긁히며 미끄러짐 + 짧은 울림
      o = buf(sr, 0.45);
      noise(o, sr, 'bp', (t) => 2600 - t * 3000, 4, (t) => (t < 0.02 ? t / 0.02 : Math.max(0, 1 - (t - 0.02) / 0.16)), 0.6, r, 0, 0.2);
      ring(o, sr, 1400 * j(0.15), [1, 1.47, 2.08], 0.09, 0.35, r);
      break;
    }
    case 'fall': {
      o = buf(sr, 0.55);
      thump(o, sr, 90 * j(0.15), 45, 0.12, 0.9);
      noise(o, sr, 'lp', () => 500, 0.7, att(0.005, 0.12), 0.6, r);
      noise(o, sr, 'lp', () => 380, 0.7, att(0.005, 0.08), 0.35, r, 0.13);
      break;
    }
    case 'shout': {
      // 기합·함성: 톱니파 성대음 + 두 포먼트 띠 + 떨림
      const len = 0.45 * j(0.25);
      o = buf(sr, len + 0.05);
      const f0 = 150 * j(0.25), slide = (r() - 0.3) * 50;
      const f1 = new Biquad(sr, 'bp'), f2 = new Biquad(sr, 'bp');
      const vow = [[700, 1150], [600, 1000], [500, 1500], [750, 1250]][Math.floor(r() * 4)];
      f1.set(vow[0] * j(0.1), 5); f2.set(vow[1] * j(0.1), 6);
      let ph = 0;
      for (let i = 0; i < o.length; i++) {
        const t = i / sr;
        const f = f0 + slide * (t / len) + Math.sin(t * 34) * 4;
        ph = (ph + f / sr) % 1;
        const src = (ph * 2 - 1) + (r() - 0.5) * 0.3;
        const env = t < 0.04 ? t / 0.04 : t > len ? Math.max(0, 1 - (t - len) / 0.05) : 1 - ((t - 0.04) / len) * 0.4;
        o[i] = (f1.run(src) * 1.1 + f2.run(src) * 0.7) * env;
      }
      break;
    }
    case 'step': {
      o = buf(sr, 0.12);
      noise(o, sr, 'lp', () => 420 * j(0.3), 0.8, att(0.004, 0.025), 1, r);
      thump(o, sr, 80, 50, 0.02, 0.3);
      break;
    }
    case 'drum': {
      o = buf(sr, 0.8);
      thump(o, sr, 120 * j(0.05), 58, 0.28, 1);
      noise(o, sr, 'lp', () => 1200, 0.7, att(0.001, 0.03), 0.35, r);
      break;
    }
    case 'bowRelease': {
      o = buf(sr, 0.35);
      ring(o, sr, 190 * j(0.15), [1, 2.01, 3.02], 0.06, 0.6, r);
      noise(o, sr, 'bp', () => 1500, 1, att(0.001, 0.01), 0.5, r);
      break;
    }
    case 'arrow': {
      o = buf(sr, 0.4);
      noise(o, sr, 'hp', (t) => 2500 + t * 3000, 0.8, (t) => Math.sin(Math.min(1, t / 0.35) * Math.PI), 0.5, r);
      break;
    }
  }
  // 정규화 (가장 큰 값 0.9) + 끝 다듬기
  let m = 0;
  for (let i = 0; i < o.length; i++) m = Math.max(m, Math.abs(o[i]));
  const k = m > 0 ? 0.9 / m : 1, fade = Math.min(o.length, Math.floor(sr * 0.01));
  for (let i = 0; i < o.length; i++) o[i] *= k * (i > o.length - fade ? (o.length - i) / fade : 1);
  return o;
}

/** 전투 소음 배경 (먼 싸움): 여러 낱소리를 무작위로 겹친 반복 */
export function battleBed(sr: number, sec: number, make: (id: SfxId, v: number) => Float32Array): Float32Array {
  const o = new Float32Array(Math.floor(sr * sec));
  const r = rng(4242);
  const ids: SfxId[] = ['clashMetal', 'clashWood', 'shout', 'hitBody', 'whoosh', 'parry', 'shout'];
  for (let n = 0; n < sec * 9; n++) {
    const id = ids[Math.floor(r() * ids.length)];
    const s = make(id, Math.floor(r() * 4));
    const at = Math.floor(r() * o.length), g = 0.12 + r() * 0.2;
    for (let i = 0; i < s.length; i++) o[(at + i) % o.length] += s[i] * g;
  }
  // 먼 소리처럼: 낮은 쪽만 (고역 줄임) + 웅성임 잡음
  const lp = new Biquad(sr, 'lp'); lp.set(1600, 0.7);
  const nb = new Biquad(sr, 'bp'); nb.set(400, 0.6);
  let m = 0;
  for (let i = 0; i < o.length; i++) { o[i] = lp.run(o[i]) + nb.run(r() * 2 - 1) * 0.08; m = Math.max(m, Math.abs(o[i])); }
  for (let i = 0; i < o.length; i++) o[i] *= 0.8 / (m || 1);
  return o;
}
