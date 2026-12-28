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
  /** 골반 앞뒤 (m, + 앞) — 찌르며 내딛기·맞고 밀리기 */
  pelvisZ: number;
  /** 몸 전체(골반·다리·몸통) 돌리기 (+ 왼쪽으로) — 창 겨눔처럼 반쯤 옆으로 선 자세 */
  bodyYaw: number;
  // ── 무기 (data/weapons · render/people/weapons) ── 섞기(크로스페이드)도 다른 채널과 똑같이 된다
  /** 주 손이 잡을 자리 (사람 로컬, 발 = 원점) */
  wX: number;
  wY: number;
  wZ: number;
  /** 무기 방향 (밑동 → 끝): yaw 0 = 앞(+Z), pitch π/2 = 위, π 넘으면 뒤로 · roll = 자루 축 비틀기 */
  wYaw: number;
  wPitch: number;
  wRoll: number;
  /** 주 손·보조 손 자리 (밑동에서 m) — 0이면 무기 자세가 없는 것 */
  wMain: number;
  wOff: number;
  /** 활: 시위를 당긴 길이 (m) */
  wDraw: number;
  /** 손이 무기를 쥐는 정도 0~1 (주 손 · 보조 손) */
  gM: number;
  gO: number;
}

export function createPose(): Pose {
  return {
    pelvisY: 0, squash: 0,
    torsoPitch: 0, torsoYaw: 0, torsoRoll: 0, headPitch: 0, headYaw: 0, headRoll: 0,
    hipL: 0, hipR: 0, hipAbdL: 0.04, hipAbdR: 0.04, kneeL: 0, kneeR: 0,
    shoulderL: 0, shoulderR: 0, shoulderAbdL: 0.1, shoulderAbdR: 0.1,
    shoulderTwistL: 0, shoulderTwistR: 0, elbowL: 0.12, elbowR: 0.12,
    pelvisZ: 0, bodyYaw: 0, wX: 0, wY: 0, wZ: 0, wYaw: 0, wPitch: 0, wRoll: 0, wMain: 0, wOff: 0, wDraw: 0, gM: 0, gO: 0,
  };
}

export const POSE_KEYS = Object.keys(createPose()) as (keyof Pose)[];

/** 빈 자세로 되돌린다 (새 자세를 만들지 않고) */
const BLANK = createPose();
export function resetPose(out: Pose): Pose { return copyPose(BLANK, out); }

export function copyPose(src: Pose, out: Pose): Pose {
  for (const k of POSE_KEYS) out[k] = src[k];
  return out;
}

export function lerpPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

/** 무기 채널 */
export const WEAPON_KEYS: (keyof Pose)[] = ['wX', 'wY', 'wZ', 'wYaw', 'wPitch', 'wRoll', 'wMain', 'wOff', 'wDraw', 'gM', 'gO'];
