import { unitDef } from '../../data/units';
import { COMBAT } from '../../data/combat';
import type { UnitStateData } from '../../entities/Unit';
import { MILITARY } from '../../data/military';
import { createPose, type Pose } from './Pose';
import { floorSitPose, idlePose, noise1, walkPose, type ToolKind } from './anim';

/**
 * 시설이 맡은 사람의 자세 (서당 공부·가르치기, 연무장 훈련·포졸 대기).
 * PeopleView가 u.duty / u.unitType이 있는 사람에게 묻는다 → 자세 함수 + 손에 든 것.
 * u.action이 동작 이름 (systems/SchoolSystem · MilitarySystem이 정한다).
 */
export interface DutyVis { custom?: { key: string; pose: (p: Pose) => void }; tool?: ToolKind | null }

/** 공부: 책상다리로 앉아 서안의 책을 보며 몸을 천천히 앞뒤로 흔든다 (사람마다 다른 박자) */
export function studyPose(p: Pose, t: number, seed: number, act: string) {
  floorSitPose(p, t, seed, 'cross');
  const rate = 0.9 + (seed % 7) * 0.05;
  const rock = Math.sin(t * rate + seed) * 0.12 + noise1(t * 0.3, seed + 3) * 0.03;
  p.torsoPitch = 0.22 + rock;
  p.shoulderL = p.shoulderR = 0.85; p.elbowL = p.elbowR = 1.1; p.shoulderAbdL = p.shoulderAbdR = 0.15;
  p.headPitch = 0.32 - rock * 0.4;
  p.headYaw = noise1(t * 0.1, seed + 9) * 0.12;
  if (act === 'write') {
    // 붓글씨: 오른손을 서안 위로 들어 작게 움직인다
    p.torsoPitch = 0.35;
    p.shoulderR = 1.0 + Math.sin(t * 3.1) * 0.06; p.elbowR = 1.15 + Math.cos(t * 2.3) * 0.12;
    p.shoulderAbdR = 0.2 + Math.sin(t * 1.7) * 0.06;
    p.headPitch = 0.45;
  } else if (act === 'look') {
    // 훈장을 올려다본다
    p.torsoPitch = 0.05; p.headPitch = -0.12; p.headYaw = 0;
  }
}

/** 가르치기: 책을 왼손에 펴 들고 소리 내어 읽는다 (고개를 끄덕이며) */
export function recitePose(p: Pose, t: number, seed: number) {
  floorSitPose(p, t, seed, 'cross');
  p.torsoPitch = 0.04 + Math.sin(t * 0.8) * 0.04;
  p.shoulderL = 0.95; p.elbowL = 1.35; p.shoulderAbdL = 0.05; p.shoulderTwistL = 0.3;
  p.shoulderR = 0.4 + Math.sin(t * 0.6 + seed) * 0.25; p.elbowR = 0.9;
  p.headPitch = 0.15 + Math.sin(t * 2.2) * 0.05;
  p.headYaw = Math.sin(t * 0.35 + seed) * 0.4;
}

/** 차렷: 몸을 곧게, 당파는 오른쪽에 세워 잡는다 */
export function attentionPose(p: Pose, t: number) {
  idlePose(p, t);
  p.torsoPitch = -0.02; p.torsoYaw = 0; p.headYaw = 0; p.headPitch = 0;
  p.hipL = p.hipR = 0; p.kneeL = p.kneeR = 0.02;
  p.shoulderR = 0.12; p.elbowR = 0.9; p.shoulderAbdR = 0.12; p.shoulderTwistR = -0.4;
  p.shoulderL = 0; p.elbowL = 0.1;
}

/** 찌르기 (k 0~1): 당겼다가 왼발을 내딛으며 앞으로 뻗는다 */
export function thrustPose(p: Pose, k: number) {
  Object.assign(p, createPose());
  const e = k < 0.35 ? k / 0.35 : k < 0.55 ? 1 : Math.max(0, 1 - (k - 0.55) / 0.45);
  const pull = k < 0.35 ? 1 - k / 0.35 * 0.6 : 0;
  p.hipL = 0.35 + e * 0.35; p.kneeL = 0.35 + e * 0.25; p.hipR = -0.15 - e * 0.2; p.kneeR = 0.15;
  p.pelvisY = -0.06 - e * 0.05;
  p.torsoPitch = 0.12 + e * 0.18; p.torsoYaw = -0.25 + e * 0.15;
  p.shoulderR = 1.0 + e * 0.35; p.elbowR = 1.3 - e * 1.1 + pull * 0.2; p.shoulderAbdR = 0.25;
  p.shoulderL = 1.25 + e * 0.2; p.elbowL = 0.9 - e * 0.6; p.shoulderAbdL = -0.1;
  p.headPitch = -0.1;
}

/** 겨눔 (싸움 중 기다림): 당파를 앞으로 낮게, 무릎을 굽혀 숨쉬듯 */
export function guardPose(p: Pose, t: number) {
  thrustPose(p, 0.98);
  const b = Math.sin(t * 3.1) * 0.03;
  p.pelvisY -= 0.03 + b; p.kneeL += 0.08; p.kneeR += 0.12;
  p.torsoPitch += 0.04;
}

/** 막기 (k 0~1): 당파 자루를 들어 올려 받는다, 몸은 뒤로 */
export function blockPose(p: Pose, k: number) {
  thrustPose(p, 0.98);
  const e = Math.sin(Math.min(1, k) * Math.PI);
  p.shoulderR += e * 0.55; p.shoulderL += e * 0.5; p.elbowR += e * 0.2; p.elbowL += e * 0.3;
  p.torsoPitch -= e * 0.22; p.headPitch -= e * 0.1;
  p.hipR -= e * 0.15; p.kneeR += e * 0.15;
}

/** 밀리기 (k 0~1): 맞고 뒤로 휘청 — 몸이 젖혀졌다 돌아온다 */
export function recoilPose(p: Pose, k: number) {
  thrustPose(p, 0.98);
  const e = k < 0.25 ? k / 0.25 : Math.max(0, 1 - (k - 0.25) / 0.75);
  p.torsoPitch -= e * 0.45; p.headPitch -= e * 0.3; p.torsoRoll = e * 0.12;
  p.shoulderR -= e * 0.5; p.shoulderL -= e * 0.6; p.shoulderAbdL += e * 0.4; p.shoulderAbdR += e * 0.3;
  p.hipL -= e * 0.3; p.hipR += e * 0.2; p.kneeL += e * 0.2;
}

/** 쓰러짐: 몸을 펴고 팔을 벌린다 (넘어지는 기울기는 PersonView.lie가 몸 전체를 돌림) */
export function fallPose(p: Pose, k: number) {
  Object.assign(p, createPose());
  const e = Math.min(1, k);
  p.shoulderL = p.shoulderR = 0.4 * e; p.shoulderAbdL = p.shoulderAbdR = 0.1 + 0.7 * e;
  p.elbowL = p.elbowR = 0.3; p.hipL = 0.25 * (1 - e); p.kneeL = 0.5 * (1 - e) + 0.1; p.kneeR = 0.15;
  p.headPitch = -0.2 * e; p.headRoll = 0.3 * e;
}

/** 행진: 다리를 높게, 당파는 어깨에 */
export function marchPose(p: Pose, phase: number) {
  walkPose(p, phase, 0.5);
  p.torsoPitch = 0; p.torsoYaw *= 0.4;
  p.shoulderR = 0.25; p.elbowR = 1.5; p.shoulderAbdR = 0.15;
  p.kneeL += 0.1; p.kneeR += 0.1;
}

/** 북 치기: 두 팔을 번갈아 내리친다 */
export function drumPose(p: Pose, t: number) {
  idlePose(p, t);
  const a = Math.max(0, Math.sin(t * 7)), b = Math.max(0, Math.sin(t * 7 + Math.PI));
  p.shoulderR = 0.9 + a * 0.6; p.elbowR = 1.0 - a * 0.5;
  p.shoulderL = 0.9 + b * 0.6; p.elbowL = 1.0 - b * 0.5;
  p.torsoPitch = 0.12;
}

/** 지휘: 오른팔을 들어 앞을 가리키고 왼손은 허리 */
export function commandPose(p: Pose, t: number) {
  idlePose(p, t);
  const k = 0.5 + Math.sin(t * 0.9) * 0.5;
  p.shoulderR = 0.6 + k * 0.9; p.elbowR = 0.3; p.shoulderAbdR = 0.2;
  p.shoulderL = -0.2; p.elbowL = 1.4; p.shoulderAbdL = 0.5;
  p.headYaw = Math.sin(t * 0.3) * 0.5;
}

/** 당파 받기: 두 손을 앞으로 내민다 */
export function receivePose(p: Pose, t: number) {
  idlePose(p, t);
  p.torsoPitch = 0.25; p.shoulderL = p.shoulderR = 0.9; p.elbowL = p.elbowR = 0.7; p.headPitch = 0.2;
}

export function dutyVis(u: UnitStateData, t: number, seed: number, moving: boolean, phase: number): DutyVis | undefined {
  const a = u.action ?? '';
  // 서당 · 잡과(관아 마당) · 관직(관아 대청): 앉아 읽고 쓴다
  if (u.duty === 'school' || u.duty === 'exam' || u.duty === 'office') {
    if (moving || a === 'walkAmong') return { tool: a === 'walkAmong' || a === 'recite' ? 'book' : null };
    if (u.state !== 'work') return undefined;
    if (a === 'recite') return { custom: { key: 'recite', pose: (p) => recitePose(p, t, seed) }, tool: 'book' };
    return { custom: { key: 'study:' + a, pose: (p) => studyPose(p, t, seed, a) }, tool: a === 'write' ? 'brush' : null };
  }
  const armed = !!u.unitType || u.duty === 'military';
  if (!armed) return undefined;
  const T = MILITARY.train;
  // 무기 (data/units weapon): 당파 / 몽둥이 — 같은 동작, 다른 도구
  const club = !!u.unitType && unitDef(u.unitType).weapon === 'club';
  const W = club ? { hold: 'club', thrust: 'clubThrust', shoulder: 'clubShoulder' } as const : { hold: 'dangpa', thrust: 'dangpaThrust', shoulder: 'dangpaShoulder' } as const;
  // 싸움 (systems/CombatSystem): u.actT = 동작 시작 뒤 초
  const ct = u.actT ?? 0, CS = COMBAT.strike, CR = COMBAT.react;
  if (a === 'fall') return { custom: { key: 'fall', pose: (p) => fallPose(p, (u.fallen?.t ?? 1) / COMBAT.fall.fallTime) }, tool: null };
  if (!moving) {
    if (a === 'guard') return { custom: { key: 'guard', pose: (p) => guardPose(p, t) }, tool: W.thrust };
    if (a === 'strike') return { custom: { key: 'strike', pose: (p) => thrustPose(p, Math.min(0.999, ct / (CS.windup + CS.recover) * 0.95)) }, tool: W.thrust };
    if (a === 'block') return { custom: { key: 'block', pose: (p) => blockPose(p, ct / CR.block) }, tool: W.thrust };
    if (a === 'recoil') return { custom: { key: 'recoil', pose: (p) => recoilPose(p, ct / CR.recoil) }, tool: W.thrust };
  }
  if (a === 'march') return { custom: { key: 'march', pose: (p) => marchPose(p, phase) }, tool: W.shoulder };
  if (moving) return { tool: u.unitType || a === 'issued' ? W.shoulder : null };
  if (a === 'thrust' || a === 'dummy') {
    const off = (seed % 97) / 97 * T.jitter;
    const k = (((t + off) / T.thrust) % 1 + 1) % 1;
    return { custom: { key: 'thrust', pose: (p) => thrustPose(p, k) }, tool: W.thrust };
  }
  if (a === 'drum') return { custom: { key: 'drum', pose: (p) => drumPose(p, t) }, tool: 'drumsticks' };
  if (a === 'command') return { custom: { key: 'command', pose: (p) => commandPose(p, t) }, tool: null };
  if (a === 'receive') return { custom: { key: 'receive', pose: (p) => receivePose(p, t) }, tool: null };
  if (u.unitType || a === 'attention') return { custom: { key: 'attention', pose: (p) => attentionPose(p, t) }, tool: u.unitType ? W.hold : null };
  return undefined;
}
