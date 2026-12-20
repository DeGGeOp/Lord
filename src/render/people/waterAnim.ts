import type { WaterPhase } from '../../entities/Unit';
import { WATER } from '../../data/water';
import { crouchPose, idlePose, noise1, walkPose } from './anim';
import { createPose, type Pose } from './Pose';

/**
 * 물 긷기 자세 (Pose만 계산 — 그릇 그리기는 waterGear). 동작 순서는 systems/WaterSystem.
 * 걸음은 걷기 자세를 바탕으로 팔만 바꾸고, 물을 담았으면 보폭을 좁히고 상체 흔들림을 줄인다.
 */

const sm = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export type Hold = 'none' | 'hand' | 'head' | 'yoke';

/** 그릇을 든 팔 (걷기·서기 위에 덮는다) */
export function holdArms(p: Pose, hold: Hold, phase: number) {
  const s = Math.sin(phase);
  if (hold === 'hand') {
    // 오른손에 양동이 손잡이: 팔은 거의 곧게 내리고 몸에서 조금 벌린다, 몸은 반대로 살짝 기운다, 왼팔은 흔든다
    p.shoulderR = 0.05 + s * 0.05; p.shoulderAbdR = 0.22; p.elbowR = 0.12; p.shoulderTwistR = 0;
    p.torsoRoll -= 0.06;
  } else if (hold === 'head') {
    // 왼손을 올려 머리 위 동이를 잡는다, 오른팔은 작게 흔든다
    p.shoulderL = 2.75; p.shoulderAbdL = -0.12; p.elbowL = 1.3;
    p.shoulderR = -s * 0.22; p.elbowR = 0.3;
    p.headPitch = 0; p.headYaw *= 0.3; p.headRoll = 0;
  } else if (hold === 'yoke') {
    // 물지게: 두 손으로 양쪽 줄을 잡는다
    p.shoulderL = p.shoulderR = 0.32; p.shoulderAbdL = p.shoulderAbdR = 0.42; p.elbowL = p.elbowR = 1.45;
    p.torsoPitch += 0.06;
  }
}

/** 걷기 (full = 물을 담았다: 보폭 좁게, 상체 흔들림 줄여 조심스럽게) */
export function waterWalkPose(p: Pose, phase: number, stride: number, hold: Hold, full: boolean) {
  walkPose(p, phase, full ? stride * 0.72 : stride);
  if (full) { p.torsoYaw *= 0.35; p.pelvisY *= 0.5; p.squash *= 0.5; p.torsoPitch = 0.02; }
  holdArms(p, hold, phase);
}

/** 차례 기다리기: 서서 고개를 돌려 이야기하는 듯 (노이즈) */
export function queuePose(p: Pose, time: number, seed: number, hold: Hold) {
  idlePose(p, time);
  const C = WATER.chat;
  p.headYaw = noise1(time * C.speed, seed * 3.1) * C.yaw;
  p.torsoYaw = p.headYaw * 0.25;
  p.headPitch += noise1(time * 0.5, seed * 7.7) * 0.06;
  // 가끔 손짓
  const gest = Math.max(0, noise1(time * 0.3, seed * 1.3) - 0.35) * 1.6;
  if (hold !== 'hand') { p.shoulderR = 0.2 + gest * 0.6; p.elbowR = 0.3 + gest * 1.1; }
  holdArms(p, hold, 0);
}

/** 손 번갈아 줄 당기기: 줄이 올라온 비율 (0~1) — 한 손에 한 번씩 계단처럼 오른다 */
export function pullProgress(f: number, dur: number): number {
  const strokes = Math.max(2, Math.round(dur / WATER.pullStroke));
  const x = f * strokes, k = Math.floor(x), fr = x - k;
  return Math.min(1, (k + sm(fr * 1.4)) / strokes);
}

/**
 * 우물·물독 앞 동작. f = 단계 진행 0~1, t = 진행 시각(초), dur = 단계 길이.
 * jige = 물지게 (남자) — 그릇을 내리고 이는 자세가 다르다.
 */
export function waterActPose(p: Pose, ph: WaterPhase, f: number, t: number, dur: number, seed: number, jige: boolean, head = true) {
  Object.assign(p, createPose());
  const sty = jige ? 'jige' : 'head';
  switch (ph) {
    case 'take': case 'set': case 'put':
      crouchPose(p, Math.sin(Math.PI * f), sty, 0);
      if (!jige) { p.shoulderL = p.shoulderR = mix(0.4, 0.9, Math.sin(Math.PI * f)); p.elbowL = p.elbowR = 0.5; }
      break;
    case 'throw': {
      // 숙여 테두리 두레박을 집고(0~0.45) → 들어(~0.7) → 우물 가운데로 내던진다
      const a = sm(f / 0.45), b = sm((f - 0.45) / 0.3), c = sm((f - 0.75) / 0.25);
      p.torsoPitch = mix(0.05, 0.5, a) - 0.25 * b + 0.12 * c;
      p.hipL = p.hipR = 0.25 * a - 0.15 * b;
      p.kneeL = p.kneeR = 0.3 * a - 0.2 * b;
      p.shoulderL = p.shoulderR = mix(0.3, 1.05, a) + 0.45 * b - 0.3 * c;
      p.elbowL = p.elbowR = mix(0.3, 0.45, a) + 0.4 * b - 0.35 * c;
      p.shoulderAbdL = p.shoulderAbdR = 0.12;
      break;
    }
    case 'lower': {
      // 줄을 손으로 흘려 내린다 (가슴 앞, 손이 조금씩 앞뒤로)
      const w = Math.sin(t * 5.5 + seed);
      p.torsoPitch = 0.28;
      p.hipL = p.hipR = 0.1; p.kneeL = p.kneeR = 0.12;
      p.shoulderL = 1.0 + w * 0.08; p.shoulderR = 0.85 - w * 0.08;
      p.elbowL = p.elbowR = 1.0;
      p.shoulderAbdL = p.shoulderAbdR = 0.05;
      p.headPitch = 0.35;
      break;
    }
    case 'pull': {
      // 손을 번갈아: 한 손이 위로 뻗어 잡을 때 다른 손은 당겨 내린다
      const strokes = Math.max(2, Math.round(dur / WATER.pullStroke));
      const ph2 = f * strokes * Math.PI;
      const s = Math.sin(ph2);
      p.torsoPitch = 0.12 - Math.abs(s) * 0.08;
      p.hipL = p.hipR = 0.08; p.kneeL = p.kneeR = 0.14 + Math.abs(s) * 0.06;
      p.shoulderL = 1.45 + s * 0.75; p.shoulderR = 1.45 - s * 0.75;
      p.elbowL = 0.85 - s * 0.45; p.elbowR = 0.85 + s * 0.45;
      p.shoulderAbdL = p.shoulderAbdR = 0.04;
      p.torsoYaw = s * 0.06;
      p.headPitch = 0.2;
      break;
    }
    case 'pour': {
      // 두레박을 두 손으로 들어 받침돌 위 그릇에 기울여 붓는다
      p.torsoPitch = 0.55; p.torsoYaw = -0.25;
      p.hipL = p.hipR = 0.35; p.kneeL = p.kneeR = 0.45; p.pelvisY = -0.06;
      p.shoulderL = p.shoulderR = 0.95; p.elbowL = p.elbowR = 0.55;
      p.shoulderAbdL = 0.1; p.shoulderAbdR = 0.2;
      p.headPitch = 0.3;
      break;
    }
    case 'hang':
      p.torsoPitch = mix(0.4, 0.1, sm(f)); p.hipL = p.hipR = 0.2; p.kneeL = p.kneeR = 0.2;
      p.shoulderL = p.shoulderR = mix(1.0, 0.2, sm((f - 0.5) * 2)); p.elbowL = p.elbowR = 0.4;
      break;
    case 'lift': {
      // 앉아(0~0.3) 똬리를 얹고 → 동이를 들어 머리에 이며 일어선다 / 물지게는 어깨에 메고 일어선다
      const up = sm((f - 0.3) / 0.7);
      crouchPose(p, 1 - up * 0.95, sty, up);
      if (!jige && !head) {
        // 손잡이를 잡고 들며 일어선다
        crouchPose(p, 1 - up, 'jige', 0);
        p.shoulderR = mix(0.55, 0.05, up); p.elbowR = mix(0.3, 0.12, up); p.shoulderAbdR = 0.22;
        p.torsoRoll -= 0.06 * up;
        break;
      }
      if (!jige && f < 0.3) { p.shoulderL = mix(0.6, 2.6, sm(f / 0.15)); p.elbowL = 1.3; }
      if (!jige && up > 0.9) { p.shoulderR = mix(2.7, 0.1, sm((up - 0.9) * 10)); p.elbowR = mix(1.2, 0.3, sm((up - 0.9) * 10)); }
      break;
    }
    case 'jar': {
      // 물독 앞: (동이) 머리에서 내려 두 손으로 기울여 붓는다 / (물지게) 물통을 내려 차례로 붓는다
      const down = sm(f / 0.3);
      p.torsoPitch = mix(0.05, 0.5, down); p.hipL = p.hipR = 0.3 * down; p.kneeL = p.kneeR = 0.4 * down; p.pelvisY = -0.06 * down;
      if (jige) { p.shoulderL = p.shoulderR = mix(0.32, 0.9, down); p.elbowL = p.elbowR = mix(1.45, 0.6, down); }
      else if (head) { p.shoulderL = p.shoulderR = mix(2.7, 0.95, down); p.elbowL = p.elbowR = mix(1.25, 0.6, down); }
      else { p.shoulderL = p.shoulderR = mix(0.05, 0.95, down); p.elbowL = p.elbowR = mix(0.12, 0.6, down); }
      break;
    }
    default:
      idlePose(p, t);
  }
  return p;
}
