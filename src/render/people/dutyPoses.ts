import { unitDef, weaponIdOf } from '../../data/units';
import { COMBAT, strikeSpeed } from '../../data/combat';
import { weaponDef } from '../../data/weapons';
import { hash01 } from '../../data/fidget';
import { wAttention, wCarry, wEngage, wFall, wFlee, wParry, wReady, wRecoil, wStrike } from './weaponPoses';
import type { UnitStateData } from '../../entities/Unit';
import { MILITARY } from '../../data/military';
import type { Pose } from './Pose';
import { floorSitPose, idlePose, noise1, type ToolKind } from './anim';

/**
 * 시설이 맡은 사람의 자세 (서당 공부·가르치기, 연무장 훈련·포졸 대기).
 * PeopleView가 u.duty / u.unitType이 있는 사람에게 묻는다 → 자세 함수 + 손에 든 것.
 * u.action이 동작 이름 (systems/SchoolSystem · MilitarySystem이 정한다).
 */
export interface DutyVis { custom?: { key: string; pose: (p: Pose) => void }; tool?: ToolKind | null; /** 손에 든 무기 (data/weapons id) */ weapon?: string }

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
  // 무기 (data/units weapons → data/weapons): 같은 자세 함수, 무기 데이터만 다르다. 훈련생은 당파
  const wid = u.weapon ?? (u.unitType ? weaponIdOf(u.unitType, seed) : 'dangpa');
  const def = weaponDef(wid)!;
  const W = (key: string, pose: (p: Pose) => void): DutyVis => ({ custom: { key, pose }, tool: null, weapon: wid });
  // 약탈 짐을 진 동안은 무기를 허리에 (손이 짐에)
  if (u.carry) return { tool: null };
  // 싸움 (systems/CombatSystem): u.actT = 동작 시작 뒤 초
  const ct = u.actT ?? 0, CS = COMBAT.strike, CR = COMBAT.react;
  if (a === 'fall') return W('fall', (p) => wFall(p, def, (u.fallen?.t ?? 1) / COMBAT.fall.fallTime));
  if (a === 'flee' || (moving && u.run && u.soldier && a !== 'engage')) return W('flee', (p) => wFlee(p, def, phase));
  if (moving && a === 'engage') return W('engage', (p) => wEngage(p, def, t, seed, phase, !!u.run));
  if (!moving) {
    const sp = strikeSpeed(u.seed ?? u.id);
    if (a === 'guard') {
      const ud = u.unitType ? unitDef(u.unitType) : undefined;
      const mr = ud && u.soldier ? u.soldier.morale / ud.morale : 1;
      const waver = mr < COMBAT.morale.waverAt ? 1 - mr / COMBAT.morale.waverAt : 0;
      return W('guard', (p) => wReady(p, def, t, seed, waver));
    }
    if (a === 'strike') {
      const dur = (CS.windup + CS.recover) * sp, hitK = CS.windup / (CS.windup + CS.recover);
      const variant = u.actV ?? Math.floor(hash01(seed + (u.actN ?? 0) * 7, 3) * 97);
      return W('strike', (p) => wStrike(p, def, Math.min(0.999, ct / dur), hitK, variant, t));
    }
    if (a === 'block') return W('block', (p) => wParry(p, def, Math.min(1, ct / CR.block), t));
    if (a === 'recoil') return W('recoil', (p) => wRecoil(p, def, Math.min(1, ct / CR.recoil), t));
  }
  if (a === 'march') return W('march', (p) => wCarry(p, def, phase, true, false));
  if (moving) return u.unitType || a === 'issued' ? W(u.run ? 'run' : 'walk', (p) => wCarry(p, def, phase, false, !!u.run)) : { tool: null };
  if (a === 'thrust' || a === 'dummy') {
    // 연무장 찌르기 훈련: 북에 맞춰 다 같이 (사람마다 어긋남은 MILITARY.train.jitter만큼)
    const off = (seed % 97) / 97 * T.jitter;
    const k = (((t + off) / T.thrust) % 1 + 1) % 1;
    return W('thrust', (p) => wStrike(p, def, Math.min(0.999, k * 1.6), 0.38, 0, t));
  }
  if (a === 'drum') return { custom: { key: 'drum', pose: (p) => drumPose(p, t) }, tool: 'drumsticks' };
  if (a === 'command') return { custom: { key: 'command', pose: (p) => commandPose(p, t) }, tool: null };
  if (a === 'receive') return { custom: { key: 'receive', pose: (p) => receivePose(p, t) }, tool: null };
  if (u.unitType) return W('attention', (p) => wAttention(p, def, t, seed, a === 'attention'));
  if (a === 'attention') return { custom: { key: 'attention', pose: (p) => { idlePose(p, t); p.torsoYaw = 0; p.headYaw = 0; } }, tool: null };
  return undefined;
}
