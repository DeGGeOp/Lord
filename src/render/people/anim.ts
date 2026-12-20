import type { CarryStyle } from '../../data/carry/types';
import { TAP, TRAITS, hash01, span, type Posture } from '../../data/fidget';
import { createPose, POSE_KEYS, type Pose } from './Pose';

/**
 * 사람 동작.
 * - 이동(걷기·뛰기)과 대기는 주기 함수: 위상은 이동 거리로 진행해 발이 미끄러지지 않게
 * - 일하는 동작(망치질·괭이질·도끼질·돌 캐기)은 반복 키프레임 클립
 * - 나르기는 팔 자세 덮어쓰기 (지게 / 머리에 이기 / 안기)
 * 새 동작 = defineClip 한 번 + ACTIONS에 한 줄.
 */

export type EaseName = 'linear' | 'in' | 'out' | 'inOut' | 'snap';
const EASE: Record<EaseName, (t: number) => number> = {
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  // 내려치기: 아주 빠르게 치고 끝에서 감속
  snap: (t) => 1 - (1 - t) ** 5,
};

export interface KeyDef {
  /** 시각 (초) */
  t: number;
  /** 이전 키 → 이 키 구간의 곡선 (기본 inOut) */
  ease?: EaseName;
  pose: Partial<Pose>;
}

export interface Clip {
  name: string;
  duration: number;
  channels: (keyof Pose)[];
  times: number[];
  values: number[][];
  eases: ((t: number) => number)[];
}

/** 키에 빠진 채널은 앞 키 값을 이어받는다 (처음부터 없으면 다음 값) */
export function defineClip(name: string, keys: KeyDef[]): Clip {
  const ks = [...keys].sort((a, b) => a.t - b.t);
  const set = new Set<keyof Pose>();
  for (const k of ks) for (const c of Object.keys(k.pose) as (keyof Pose)[]) set.add(c);
  const channels = POSE_KEYS.filter((c) => set.has(c));
  const values = ks.map((_, i) => channels.map((c) => {
    for (let j = i; j >= 0; j--) if (ks[j].pose[c] !== undefined) return ks[j].pose[c]!;
    for (let j = i + 1; j < ks.length; j++) if (ks[j].pose[c] !== undefined) return ks[j].pose[c]!;
    return 0;
  }));
  return { name, duration: ks[ks.length - 1].t, channels, times: ks.map((k) => k.t), values, eases: ks.map((k) => EASE[k.ease ?? 'inOut']) };
}

/** 반복 재생: time을 길이로 나눈 나머지 지점의 값으로 덮어쓴다 */
export function sampleLoop(c: Clip, time: number, out: Pose): Pose {
  const t = ((time % c.duration) + c.duration) % c.duration;
  let i = 1;
  while (i < c.times.length - 1 && t > c.times[i]) i++;
  const t0 = c.times[i - 1], t1 = c.times[i];
  const f = c.eases[i]((t - t0) / Math.max(1e-6, t1 - t0));
  const a = c.values[i - 1], b = c.values[i];
  c.channels.forEach((ch, k) => { out[ch] = a[k] + (b[k] - a[k]) * f; });
  return out;
}

// ── 이동·대기 ─────────────────────────

export function idlePose(out: Pose, time: number): Pose {
  const breath = Math.sin(time * 1.7);
  Object.assign(out, createPose());
  out.pelvisY = breath * 0.004;
  out.squash = breath * 0.014;
  out.torsoPitch = 0.03 + breath * 0.012;
  out.torsoYaw = Math.sin(time * 0.37) * 0.05;
  out.headPitch = -0.02 + Math.sin(time * 0.5) * 0.04;
  out.headYaw = Math.sin(time * 0.23) * 0.12;
  out.hipL = 0.03; out.hipR = -0.02;
  out.kneeL = 0.06; out.kneeR = 0.04;
  out.shoulderL = out.shoulderR = 0.02 + breath * 0.02;
  out.elbowL = out.elbowR = 0.15;
  return out;
}

/** 걷기. stride: 다리 흔들림 폭 (치마는 작게) */
export function walkPose(out: Pose, phase: number, stride = 0.42): Pose {
  Object.assign(out, createPose());
  const s = Math.sin(phase), c = Math.cos(phase);
  out.hipL = s * stride;
  out.hipR = -s * stride;
  out.kneeL = Math.max(0, c) * 0.8 + 0.08;
  out.kneeR = Math.max(0, -c) * 0.8 + 0.08;
  out.pelvisY = Math.abs(c) * 0.03 - 0.015;
  out.squash = -Math.abs(c) * 0.02;
  out.torsoPitch = 0.05;
  out.torsoYaw = s * 0.08;
  out.shoulderL = -s * 0.42;
  out.shoulderR = s * 0.42;
  out.elbowL = 0.25 + Math.max(0, -s) * 0.3;
  out.elbowR = 0.25 + Math.max(0, s) * 0.3;
  return out;
}

/** 뛰기 (어린이) */
export function runPose(out: Pose, phase: number): Pose {
  Object.assign(out, createPose());
  const s = Math.sin(phase), c = Math.cos(phase);
  out.hipL = s * 0.75;
  out.hipR = -s * 0.75;
  out.kneeL = Math.max(0, c) * 1.4 + 0.15;
  out.kneeR = Math.max(0, -c) * 1.4 + 0.15;
  out.pelvisY = Math.abs(c) * 0.07 - 0.02;
  out.squash = Math.abs(s) * 0.04 - 0.02;
  out.torsoPitch = 0.2;
  out.torsoYaw = s * 0.14;
  out.headPitch = -0.12;
  out.shoulderL = -s * 0.85;
  out.shoulderR = s * 0.85;
  out.elbowL = out.elbowR = 1.3;
  return out;
}

// ── 일하는 동작 (두 손으로 쥔 연장, 왼팔은 오른팔을 따른다) ──

const both = (p: Partial<Pose>): Partial<Pose> => ({
  ...p,
  shoulderL: p.shoulderR, elbowL: p.elbowR,
  shoulderAbdL: p.shoulderAbdR !== undefined ? -p.shoulderAbdR + 0.1 : undefined,
});

/** 망치질 (건설): 메를 머리 위로 들었다가 앞으로 내려친다 */
export const HAMMER = defineClip('hammer', [
  { t: 0, pose: both({ shoulderR: 2.5, elbowR: 0.9, shoulderAbdR: -0.15, torsoPitch: -0.08, kneeL: 0.08, kneeR: 0.08, hipL: 0.05, hipR: -0.05 }) },
  { t: 0.42, ease: 'snap', pose: both({ shoulderR: 0.95, elbowR: 0.15, shoulderAbdR: -0.25, torsoPitch: 0.35, kneeL: 0.25, kneeR: 0.25, hipL: 0.3, hipR: 0.2 }) },
  { t: 0.62, pose: both({ shoulderR: 1.0, elbowR: 0.2 }) },
  { t: 1.05, pose: both({ shoulderR: 2.5, elbowR: 0.9, shoulderAbdR: -0.15, torsoPitch: -0.08, kneeL: 0.08, kneeR: 0.08, hipL: 0.05, hipR: -0.05 }) },
]);

/** 돌 캐기 (채석): 곡괭이를 크게 들어 깊이 숙이며 내리찍는다 */
export const PICK = defineClip('pick', [
  { t: 0, pose: both({ shoulderR: 2.8, elbowR: 0.7, shoulderAbdR: -0.1, torsoPitch: -0.12, kneeL: 0.1, kneeR: 0.1, hipL: 0.1, hipR: -0.15 }) },
  { t: 0.5, ease: 'snap', pose: both({ shoulderR: 0.75, elbowR: 0.05, shoulderAbdR: -0.2, torsoPitch: 0.55, kneeL: 0.35, kneeR: 0.3, hipL: 0.5, hipR: 0.15 }) },
  { t: 0.8, pose: both({ shoulderR: 0.85, elbowR: 0.3, torsoPitch: 0.5 }) },
  { t: 1.35, pose: both({ shoulderR: 2.8, elbowR: 0.7, shoulderAbdR: -0.1, torsoPitch: -0.12, kneeL: 0.1, kneeR: 0.1, hipL: 0.1, hipR: -0.15 }) },
]);

/** 괭이질·땅 파기 (농사): 들어 올려 내리찍고 몸 쪽으로 끌어당긴다 */
export const HOE = defineClip('hoe', [
  { t: 0, pose: both({ shoulderR: 2.0, elbowR: 0.6, torsoPitch: 0.05, kneeL: 0.15, kneeR: 0.1, hipL: 0.15, hipR: -0.05 }) },
  { t: 0.4, ease: 'snap', pose: both({ shoulderR: 0.65, elbowR: 0.2, torsoPitch: 0.5, kneeL: 0.3, kneeR: 0.3, hipL: 0.45, hipR: 0.2 }) },
  { t: 0.75, pose: both({ shoulderR: 0.35, elbowR: 1.0, torsoPitch: 0.42 }) },
  { t: 1.2, pose: both({ shoulderR: 2.0, elbowR: 0.6, torsoPitch: 0.05, kneeL: 0.15, kneeR: 0.1, hipL: 0.15, hipR: -0.05 }) },
]);

/** 도끼질 (벌목): 오른쪽 위에서 비스듬히 휘둘러 나무 옆을 친다 */
export const AXE = defineClip('axe', [
  { t: 0, pose: { shoulderR: 2.1, shoulderL: 1.8, elbowR: 0.9, elbowL: 1.1, shoulderAbdR: 0.5, shoulderAbdL: -0.25, torsoYaw: -0.6, torsoPitch: 0.0, hipL: 0.15, hipR: -0.1 } },
  { t: 0.38, ease: 'snap', pose: { shoulderR: 1.25, shoulderL: 1.35, elbowR: 0.2, elbowL: 0.35, shoulderAbdR: -0.35, shoulderAbdL: 0.3, torsoYaw: 0.45, torsoPitch: 0.18 } },
  { t: 0.6, pose: { shoulderR: 1.3, shoulderL: 1.4, torsoYaw: 0.4 } },
  { t: 1.1, pose: { shoulderR: 2.1, shoulderL: 1.8, elbowR: 0.9, elbowL: 1.1, shoulderAbdR: 0.5, shoulderAbdL: -0.25, torsoYaw: -0.6, torsoPitch: 0.0, hipL: 0.15, hipR: -0.1 } },
]);

// ── 건설 일꾼: 주섬주섬 · 뚝딱 (data/fidget) ──

/** 부드러운 1D 값 노이즈 (-1~1): 정수 칸마다 난수, 사이는 매끄럽게 — 같은 주기로 반복되지 않는다 */
function vnoise(x: number, k: number): number {
  const i = Math.floor(x), f = x - i;
  const a = hash01(i, k) * 2 - 1, b = hash01(i + 1, k) * 2 - 1;
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}
/** 두 겹 노이즈 */
export function noise1(x: number, k: number): number {
  return vnoise(x, k) * 0.68 + vnoise(x * 2.13 + 5.7, k + 101) * 0.32;
}

/** 자세 바탕 (작업 높이별) — 동글동글하게 작은 각도 */
function postureBase(out: Pose, posture: Posture) {
  Object.assign(out, createPose());
  switch (posture) {
    case 'squat':
      out.pelvisY = -0.26; out.hipL = out.hipR = 1.05; out.kneeL = out.kneeR = 1.85; out.hipAbdL = out.hipAbdR = 0.25;
      out.torsoPitch = 0.42; out.headPitch = 0.35;
      out.shoulderL = out.shoulderR = 0.8; out.elbowL = out.elbowR = 0.55; out.shoulderAbdL = out.shoulderAbdR = 0.12;
      break;
    case 'kneel':
      out.pelvisY = -0.3; out.hipL = 1.45; out.kneeL = 1.55; out.hipR = 0.05; out.kneeR = 1.6;
      out.torsoPitch = 0.35; out.headPitch = 0.3;
      out.shoulderL = out.shoulderR = 0.75; out.elbowL = out.elbowR = 0.6; out.shoulderAbdL = out.shoulderAbdR = 0.1;
      break;
    case 'reach':
      out.pelvisY = -0.01; out.hipL = out.hipR = 0.04; out.kneeL = out.kneeR = 0.06;
      out.torsoPitch = -0.1; out.headPitch = -0.5;
      out.shoulderL = out.shoulderR = 1.75; out.elbowL = out.elbowR = 0.85; out.shoulderTwistL = out.shoulderTwistR = 0.25;
      break;
    default: // stand
      out.pelvisY = -0.015; out.hipL = out.hipR = 0.08; out.kneeL = out.kneeR = 0.1;
      out.torsoPitch = 0.14; out.headPitch = 0.22;
      out.shoulderL = out.shoulderR = 0.85; out.elbowL = out.elbowR = 1.3; out.shoulderTwistL = out.shoulderTwistR = 0.35;
  }
}

/** 손을 내린 (쉬는) 팔 — 자세별 */
function restArms(out: Pose, posture: Posture, k: number) {
  const low = posture === 'squat' || posture === 'kneel';
  const sh = low ? 0.55 : 0.15, el = low ? 0.5 : 0.35;
  out.shoulderL += (sh - out.shoulderL) * k; out.shoulderR += (sh - out.shoulderR) * k;
  out.elbowL += (el - out.elbowL) * k; out.elbowR += (el - out.elbowR) * k;
  out.shoulderTwistL *= 1 - k; out.shoulderTwistR *= 1 - k;
}

export interface FidgetIn {
  posture: Posture;
  piece: string;
  /** 조각 안에서 지난 시간·조각 길이 */
  pt: number;
  pdur: number;
  /** 이어지는 시각 (노이즈) */
  time: number;
  seed: number;
  /** 조각마다 다른 난수 (뚝딱 리듬·고개 방향) */
  pseed: number;
  /** 멀면 바운스만 */
  far: boolean;
  /** 망치를 손에 들었나 (draw·holster 중에는 조각이 알아서) */
  mallet: boolean;
}

/** 뚝딱 리듬: 조각 안 시간 t → 팔 드는 정도(0~1)와 지금까지 두드린 횟수 */
export function tapRhythm(t: number, pseed: number): { lift: number; hits: number; strength: number } {
  let at = 0, hits = 0, k = 0;
  while (k < 40) {
    const n = Math.round(span(TAP.count, hash01(pseed, 30 + k)));
    const strength = span(TAP.strength, hash01(pseed, 60 + k));
    for (let i = 0; i < n; i++) {
      const iv = span(TAP.interval, hash01(pseed, 90 + k * 7 + i));
      if (t < at + iv) {
        const p = (t - at) / iv;
        // 들 때는 둥글게, 내릴 때는 톡 (끝에서 닿는다)
        const lift = p < 0.6 ? Math.sin((p / 0.6) * Math.PI * 0.5) : Math.cos(((p - 0.6) / 0.4) * Math.PI * 0.5);
        return { lift: lift * strength, hits, strength };
      }
      at += iv;
      hits++;
    }
    const gap = span(TAP.gap, hash01(pseed, 120 + k));
    if (t < at + gap) return { lift: 0, hits, strength };
    at += gap;
    k++;
  }
  return { lift: 0, hits, strength: 1 };
}

/**
 * 건설 일꾼 한 순간의 자세. 자세 바탕(작업 높이) 위에 조각별 움직임을 노이즈로 얹는다.
 * 반환: 지금까지 두드린 횟수 (렌더가 늘어난 순간 먼지를 튀긴다), 망치를 손에 쥐었나
 */
export function fidgetPose(out: Pose, c: FidgetIn): { hits: number; inHand: boolean } {
  postureBase(out, c.posture);
  const seed = c.seed;
  const hs = span(TRAITS.handSpeed, hash01(seed, 1));
  const size = span(TRAITS.handSize, hash01(seed, 3));
  const bo = span(TRAITS.bounce, hash01(seed, 2));
  const t = c.time;
  const f = c.pdur > 0 ? Math.min(1, c.pt / c.pdur) : 1;
  const low = c.posture === 'squat' || c.posture === 'kneel';
  // 숨쉬기·몸 까딱 (작게, 노이즈)
  const bob = noise1(t * 1.3 * hs, seed + 7);
  out.pelvisY += bob * bo * (low ? 0.5 : 1);
  out.squash = bob * bo * 1.2;
  out.torsoPitch += noise1(t * 0.6, seed + 8) * 0.04;
  out.headYaw += noise1(t * 0.35, seed + 9) * 0.12;
  let hits = 0;
  let inHand = c.mallet;
  if (c.far) {
    if (!c.mallet) restArms(out, c.posture, 0.3);
    return { hits, inHand };
  }
  const sign = hash01(c.pseed, 5) < 0.5 ? -1 : 1;
  const sm = (x: number) => x * x * (3 - 2 * x);
  const env = Math.sin(f * Math.PI); // 조각 가운데서 가장 크게
  switch (c.piece) {
    case 'fiddle': {
      // 두 손이 따로 노는 노이즈 (손 빠르기 성향)
      const r = t * 1.7 * hs;
      out.shoulderL += noise1(r, seed + 11) * 0.16 * size;
      out.elbowL += noise1(r * 1.3, seed + 12) * 0.3 * size;
      out.shoulderR += noise1(r * 1.1, seed + 13) * 0.16 * size;
      out.elbowR += noise1(r * 1.25, seed + 14) * 0.3 * size;
      out.shoulderTwistL += noise1(r * 0.8, seed + 15) * 0.12;
      out.shoulderTwistR += noise1(r * 0.8, seed + 16) * 0.12;
      out.torsoYaw += noise1(r * 0.5, seed + 17) * 0.06;
      out.headPitch += noise1(r * 0.4, seed + 18) * 0.06;
      break;
    }
    case 'tap': {
      // 오른손 망치로 톡톡, 왼손은 두드리는 곳을 받친다
      const tr = tapRhythm(c.pt * hs, c.pseed);
      hits = tr.hits;
      const L = tr.lift;
      out.elbowR += L * 0.75;
      out.shoulderR += L * (c.posture === 'reach' ? 0.25 : 0.18);
      out.shoulderL += 0.08 + noise1(t * 0.7, seed + 19) * 0.04;
      out.elbowL -= 0.15;
      out.shoulderTwistL += 0.1;
      out.headPitch += 0.05 - L * 0.03;
      out.torsoPitch += L * 0.02;
      break;
    }
    case 'pause':
    case 'settle':
      restArms(out, c.posture, c.mallet ? 0.45 : 0.75);
      break;
    case 'tilt':
      restArms(out, c.posture, 0.4);
      out.headRoll = env * FIDGET_TILT * sign;
      out.headPitch -= env * 0.06;
      break;
    case 'look':
      restArms(out, c.posture, 0.6);
      out.headYaw += env * 0.75 * sign;
      out.torsoYaw += env * 0.18 * sign;
      out.headPitch -= env * 0.12;
      break;
    case 'turn':
      restArms(out, c.posture, 0.35);
      out.torsoYaw += env * 0.12 * sign;
      break;
    case 'draw':
    case 'holster': {
      // 오른손이 허리춤으로 갔다가 돌아온다 — 가운데서 망치가 허리 ↔ 손
      const w = env;
      out.shoulderR += (-0.3 - out.shoulderR) * w;
      out.elbowR += (0.85 - out.elbowR) * w;
      out.shoulderAbdR += 0.2 * w;
      out.shoulderTwistR *= 1 - w;
      out.torsoYaw -= 0.15 * w;
      out.headPitch += 0.15 * w;
      inHand = c.piece === 'draw' ? f > 0.5 : f < 0.5;
      break;
    }
    default:
      restArms(out, c.posture, 0.5);
  }
  void sm;
  return { hits, inHand };
}
const FIDGET_TILT = 0.28;

/** 마루에 걸터앉기: 앉은 자리 높이(땅 기준, 사람 크기로 나눈 값)에 골반을 맞추고 손은 무릎에, 고개는 노이즈로 둘러본다 */
export function sitPose(out: Pose, time: number, seed: number, seatLocal: number): Pose {
  Object.assign(out, createPose());
  out.pelvisY = seatLocal + 0.04 - 0.685;
  out.hipL = out.hipR = 1.5;
  out.kneeL = out.kneeR = 1.45 + noise1(time * 0.2, seed + 40) * 0.12;
  out.hipAbdL = out.hipAbdR = 0.14;
  out.torsoPitch = 0.08 + noise1(time * 0.3, seed + 41) * 0.03;
  const breath = Math.sin(time * 1.6);
  out.squash = breath * 0.012;
  out.shoulderL = out.shoulderR = 0.55;
  out.elbowL = out.elbowR = 0.75;
  out.shoulderAbdL = out.shoulderAbdR = 0.15;
  out.headYaw = noise1(time * 0.25, seed + 42) * 0.5;
  out.headPitch = noise1(time * 0.2, seed + 43) * 0.12;
  return out;
}

export type WorkAction = 'hammer' | 'pick' | 'hoe' | 'axe';
export const WORK_CLIPS: Record<WorkAction, Clip> = { hammer: HAMMER, pick: PICK, hoe: HOE, axe: AXE };
/** 동작별로 손에 드는 연장 */
export const WORK_TOOL: Record<WorkAction, ToolKind> = { hammer: 'mallet', pick: 'pick', hoe: 'hoe', axe: 'axe' };

/** 이름 → 클립 (data/fidget ACTIONS의 clip, 갤러리 동작) */
export const CLIPS: Record<string, Clip> = { hammer: HAMMER, pick: PICK, hoe: HOE, axe: AXE };

/** 갤러리에서 고를 수 있는 건설·쉬기 동작 [이름, 표시, 연장] — 'fidget:자세' / 'tap:자세' / 'sit' */
export const BUILD_CLIP_LIST: [string, string, ToolKind | undefined][] = [
  ['fidget:squat', '주섬주섬 (쪼그려, 낮음)', undefined], ['fidget:kneel', '주섬주섬 (한쪽 무릎, 낮음)', undefined],
  ['fidget:stand', '주섬주섬 (서서, 중간)', undefined], ['fidget:reach', '주섬주섬 (올려다보며, 높음)', undefined],
  ['tap:squat', '뚝딱 (쪼그려)', 'handMallet'], ['tap:stand', '뚝딱 (서서)', 'handMallet'], ['tap:reach', '뚝딱 (위쪽)', 'handMallet'],
  ['sit', '마루에 걸터앉기', undefined],
];

/** 손에 드는 연장 (handMallet = 작은 손망치, handMalletBelt = 허리춤에 꽂힌 손망치) */
export type ToolKind = 'mallet' | 'pick' | 'hoe' | 'axe' | 'handMallet' | 'handMalletBelt';
/** 나르는 방식: 지게(남), 머리에 이기·안기(여) — data/carry */
export type { CarryStyle };

/** 나르기: 팔 자세만 덮어쓴다 (다리는 걷기 그대로) */
export function applyCarry(p: Pose, style: CarryStyle, phase: number) {
  const s = Math.sin(phase);
  if (style === 'jige') {
    // 왼손은 밀삐를 잡고, 오른손은 작대기를 짚는다
    p.shoulderL = 0.25;
    p.elbowL = 1.75;
    p.shoulderAbdL = 0.22;
    p.shoulderR = 0.5 + s * 0.12;
    p.elbowR = 0.55;
    p.shoulderAbdR = 0.14;
    p.torsoPitch += 0.16;
  } else if (style === 'head') {
    // 오른손으로 머리 위 함지를 받치고 왼팔은 흔든다
    // (팔을 든 뒤 Z로 기울이므로 바깥으로 벌리려면 음수)
    p.shoulderR = 2.75;
    p.shoulderAbdR = -0.15;
    p.elbowR = 1.25;
    p.shoulderL = -s * 0.3;
    p.torsoPitch = 0.0;
    p.headPitch = 0;
    p.headYaw = 0;
  } else {
    // 앞으로 안아 든다
    p.shoulderL = p.shoulderR = 0.75;
    p.elbowL = p.elbowR = 1.35;
    p.shoulderAbdL = p.shoulderAbdR = 0.2;
    p.shoulderTwistL = p.shoulderTwistR = 0.35;
    p.torsoPitch -= 0.06;
  }
}

const sm = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * 하나씩 싣기 한 주기 (t 0→1): 더미 쪽으로 숙여 집고(0~0.35) → 일어나며 돌아서(~0.65) → 짐 틀에 올린다(~1).
 * 내리기는 t를 거꾸로 돌린다. pileYaw/placeYaw: 더미·짐 틀 쪽으로 몸을 트는 각도, placeLow: 짐 틀이 낮으면(그릇) 1
 */
export function stackPose(out: Pose, t: number, pileYaw: number, placeYaw: number, placeLow = 0): Pose {
  Object.assign(out, createPose());
  // 0 = 집는 자세, 1 = 올리는 자세
  const u = t < 0.35 ? 0 : t < 0.8 ? sm((t - 0.35) / 0.45) : 1;
  const down = t < 0.35 ? sm(Math.min(1, t / 0.2)) : 1 - u;
  out.torsoYaw = mix(pileYaw, placeYaw, u);
  out.torsoPitch = mix(0.12, 0.75, down) + placeLow * u * 0.5;
  out.hipL = out.hipR = 0.55 * down + placeLow * u * 0.3;
  out.kneeL = out.kneeR = 0.85 * down + placeLow * u * 0.5;
  out.pelvisY = -0.1 * down - placeLow * u * 0.06;
  out.headPitch = 0.2 * down;
  const sh = mix(1.05, placeLow ? 0.95 : 1.35, u);
  out.shoulderL = out.shoulderR = sh;
  out.elbowL = out.elbowR = mix(0.35, 0.55, u);
  out.shoulderAbdL = out.shoulderAbdR = 0.12;
  return out;
}

/** 새끼줄 묶기: 짐 틀 쪽으로 몸을 틀고 두 손을 번갈아 돌린다 */
export function tiePose(out: Pose, t: number, yaw: number): Pose {
  Object.assign(out, createPose());
  const w = Math.sin(t * Math.PI * 6);
  out.torsoYaw = yaw;
  out.torsoPitch = 0.3;
  out.hipL = out.hipR = 0.2;
  out.kneeL = out.kneeR = 0.3;
  out.pelvisY = -0.03;
  out.shoulderL = 1.0 + w * 0.25;
  out.shoulderR = 1.0 - w * 0.25;
  out.elbowL = out.elbowR = 0.9;
  out.shoulderTwistL = out.shoulderTwistR = 0.3;
  return out;
}

/** 쪼그려 지게를 지거나 내리기 (k 0→1→0), 머리 짐이면 두 손으로 그릇을 든다 (lift 0 = 땅, 1 = 머리 위) */
export function crouchPose(out: Pose, k: number, style: CarryStyle, lift: number): Pose {
  Object.assign(out, createPose());
  out.hipL = out.hipR = 1.05 * k;
  out.kneeL = out.kneeR = 1.85 * k;
  out.pelvisY = -0.3 * k;
  out.torsoPitch = 0.3 * k + 0.05;
  if (style === 'jige') {
    out.shoulderL = out.shoulderR = 0.25;
    out.elbowL = out.elbowR = 1.75;
    out.shoulderAbdL = out.shoulderAbdR = 0.22;
  } else {
    out.shoulderL = out.shoulderR = mix(0.9, 2.7, lift);
    out.elbowL = out.elbowR = mix(0.4, 1.2, lift);
    out.shoulderAbdL = out.shoulderAbdR = mix(0.15, -0.1, lift);
    out.headPitch = 0;
  }
  return out;
}
