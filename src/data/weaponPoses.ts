import type { GripPose, PoseSetId } from './weapons';

/**
 * 무기 자세 묶음 (창·한 손·두 손·활). 근거: docs/reference/spear.md
 * 좌표는 사람 로컬 (발 = 원점, 앞 +Z, 왼쪽 +X, 키 1.6m 기준 m).
 *  hand: 주 손 자리 · yaw/pitch: 무기 방향 (yaw 0 = 앞, pitch π/2 = 위, π/2보다 크면 뒤로 누움) · roll: 자루 비틀기
 *  grip: 손잡이 자리를 data/weapons의 어느 자세 값으로 (main/off로 덮어쓸 수 있다) · gO: 보조 손을 쥐나 (0~1)
 *  draw: 활 시위 자리 (줌통에서 뒤로 m) · body: 몸 자세 (render/people/Pose 채널 이름)
 * 찌르기·베기는 [감기(wind) → 뻗기(hit)] 짝을 여러 개 두고 사람·차례마다 고른다 (가운데·위·아래).
 * 걸어 막기(parry)는 차례대로 [걸기 → 누르기 → 반격].
 */
export interface WKey {
  hand: [number, number, number];
  yaw: number;
  pitch: number;
  roll?: number;
  draw?: number;
  grip: GripPose;
  main?: number;
  off?: number;
  gO?: number;
  body?: Record<string, number>;
}

/**
 * 두 손 장병기 팔 설정 (창 묶음 공통 — 당파·왜구 창·앞으로 더할 창병이 함께 쓴다).
 * 뒷손(주 손) 자리는 몸통 바깥으로 밀어내고, 자루 선도 몸통과 띄운다. 앞손은 자루 위에서 팔을 거의 편 자리를 찾는다.
 * 앞손이 자루에 닿지 않으면 허리를 더 옆으로 돌린다 (왼 어깨가 자루 쪽으로 다가온다).
 */
export interface ArmRig {
  /** 팔꿈치가 향할 쪽 (몸통 좌표: +X 왼쪽, +Y 위, +Z 앞 · 오른팔 기준, 왼팔은 x를 뒤집는다) · 굽힘 범위 (rad) */
  main: { pole: [number, number, number]; elbowMin: number; elbowMax: number };
  off: { pole: [number, number, number]; elbowMin: number; elbowMax: number };
  /** 몸통 겉면에서 띄울 거리 (m): 뒷손 중심 · 자루 축 */
  handClear: number;
  shaftClear: number;
  /** 앞손: 팔 길이의 이 비율까지 뻗은 자리 · 두 손 사이 (m) 최소·최대 */
  frontReach: number;
  sepMin: number;
  sepMax: number;
  /** 앞손이 닿지 않을 때 허리를 더 돌리는 한 걸음 · 최대 (rad) */
  turnStep: number;
  turnMax: number;
}

export interface PoseSetDef {
  /** 두 손 장병기 팔 설정 (없으면 예전 IK) */
  arms?: ArmRig;
  attention: WKey;
  carry: WKey;
  ready: WKey;
  strikes: { name: string; wind: WKey; hit: WKey }[];
  parry: WKey[];
  recoil: WKey;
  fall: WKey;
  flee: WKey;
  /** 찌르기 시간 비율: 감기 끝 (뻗기 끝 = 판정 시각, CombatSystem windup과 같다) · 뻗은 채 머무름 */
  windAt: number;
  hold: number;
  /** 사람마다 빠르기 흔들림 (±) · 대기 흔들림 크기 */
  speedJitter: number;
  idleNoise: number;
  /** 사기가 꺾였을 때 두리번·떨림 (DeGGeOp shake 동작에서) */
  waver: { look: number; shake: number; lean: number };
}

const UP = Math.PI / 2;
/** 창 겨눔 다리: 반쯤 돌아선 몸, 왼발 앞 · 무릎을 굽힌다 */
const SPEAR_STANCE = { bodyYaw: -0.45, torsoYaw: -0.6, torsoPitch: 0.08, pelvisY: -0.07, hipL: 0.42, kneeL: 0.45, hipR: -0.28, kneeR: 0.3, headYaw: 0.9, hipAbdL: 0.08, hipAbdR: 0.1 };
/** 찌른 끝: 뒷발로 밀고 앞발을 내딛어 골반이 앞으로 — 몸은 반쯤 돌아선 채 (뒷손이 허리 옆에서 앞으로 밀려 나간다) */
const SPEAR_LUNGE = { bodyYaw: -0.45, torsoYaw: -0.65, torsoPitch: 0.2, pelvisZ: 0.12, pelvisY: -0.11, hipL: 0.72, kneeL: 0.62, hipR: -0.48, kneeR: 0.1, headYaw: 0.9, hipAbdL: 0.08, hipAbdR: 0.1 };
const ONE_STANCE = { torsoYaw: -0.3, pelvisY: -0.05, hipL: 0.3, kneeL: 0.35, hipR: -0.2, kneeR: 0.25, headYaw: 0.25, shoulderL: 0.7, elbowL: 1.3, shoulderAbdL: 0.15 };
const TWO_STANCE = { torsoYaw: -0.12, pelvisY: -0.06, hipR: 0.35, kneeR: 0.4, hipL: -0.2, kneeL: 0.3, headYaw: 0.1, hipAbdL: 0.08, hipAbdR: 0.08 };
const BOW_STANCE = { torsoYaw: -0.9, headYaw: 0.85, pelvisY: -0.03, hipL: 0.15, hipR: -0.15, hipAbdL: 0.14, hipAbdR: 0.14 };
const HIT_BACK = { torsoPitch: -0.32, pelvisZ: -0.1, headPitch: -0.25, kneeR: 0.35 };

export const POSE_SETS: Record<PoseSetId, PoseSetDef> = {
  /** 창 (당파·창): 차렷은 오른쪽에 세워 물미를 오른발 옆 땅에, 행진은 오른 어깨에 메고(날이 뒤 위로) */
  spear: {
    // 뒷손은 오른 허리 옆 (몸통 바깥), 팔꿈치는 뒤아래로. 앞손은 앞으로 뻗어 자루 앞쪽을 쥔다 (자리는 IK가 자루 위에서 찾는다)
    arms: {
      main: { pole: [-1.1, -1, -0.5], elbowMin: 0.2, elbowMax: 2.3 },
      off: { pole: [-0.7, -1, -0.15], elbowMin: 0.05, elbowMax: 1.7 },
      handClear: 0.045, shaftClear: 0.035,
      frontReach: 0.93, sepMin: 0.15, sepMax: 0.8,
      turnStep: 0.06, turnMax: 0.42,
    },
    attention: { hand: [-0.31, 0.86, 0.1], yaw: 0, pitch: UP, grip: 'attention' },
    carry: { hand: [-0.29, 1.0, 0.2], yaw: 0, pitch: 2.55, grip: 'carry' },
    ready: { hand: [-0.31, 0.72, -0.12], yaw: 0, pitch: 0.2, grip: 'ready', gO: 1, body: SPEAR_STANCE },
    strikes: [
      { name: '가운데 찌르기', wind: { hand: [-0.32, 0.71, -0.22], yaw: 0, pitch: 0.17, grip: 'ready', gO: 1, body: { ...SPEAR_STANCE, torsoYaw: -0.65 } },
        hit: { hand: [-0.3, 0.8, 0.27], yaw: 0, pitch: 0.14, grip: 'thrust', gO: 1, body: SPEAR_LUNGE } },
      { name: '위 찌르기', wind: { hand: [-0.32, 0.69, -0.22], yaw: 0, pitch: 0.3, grip: 'ready', gO: 1, body: { ...SPEAR_STANCE, torsoYaw: -0.65 } },
        hit: { hand: [-0.3, 0.86, 0.25], yaw: 0, pitch: 0.32, grip: 'thrust', gO: 1, body: { ...SPEAR_LUNGE, torsoPitch: 0.12, headPitch: -0.15 } } },
      { name: '아래 찌르기', wind: { hand: [-0.32, 0.74, -0.22], yaw: 0, pitch: 0.08, grip: 'ready', gO: 1, body: { ...SPEAR_STANCE, torsoYaw: -0.65 } },
        hit: { hand: [-0.3, 0.72, 0.27], yaw: 0, pitch: -0.08, grip: 'thrust', gO: 1, body: { ...SPEAR_LUNGE, torsoPitch: 0.3, pelvisY: -0.15, kneeL: 0.75, headPitch: 0.15 } } },
    ],
    parry: [
      // 곁날로 상대 무기를 걸어 (자루를 비틀며 끝을 옆으로) → 아래로 누르고 → 바로 찌른다
      { hand: [-0.31, 0.78, -0.08], yaw: 0.35, pitch: 0.3, roll: 0.9, grip: 'ready', gO: 1, body: { ...SPEAR_STANCE, torsoYaw: -0.5, pelvisZ: -0.06 } },
      { hand: [-0.31, 0.7, -0.04], yaw: 0.25, pitch: -0.06, roll: 0.9, grip: 'ready', gO: 1, body: { ...SPEAR_STANCE, torsoPitch: 0.16, pelvisY: -0.1 } },
      { hand: [-0.3, 0.79, 0.2], yaw: 0, pitch: 0.14, grip: 'thrust', gO: 1, body: { ...SPEAR_LUNGE, pelvisZ: 0.08, hipL: 0.6 } },
    ],
    recoil: { hand: [-0.32, 0.76, -0.2], yaw: 0, pitch: 0.3, grip: 'ready', gO: 1, body: { ...SPEAR_STANCE, ...HIT_BACK, torsoYaw: -0.6, hipL: 0.2, kneeL: 0.3 } },
    fall: { hand: [-0.5, 0.02, 0.25], yaw: 0.15, pitch: 1.42, grip: 'attention', main: 0, gO: 0 },
    flee: { hand: [-0.32, 0.8, 0.05], yaw: 0, pitch: 0.2, grip: 'flee' },
    windAt: 0.6, hold: 0.08, speedJitter: 0.08, idleNoise: 1,
    waver: { look: 0.7, shake: 0.05, lean: -0.08 },
  },
  /** 한 손 (몽둥이·낫): 들어 올렸다가 비스듬히 내려친다, 막기는 머리 위로 가로 */
  oneHand: {
    attention: { hand: [-0.3, 0.72, 0.06], yaw: 0, pitch: -1.15, grip: 'attention' },
    carry: { hand: [-0.26, 1.02, 0.16], yaw: 0, pitch: 2.3, grip: 'carry' },
    ready: { hand: [-0.22, 1.08, 0.3], yaw: 0.1, pitch: 1.1, grip: 'ready', body: ONE_STANCE },
    strikes: [
      { name: '내려치기', wind: { hand: [-0.14, 1.42, -0.04], yaw: -0.3, pitch: 2.3, grip: 'ready', body: { ...ONE_STANCE, torsoYaw: -0.55, torsoPitch: -0.08 } },
        hit: { hand: [-0.02, 0.95, 0.45], yaw: 0.45, pitch: -0.25, grip: 'thrust', body: { ...ONE_STANCE, torsoYaw: 0.25, torsoPitch: 0.25, pelvisZ: 0.08, hipL: 0.55, kneeL: 0.5, hipR: -0.35, kneeR: 0.12 } } },
      { name: '옆으로 후리기', wind: { hand: [-0.33, 1.12, -0.05], yaw: -1.8, pitch: 0.3, grip: 'ready', body: { ...ONE_STANCE, torsoYaw: -0.7 } },
        hit: { hand: [0.05, 1.05, 0.4], yaw: 0.9, pitch: 0.2, grip: 'thrust', body: { ...ONE_STANCE, torsoYaw: 0.35, torsoPitch: 0.12, pelvisZ: 0.06, hipL: 0.45 } } },
    ],
    parry: [
      { hand: [-0.22, 1.36, 0.25], yaw: 1.35, pitch: 0.25, grip: 'ready', body: { ...ONE_STANCE, torsoPitch: -0.1, pelvisZ: -0.05, shoulderL: 1.4, elbowL: 0.9 } },
      { hand: [-0.2, 1.3, 0.27], yaw: 1.2, pitch: 0.15, grip: 'ready', body: { ...ONE_STANCE, torsoPitch: -0.05, shoulderL: 1.3, elbowL: 1.0 } },
      { hand: [-0.04, 0.98, 0.42], yaw: 0.45, pitch: -0.15, grip: 'thrust', body: { ...ONE_STANCE, torsoYaw: 0.15, torsoPitch: 0.2, pelvisZ: 0.05 } },
    ],
    recoil: { hand: [-0.25, 1.1, 0.15], yaw: 0.2, pitch: 1.3, grip: 'ready', body: { ...ONE_STANCE, ...HIT_BACK } },
    fall: { hand: [-0.45, 0.02, 0.2], yaw: 0.2, pitch: 1.4, grip: 'attention', main: 0, gO: 0 },
    flee: { hand: [-0.3, 0.75, 0.05], yaw: 0, pitch: -0.9, grip: 'flee' },
    windAt: 0.55, hold: 0.06, speedJitter: 0.12, idleNoise: 1.4,
    waver: { look: 0.9, shake: 0.07, lean: -0.1 },
  },
  /** 두 손 (왜검): 오른발 앞, 칼끝을 상대 목 높이로 — 머리 위로 들어 내려벤다, 막기는 칼을 가로로 */
  twoHand: {
    attention: { hand: [-0.27, 0.92, 0.16], yaw: 0, pitch: 2.15, grip: 'attention' },
    carry: { hand: [-0.27, 0.92, 0.16], yaw: 0, pitch: 2.15, grip: 'carry' },
    ready: { hand: [-0.03, 1.0, 0.32], yaw: 0, pitch: 0.6, grip: 'ready', gO: 1, body: TWO_STANCE },
    strikes: [
      { name: '내려베기', wind: { hand: [0.0, 1.45, 0.12], yaw: 0, pitch: 2.1, grip: 'ready', gO: 1, body: { ...TWO_STANCE, torsoPitch: -0.06 } },
        hit: { hand: [-0.02, 1.0, 0.44], yaw: 0, pitch: -0.12, grip: 'thrust', gO: 1, body: { ...TWO_STANCE, torsoPitch: 0.22, pelvisZ: 0.1, hipR: 0.6, kneeR: 0.5, hipL: -0.4, kneeL: 0.12, pelvisY: -0.1 } } },
      { name: '비껴베기', wind: { hand: [-0.12, 1.4, 0.1], yaw: -0.6, pitch: 2.0, grip: 'ready', gO: 1, body: { ...TWO_STANCE, torsoYaw: -0.35 } },
        hit: { hand: [0.06, 0.98, 0.42], yaw: 0.6, pitch: -0.1, grip: 'thrust', gO: 1, body: { ...TWO_STANCE, torsoYaw: 0.2, torsoPitch: 0.2, pelvisZ: 0.08, hipR: 0.55, kneeR: 0.45 } } },
    ],
    parry: [
      { hand: [0.05, 1.36, 0.3], yaw: -1.45, pitch: 0.2, grip: 'ready', gO: 1, body: { ...TWO_STANCE, torsoPitch: -0.08, pelvisZ: -0.05 } },
      { hand: [0.02, 1.25, 0.32], yaw: -1.2, pitch: 0.05, grip: 'ready', gO: 1, body: { ...TWO_STANCE, torsoPitch: 0.05 } },
      { hand: [-0.02, 1.0, 0.42], yaw: 0, pitch: 0.1, grip: 'thrust', gO: 1, body: { ...TWO_STANCE, torsoPitch: 0.15, pelvisZ: 0.07, hipR: 0.5 } },
    ],
    recoil: { hand: [-0.05, 1.05, 0.22], yaw: 0, pitch: 0.9, grip: 'ready', gO: 1, body: { ...TWO_STANCE, ...HIT_BACK } },
    fall: { hand: [-0.45, 0.02, 0.15], yaw: 0.3, pitch: 1.45, grip: 'attention', main: 0, gO: 0 },
    flee: { hand: [-0.3, 0.8, 0.08], yaw: 0, pitch: 0.3, grip: 'flee' },
    windAt: 0.6, hold: 0.06, speedJitter: 0.1, idleNoise: 1.2,
    waver: { look: 0.8, shake: 0.06, lean: -0.08 },
  },
  /** 활 (왼손 줌통): 몸을 옆으로 돌려 왼팔을 뻗고 오른손으로 가슴 앞까지 당겨 놓는다 */
  bow: {
    attention: { hand: [0.3, 0.78, 0.06], yaw: 0, pitch: UP, grip: 'attention' },
    carry: { hand: [0.28, 0.85, 0.1], yaw: 0, pitch: UP, grip: 'carry' },
    ready: { hand: [0.18, 1.0, 0.36], yaw: 0, pitch: 1.45, draw: 0.22, grip: 'ready', gO: 1, body: { torsoYaw: -0.5, headYaw: 0.45 } },
    strikes: [
      { name: '쏘기', wind: { hand: [0.08, 1.12, 0.58], yaw: 0, pitch: UP, draw: 0.36, grip: 'ready', gO: 1, body: BOW_STANCE },
        hit: { hand: [0.08, 1.12, 0.6], yaw: 0, pitch: UP, draw: 0.2, grip: 'ready', gO: 0, body: { ...BOW_STANCE, shoulderR: 0.25, shoulderAbdR: 0.75, elbowR: 0.35 } } },
    ],
    parry: [
      { hand: [0.25, 1.2, 0.3], yaw: 0.5, pitch: 1.2, grip: 'ready', body: { torsoYaw: -0.3, torsoPitch: -0.1, pelvisZ: -0.05 } },
      { hand: [0.22, 1.1, 0.32], yaw: 0.3, pitch: 1.3, grip: 'ready', body: { torsoYaw: -0.4 } },
      { hand: [0.18, 1.0, 0.36], yaw: 0, pitch: 1.45, draw: 0.22, grip: 'ready', gO: 1, body: { torsoYaw: -0.5, headYaw: 0.45 } },
    ],
    recoil: { hand: [0.25, 1.0, 0.2], yaw: 0.2, pitch: 1.3, grip: 'ready', body: { torsoYaw: -0.4, ...HIT_BACK } },
    fall: { hand: [0.45, 0.02, 0.1], yaw: -0.2, pitch: 1.45, grip: 'attention', main: 0, gO: 0 },
    flee: { hand: [0.3, 0.8, 0.05], yaw: 0, pitch: 1.2, grip: 'flee' },
    windAt: 0.85, hold: 0.04, speedJitter: 0.1, idleNoise: 1,
    waver: { look: 0.8, shake: 0.05, lean: -0.08 },
  },
};
