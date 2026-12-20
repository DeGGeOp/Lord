import type { CarryStyle } from '../../data/carry/types';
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

// ── 건설 현장 동작 (data/buildActions의 clip 이름) ──

/** 숙인 자세 (허리 굽히고 무릎 조금) */
const BEND = { torsoPitch: 0.62, hipL: 0.55, hipR: 0.45, kneeL: 0.35, kneeR: 0.3, pelvisY: -0.06, hipAbdL: 0.12, hipAbdR: 0.12 };
/** 한쪽 무릎 꿇기 (왼발 앞, 오른 무릎 땅) */
const KNEEL = { pelvisY: -0.3, hipL: 1.45, kneeL: 1.55, hipR: 0.05, kneeR: 1.6, torsoPitch: 0.25 };
/** 쪼그려 앉기 (흙·바닥 일에서만 잠깐) */
const SQUAT = { pelvisY: -0.3, hipL: 1.05, hipR: 1.05, kneeL: 1.85, kneeR: 1.85, torsoPitch: 0.45, hipAbdL: 0.25, hipAbdR: 0.25 };

/** 숙여 망치질 (말뚝·기단 다지기) */
export const HAMMER_BEND = defineClip('hammerBend', [
  { t: 0, pose: both({ ...BEND, shoulderR: 1.9, elbowR: 0.9, shoulderAbdR: -0.15 }) },
  { t: 0.4, ease: 'snap', pose: both({ ...BEND, torsoPitch: 0.85, shoulderR: 0.35, elbowR: 0.12, shoulderAbdR: -0.2 }) },
  { t: 0.58, pose: both({ shoulderR: 0.4, elbowR: 0.18 }) },
  { t: 1.0, pose: both({ ...BEND, shoulderR: 1.9, elbowR: 0.9, shoulderAbdR: -0.15 }) },
]);

/** 무릎 꿇고 망치질 (주춧돌 고르기) */
export const HAMMER_KNEEL = defineClip('hammerKneel', [
  { t: 0, pose: { ...KNEEL, shoulderR: 1.8, elbowR: 1.2, shoulderL: 0.7, elbowL: 0.9 } },
  { t: 0.32, ease: 'snap', pose: { ...KNEEL, torsoPitch: 0.42, shoulderR: 0.7, elbowR: 0.25, shoulderL: 0.75, elbowL: 0.9 } },
  { t: 0.5, pose: { shoulderR: 0.75, elbowR: 0.3 } },
  { t: 0.85, pose: { ...KNEEL, shoulderR: 1.8, elbowR: 1.2, shoulderL: 0.7, elbowL: 0.9 } },
]);

/** 톱질 (모탕 위 나무): 왼손은 나무를 누르고 오른팔이 앞뒤로 */
export const SAW = defineClip('saw', [
  { t: 0, pose: { ...BEND, torsoPitch: 0.5, shoulderR: 0.55, elbowR: 1.45, shoulderL: 0.95, elbowL: 0.7, shoulderAbdL: 0.25, torsoYaw: -0.15 } },
  { t: 0.42, pose: { shoulderR: 1.25, elbowR: 0.3, torsoYaw: 0.05 } },
  { t: 0.84, pose: { shoulderR: 0.55, elbowR: 1.45, torsoYaw: -0.15 } },
]);

/** 자귀질: 두 손으로 짧게 내리찍으며 나무를 깎는다 */
export const ADZE = defineClip('adze', [
  { t: 0, pose: both({ ...BEND, torsoPitch: 0.55, shoulderR: 1.55, elbowR: 0.85, hipAbdL: 0.28, hipAbdR: 0.28 }) },
  { t: 0.3, ease: 'snap', pose: both({ torsoPitch: 0.72, shoulderR: 0.55, elbowR: 0.3 }) },
  { t: 0.45, pose: both({ shoulderR: 0.6, elbowR: 0.35 }) },
  { t: 0.9, pose: both({ torsoPitch: 0.55, shoulderR: 1.55, elbowR: 0.85 }) },
]);

/** 기둥 밀어 세우기: 두 팔을 앞 위로 뻗어 밀고, 한 발을 뒤로 버틴다 (기둥이 일어서는 동안) */
export const PUSH_UP = defineClip('pushUp', [
  { t: 0, pose: { shoulderL: 1.9, shoulderR: 1.9, elbowL: 0.9, elbowR: 0.9, torsoPitch: 0.35, hipL: 0.45, kneeL: 0.45, hipR: -0.35, kneeR: 0.12, pelvisY: -0.05 } },
  { t: 0.7, pose: { shoulderL: 2.35, shoulderR: 2.35, elbowL: 0.3, elbowR: 0.3, torsoPitch: 0.22, hipL: 0.35, kneeL: 0.3, hipR: -0.4, kneeR: 0.05 } },
  { t: 1.0, pose: { shoulderL: 2.45, shoulderR: 2.45, elbowL: 0.2, elbowR: 0.2, torsoPitch: 0.15 } },
  { t: 1.4, pose: { shoulderL: 1.9, shoulderR: 1.9, elbowL: 0.9, elbowR: 0.9, torsoPitch: 0.35, hipL: 0.45, kneeL: 0.45, hipR: -0.35, kneeR: 0.12 } },
]);

/** 흙 이기기: 괭이로 짧게 찍어 몸 쪽으로 당긴다 */
export const MIX_MUD = defineClip('mixMud', [
  { t: 0, pose: both({ ...BEND, torsoPitch: 0.3, shoulderR: 1.35, elbowR: 0.6 }) },
  { t: 0.35, ease: 'snap', pose: both({ torsoPitch: 0.5, shoulderR: 0.7, elbowR: 0.25 }) },
  { t: 0.75, pose: both({ torsoPitch: 0.42, shoulderR: 0.4, elbowR: 1.0 }) },
  { t: 1.05, pose: both({ torsoPitch: 0.3, shoulderR: 1.35, elbowR: 0.6 }) },
]);

/** 손으로 흙 바르기: 왼손에 흙덩이, 오른손으로 벽을 쓸어 바른다 */
export const PLASTER = defineClip('plaster', [
  { t: 0, pose: { torsoPitch: 0.18, shoulderR: 1.15, elbowR: 0.45, shoulderAbdR: 0.35, shoulderL: 0.55, elbowL: 1.45, kneeL: 0.08, kneeR: 0.08 } },
  { t: 0.55, pose: { shoulderR: 1.55, elbowR: 0.25, shoulderAbdR: -0.35, torsoYaw: 0.12 } },
  { t: 0.9, pose: { shoulderR: 1.0, elbowR: 0.5, shoulderAbdR: 0.1, torsoYaw: 0 } },
  { t: 1.4, pose: { shoulderR: 1.15, elbowR: 0.45, shoulderAbdR: 0.35 } },
]);

/** 새끼 꼬기: 무릎 꿇고 두 손바닥을 비빈다 */
export const TWIST_ROPE = defineClip('twistRope', [
  { t: 0, pose: { ...KNEEL, torsoPitch: 0.35, shoulderL: 0.85, shoulderR: 0.85, elbowL: 1.35, elbowR: 1.35, shoulderTwistL: 0.3, shoulderTwistR: -0.1 } },
  { t: 0.35, pose: { shoulderTwistL: -0.1, shoulderTwistR: 0.3, shoulderL: 0.95, shoulderR: 0.75 } },
  { t: 0.7, pose: { shoulderTwistL: 0.3, shoulderTwistR: -0.1, shoulderL: 0.85, shoulderR: 0.85 } },
]);

/** 이엉 엮기: 무릎 꿇고 숙여 짚을 번갈아 끌어올린다 */
export const WEAVE = defineClip('weave', [
  { t: 0, pose: { ...KNEEL, torsoPitch: 0.55, shoulderL: 0.55, shoulderR: 0.95, elbowL: 0.7, elbowR: 0.9 } },
  { t: 0.6, pose: { shoulderL: 0.95, shoulderR: 0.55, elbowL: 0.9, elbowR: 0.7 } },
  { t: 1.2, pose: { shoulderL: 0.55, shoulderR: 0.95, elbowL: 0.7, elbowR: 0.9 } },
]);

/** 쪼그려 바닥 일 (흙 다지기·바닥 고르기 — 잠깐만) */
export const SQUAT_WORK = defineClip('squatWork', [
  { t: 0, pose: { ...SQUAT, shoulderR: 0.85, elbowR: 0.45, shoulderL: 0.4, elbowL: 0.9 } },
  { t: 0.4, pose: { shoulderR: 0.5, elbowR: 0.3 } },
  { t: 0.8, pose: { shoulderR: 0.85, elbowR: 0.45 } },
]);

/** 비계 위 작업: 머리 위 부재를 올려다보며 망치질 */
export const REACH_UP = defineClip('reachUp', [
  { t: 0, pose: { headPitch: -0.45, torsoPitch: -0.12, shoulderR: 2.95, elbowR: 1.35, shoulderL: 2.5, elbowL: 0.35, kneeL: 0.06, kneeR: 0.06 } },
  { t: 0.35, ease: 'snap', pose: { shoulderR: 2.45, elbowR: 0.35 } },
  { t: 0.5, pose: { shoulderR: 2.5, elbowR: 0.45 } },
  { t: 0.9, pose: { shoulderR: 2.95, elbowR: 1.35 } },
]);

/** 쉬기: 허리 펴기 (두 팔을 머리 위로) */
export const STRETCH = defineClip('stretch', [
  { t: 0, pose: { shoulderL: 0.1, shoulderR: 0.1, elbowL: 0.2, elbowR: 0.2, torsoPitch: 0.03 } },
  { t: 0.7, pose: { shoulderL: 2.9, shoulderR: 2.9, elbowL: 0.25, elbowR: 0.25, torsoPitch: -0.25, headPitch: -0.3, shoulderAbdL: 0.2, shoulderAbdR: 0.2 } },
  { t: 1.5, pose: { torsoPitch: -0.28 } },
  { t: 2.2, pose: { shoulderL: 0.1, shoulderR: 0.1, elbowL: 0.2, elbowR: 0.2, torsoPitch: 0.03, headPitch: 0, shoulderAbdL: 0.1, shoulderAbdR: 0.1 } },
]);

/** 쉬기: 이마 땀 닦기 */
export const WIPE_BROW = defineClip('wipeBrow', [
  { t: 0, pose: { shoulderR: 0.1, elbowR: 0.2, shoulderAbdR: 0.1, headPitch: 0 } },
  { t: 0.5, pose: { shoulderR: 2.1, elbowR: 2.2, shoulderAbdR: -0.15, shoulderTwistR: 0.4, headPitch: -0.12 } },
  { t: 1.1, pose: { shoulderAbdR: 0.35, shoulderTwistR: -0.2 } },
  { t: 1.8, pose: { shoulderR: 0.1, elbowR: 0.2, shoulderAbdR: 0.1, shoulderTwistR: 0, headPitch: 0 } },
]);

/** 쉬기: 둘러보기 (뒷짐) */
export const LOOK_AROUND = defineClip('lookAround', [
  { t: 0, pose: { headYaw: 0, torsoYaw: 0, shoulderL: -0.35, shoulderR: -0.35, elbowL: 1.2, elbowR: 1.2 } },
  { t: 0.9, pose: { headYaw: 0.85, torsoYaw: 0.25 } },
  { t: 1.8, pose: { headYaw: -0.8, torsoYaw: -0.25 } },
  { t: 2.7, pose: { headYaw: 0, torsoYaw: 0 } },
]);

/** 마무리: 망치로 두 번 톡톡 */
export const TAP_TWICE = defineClip('tapTwice', [
  { t: 0, pose: both({ shoulderR: 1.8, elbowR: 1.0, torsoPitch: 0.1 }) },
  { t: 0.22, ease: 'snap', pose: both({ shoulderR: 1.15, elbowR: 0.4, torsoPitch: 0.2 }) },
  { t: 0.45, pose: both({ shoulderR: 1.75, elbowR: 0.95 }) },
  { t: 0.67, ease: 'snap', pose: both({ shoulderR: 1.15, elbowR: 0.4 }) },
  { t: 1.25, pose: both({ shoulderR: 1.8, elbowR: 1.0, torsoPitch: 0.1 }) },
]);

/** 마무리: 두 손으로 밀어 넣기 */
export const PUSH_IN = defineClip('pushIn', [
  { t: 0, pose: { shoulderL: 1.35, shoulderR: 1.35, elbowL: 1.3, elbowR: 1.3, torsoPitch: 0.1, hipL: 0.2, kneeL: 0.25 } },
  { t: 0.45, ease: 'snap', pose: { shoulderL: 1.5, shoulderR: 1.5, elbowL: 0.2, elbowR: 0.2, torsoPitch: 0.3, hipL: 0.35, kneeL: 0.35, hipR: -0.25 } },
  { t: 0.75, pose: { elbowL: 0.25, elbowR: 0.25 } },
  { t: 1.15, pose: { shoulderL: 1.35, shoulderR: 1.35, elbowL: 1.3, elbowR: 1.3, torsoPitch: 0.1, hipL: 0.2, kneeL: 0.25, hipR: 0 } },
]);

/** 마당 쓸기: 숙여 빗자루를 좌우로 */
export const SWEEP = defineClip('sweep', [
  { t: 0, pose: both({ ...BEND, torsoPitch: 0.42, shoulderR: 0.75, elbowR: 0.45, torsoYaw: -0.35 }) },
  { t: 0.6, pose: both({ torsoYaw: 0.35, shoulderR: 0.65 }) },
  { t: 1.2, pose: both({ torsoYaw: -0.35, shoulderR: 0.75 }) },
]);

/** 사다리 오르내리기: 팔다리를 번갈아 */
export const CLIMB = defineClip('climb', [
  { t: 0, pose: { torsoPitch: 0.12, shoulderL: 2.75, shoulderR: 2.1, elbowL: 0.5, elbowR: 1.0, hipL: 1.05, kneeL: 1.45, hipR: 0.35, kneeR: 0.4 } },
  { t: 0.5, pose: { shoulderL: 2.1, shoulderR: 2.75, elbowL: 1.0, elbowR: 0.5, hipL: 0.35, kneeL: 0.4, hipR: 1.05, kneeR: 1.45 } },
  { t: 1.0, pose: { shoulderL: 2.75, shoulderR: 2.1, elbowL: 0.5, elbowR: 1.0, hipL: 1.05, kneeL: 1.45, hipR: 0.35, kneeR: 0.4 } },
]);

export type WorkAction = 'hammer' | 'pick' | 'hoe' | 'axe';
export const WORK_CLIPS: Record<WorkAction, Clip> = { hammer: HAMMER, pick: PICK, hoe: HOE, axe: AXE };
/** 동작별로 손에 드는 연장 */
export const WORK_TOOL: Record<WorkAction, ToolKind> = { hammer: 'mallet', pick: 'pick', hoe: 'hoe', axe: 'axe' };

/** 이름 → 클립 (data/buildActions의 clip, 갤러리 동작) */
export const CLIPS: Record<string, Clip> = {
  hammer: HAMMER, pick: PICK, hoe: HOE, axe: AXE,
  hammerBend: HAMMER_BEND, hammerKneel: HAMMER_KNEEL, saw: SAW, adze: ADZE, pushUp: PUSH_UP, mixMud: MIX_MUD,
  plaster: PLASTER, twistRope: TWIST_ROPE, weave: WEAVE, squatWork: SQUAT_WORK, reachUp: REACH_UP,
  stretch: STRETCH, wipeBrow: WIPE_BROW, lookAround: LOOK_AROUND, tapTwice: TAP_TWICE, pushIn: PUSH_IN,
  sweep: SWEEP, climb: CLIMB,
};

/** 갤러리에서 고를 수 있는 건설 동작 [클립, 이름, 연장] */
export const BUILD_CLIP_LIST: [string, string, ToolKind | undefined][] = [
  ['hammerBend', '숙여 망치질', 'mallet'], ['hammerKneel', '무릎 꿇고 망치질', 'mallet'], ['saw', '톱질', 'saw'], ['adze', '자귀질', 'adze'],
  ['pushUp', '기둥 밀어 세우기', undefined], ['mixMud', '흙 이기기', 'hoe'], ['plaster', '흙 바르기', undefined],
  ['twistRope', '새끼 꼬기', undefined], ['weave', '이엉 엮기', undefined], ['squatWork', '쪼그려 바닥 일', undefined],
  ['reachUp', '비계 위 작업', 'mallet'], ['climb', '사다리 오르기', undefined], ['stretch', '허리 펴기', undefined],
  ['wipeBrow', '이마 닦기', undefined], ['lookAround', '둘러보기', undefined], ['tapTwice', '두 번 두드리기', 'mallet'],
  ['pushIn', '밀어 넣기', undefined], ['sweep', '마당 쓸기', 'broom'],
];

export type ToolKind = 'mallet' | 'pick' | 'hoe' | 'axe' | 'saw' | 'adze' | 'broom';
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
