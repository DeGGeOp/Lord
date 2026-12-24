import type { WeaponDef } from '../../data/weapons';
import { POSE_SETS, type PoseSetDef, type WKey } from '../../data/weaponPoses';
import { hash01 } from '../../data/fidget';
import { idlePose, noise1, runPose, walkPose } from './anim';
import { createPose, lerpPose, type Pose } from './Pose';

/**
 * 무기 자세 (data/weaponPoses의 키를 몸 자세 + 무기 채널로).
 * 손은 무기 채널만 정하고, 팔 각도는 렌더러가 IK로 맞춘다 (render/people/weapons poseWithWeapon).
 * 같은 함수를 포졸·도적·왜구가 함께 쓴다 — 무기 데이터의 poseSet과 손잡이 자리만 다르다.
 */

const A = createPose(), B = createPose(), W = createPose();
const LEG_KEYS: (keyof Pose)[] = ['hipL', 'hipR', 'kneeL', 'kneeR', 'pelvisY', 'squash', 'hipAbdL', 'hipAbdR'];
const ease = {
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  /** 뻗기: 빨리 나가서 끝에서 멈춘다 */
  snap: (t: number) => 1 - (1 - t) ** 4,
};
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export const poseSetOf = (def: WeaponDef): PoseSetDef => POSE_SETS[def.poseSet];

/** 키 하나를 자세에 얹는다 (body는 덮어쓰기) */
export function applyKey(p: Pose, k: WKey, def: WeaponDef) {
  if (k.body) for (const [n, v] of Object.entries(k.body)) (p as unknown as Record<string, number>)[n] = v;
  const g = def.grip[k.grip];
  p.wX = k.hand[0]; p.wY = k.hand[1]; p.wZ = k.hand[2];
  p.wYaw = k.yaw; p.wPitch = k.pitch; p.wRoll = k.roll ?? 0;
  p.wMain = k.main ?? g.main;
  p.wOff = k.off ?? g.off ?? p.wMain;
  p.wDraw = k.draw ?? 0;
  p.gM = k.main === 0 ? 0 : 1;
  p.gO = k.gO ?? 0;
}

/** 서 있는 바탕 + 키 (숨쉬기 정도만) */
function stand(p: Pose, k: WKey, def: WeaponDef, t: number) {
  idlePose(p, t);
  p.torsoYaw = 0; p.headYaw *= 0.4;
  applyKey(p, k, def);
}

/** 두 키 사이 (e: 0~1) */
function between(p: Pose, a: WKey, b: WKey, e: number, def: WeaponDef, t: number) {
  stand(A, a, def, t);
  stand(B, b, def, t);
  lerpPose(A, B, e, p);
}

/** 사람마다 빠르기 (찌르기·베기 길이에 곱한다 — data/combat strikeSpeed와 같은 식) */
export const personSpeed = (seed: number, set: PoseSetDef) => 1 + (hash01(seed, 71) - 0.5) * 2 * set.speedJitter;

/** 차렷 · 대기: 무기를 세워 들고, 가끔 체중을 옮기며 고쳐 쥔다 */
export function wAttention(p: Pose, def: WeaponDef, t: number, seed: number, drill = false) {
  const S = poseSetOf(def);
  stand(p, S.attention, def, t);
  p.torsoPitch = -0.02; p.hipL = p.hipR = 0; p.kneeL = p.kneeR = 0.02;
  p.shoulderL = 0; p.elbowL = 0.1; p.shoulderAbdL = 0.1;
  if (drill) { p.headYaw = 0; p.headPitch = 0; return; }
  const n = S.idleNoise;
  const shift = noise1(t * 0.12, seed + 5);
  // 체중 옮기기 (한쪽 무릎을 살짝 굽힌다) · 고쳐 쥐기 (손이 조금 오르내린다)
  if (shift > 0.25) { p.kneeL += 0.08 * n; p.torsoRoll = -0.03 * n; p.pelvisY -= 0.01; }
  else if (shift < -0.25) { p.kneeR += 0.08 * n; p.torsoRoll = 0.03 * n; p.pelvisY -= 0.01; }
  p.wY += noise1(t * 0.2, seed + 9) * 0.03 * n;
  p.headYaw = noise1(t * 0.15, seed + 2) * 0.25 * n;
}

/** 메고 걷기 · 행진 (행진은 다리를 높게, 몸을 곧게) */
export function wCarry(p: Pose, def: WeaponDef, phase: number, march: boolean, running: boolean) {
  if (running) runPose(p, phase); else walkPose(p, phase, march ? 0.5 : 0.42);
  if (march) { p.torsoPitch = 0; p.torsoYaw *= 0.4; p.kneeL += 0.1; p.kneeR += 0.1; }
  applyKey(p, poseSetOf(def).carry, def);
  // 걸음에 따라 무기가 조금 흔들린다
  p.wY += Math.abs(Math.cos(phase)) * 0.015;
}

/** 도망: 뛰며 무기를 한 손에 낮게 든다 */
export function wFlee(p: Pose, def: WeaponDef, phase: number) {
  runPose(p, phase);
  applyKey(p, poseSetOf(def).flee, def);
  p.wY += Math.sin(phase * 2) * 0.03;
}

/** 겨눔 (싸움 중 기다림): 숨쉬기 · 사람마다 다른 흔들림 · 사기가 꺾이면 두리번거리며 떤다 */
export function wReady(p: Pose, def: WeaponDef, t: number, seed: number, waver = 0) {
  const S = poseSetOf(def), sp = personSpeed(seed, S);
  Object.assign(p, createPose());
  applyKey(p, S.ready, def);
  const b = Math.sin(t * 3.1 * sp + seed);
  p.pelvisY -= 0.015 + b * 0.012;
  p.squash = b * 0.012;
  p.wY += b * 0.008 + noise1(t * 0.6 * sp, seed + 4) * 0.012 * S.idleNoise;
  p.wYaw += noise1(t * 0.4 * sp, seed + 8) * 0.04 * S.idleNoise;
  if (waver > 0) {
    const W = S.waver;
    p.headYaw += noise1(t * 0.9, seed + 11) * W.look * waver;
    p.torsoPitch += W.lean * waver;
    p.pelvisZ -= 0.04 * waver;
    p.wX += Math.sin(t * 23 + seed) * W.shake * 0.25 * waver;
    p.wY += Math.sin(t * 19 + seed * 2) * W.shake * 0.25 * waver;
  }
}

/** 다가가기·물러나기: 겨눈 채 다리만 걷는다 (긴 무기는 거리를 지키며 짧게 딛는다) */
export function wEngage(p: Pose, def: WeaponDef, t: number, seed: number, phase: number, running: boolean) {
  wReady(p, def, t, seed);
  if (running) runPose(W, phase); else walkPose(W, phase, def.kind === 'polearm' ? 0.3 : 0.38);
  for (const k of LEG_KEYS) p[k] = W[k] + (k === 'pelvisY' ? -0.05 : 0);
  if (running) { p.torsoPitch += 0.15; p.wY -= 0.06; }
}

/** 찌르기·베기 (k 0~1 = 시작~거둠 끝, hitK = 판정 시각 비율): 감기 → 뻗기(판정 순간이 가장 멀리) → 머무름 → 겨눔으로 */
export function wStrike(p: Pose, def: WeaponDef, k: number, hitK: number, variant: number, t: number) {
  const S = poseSetOf(def);
  const s = S.strikes[((variant % S.strikes.length) + S.strikes.length) % S.strikes.length];
  const w = hitK * S.windAt, h = hitK + S.hold;
  if (k < w) between(p, S.ready, s.wind, ease.inOut(k / w), def, t);
  else if (k < hitK) between(p, s.wind, s.hit, ease.snap((k - w) / (hitK - w)), def, t);
  else if (k < h) between(p, s.hit, s.hit, 0, def, t);
  else between(p, s.hit, S.ready, ease.inOut(clamp01((k - h) / (1 - h))), def, t);
}

/** 걸어 막기 (k 0~1): 걸기 → 누르기 → 반격 → 겨눔 */
export function wParry(p: Pose, def: WeaponDef, k: number, t: number) {
  const S = poseSetOf(def), [c, pr, co] = S.parry;
  if (k < 0.3) between(p, S.ready, c, ease.inOut(k / 0.3), def, t);
  else if (k < 0.55) between(p, c, pr, ease.inOut((k - 0.3) / 0.25), def, t);
  else if (k < 0.8) between(p, pr, co, ease.snap((k - 0.55) / 0.25), def, t);
  else between(p, co, S.ready, ease.inOut(clamp01((k - 0.8) / 0.2)), def, t);
}

/** 맞고 밀리기 (k 0~1): 무기를 놓지 않고 몸이 뒤로 젖혀졌다 돌아온다 */
export function wRecoil(p: Pose, def: WeaponDef, k: number, t: number) {
  const S = poseSetOf(def);
  const e = k < 0.25 ? k / 0.25 : Math.max(0, 1 - (k - 0.25) / 0.75);
  between(p, S.ready, S.recoil, ease.inOut(e), def, t);
}

/** 쓰러짐: 무기를 놓친다 (무기는 몸 옆 땅에 — 몸이 넘어가는 기울기는 PersonView.lie) */
export function wFall(p: Pose, def: WeaponDef, k: number) {
  Object.assign(p, createPose());
  const e = Math.min(1, k);
  p.shoulderL = p.shoulderR = 0.4 * e; p.shoulderAbdL = p.shoulderAbdR = 0.1 + 0.7 * e;
  p.elbowL = p.elbowR = 0.3; p.hipL = 0.25 * (1 - e); p.kneeL = 0.5 * (1 - e) + 0.1; p.kneeR = 0.15;
  p.headPitch = -0.2 * e; p.headRoll = 0.3 * e;
  applyKey(p, poseSetOf(def).fall, def);
  // applyKey가 팔을 덮지 않도록 (fall 키에는 body가 없다)
}
