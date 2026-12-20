/**
 * 절차적 애니메이션의 중간 표현: 관절 각도 묶음.
 * 동작 함수는 Pose만 계산하고, 골격(Rig)에 적용하는 건 따로 한다
 * → 같은 동작을 백성·병사·어린이가 함께 쓴다.
 *
 * 각도 단위: 라디안. 부호는 직관적인 방향:
 *  - hip/shoulder: + 앞으로 들기, knee/elbow: + 굽히기
 *  - shoulderAbd/hipAbd: + 몸 바깥쪽으로 벌리기, torsoPitch: + 앞으로 숙이기
 */
export interface Pose {
  /** 골반 높이 오프셋 (m) */
  pelvisY: number;
  /** 몸통 늘었다 줄었다 (+ 늘어남) */
  squash: number;
  torsoPitch: number;
  torsoYaw: number;
  torsoRoll: number;
  headPitch: number;
  headYaw: number;
  /** 고개 갸웃 */
  headRoll: number;
  hipL: number;
  hipR: number;
  hipAbdL: number;
  hipAbdR: number;
  kneeL: number;
  kneeR: number;
  shoulderL: number;
  shoulderR: number;
  shoulderAbdL: number;
  shoulderAbdR: number;
  shoulderTwistL: number;
  shoulderTwistR: number;
  elbowL: number;
  elbowR: number;
}

export function createPose(): Pose {
  return {
    pelvisY: 0, squash: 0,
    torsoPitch: 0, torsoYaw: 0, torsoRoll: 0, headPitch: 0, headYaw: 0, headRoll: 0,
    hipL: 0, hipR: 0, hipAbdL: 0.04, hipAbdR: 0.04, kneeL: 0, kneeR: 0,
    shoulderL: 0, shoulderR: 0, shoulderAbdL: 0.1, shoulderAbdR: 0.1,
    shoulderTwistL: 0, shoulderTwistR: 0, elbowL: 0.12, elbowR: 0.12,
  };
}

export const POSE_KEYS = Object.keys(createPose()) as (keyof Pose)[];

export function copyPose(src: Pose, out: Pose): Pose {
  for (const k of POSE_KEYS) out[k] = src[k];
  return out;
}

export function lerpPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}
