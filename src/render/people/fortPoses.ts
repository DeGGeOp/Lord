import { weaponDef } from '../../data/weapons';
import type { UnitStateData } from '../../entities/Unit';
import { CLIPS, crouchPose, idlePose, noise1, sampleLoop, walkPose, type ToolKind } from './anim';
import type { DutyVis } from './dutyPoses';
import { createPose, type Pose } from './Pose';

/**
 * 성벽 공사 · 공성 동작 (u.fortAct — systems/FortCrew · WallTopSystem · SiegeSystem이 정한다).
 * dig 삽질 · mallet 메질 · tap 돌 다듬어 맞추기 · ram 달구질 · raise 말뚝 떠받치기 · set 돌 놓기 · haul 들것 들기 · axe 도끼질
 * push 수레 밀기 · log 통나무 흔들기 · pull 당김줄 · climb 오르기 · throw 돌 던지기 · shove 사다리 밀기 · bash 문 두드리기
 */
export type FortAct = 'dig' | 'mallet' | 'tap' | 'ram' | 'raise' | 'set' | 'haul' | 'axe' | 'push' | 'log' | 'pull' | 'climb' | 'throw' | 'shove' | 'stand';

const TOOL: Partial<Record<FortAct, ToolKind>> = { dig: 'shovel', mallet: 'mallet', axe: 'axe', tap: 'handMallet' };
const sm = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
const both = (p: Pose, sh: number, el: number, abd = 0.08) => { p.shoulderL = p.shoulderR = sh; p.elbowL = p.elbowR = el; p.shoulderAbdL = p.shoulderAbdR = abd; };

/** 달굿대: 두 손으로 세워 잡고 들었다가 내리찧는다 (여럿이 박자를 맞춘다) */
export const RAM_BEAT = 1.25;
export function ramPose(p: Pose, t: number, off = 0) {
  const def = weaponDef('dalgu')!, g = def.grip.ready;
  const k = (((t / RAM_BEAT + off) % 1) + 1) % 1;
  const lift = k < 0.55 ? sm(k / 0.55) : k < 0.72 ? 1 - ((k - 0.55) / 0.17) ** 2 : 0;
  Object.assign(p, createPose());
  p.torsoPitch = 0.24 - lift * 0.2; p.kneeL = p.kneeR = 0.32 - lift * 0.2; p.hipL = 0.3 - lift * 0.15; p.hipR = 0.12 - lift * 0.1; p.pelvisY = -0.06 + lift * 0.05;
  p.headPitch = 0.3;
  p.hipAbdL = p.hipAbdR = 0.14;
  p.wX = 0; p.wY = def.length - g.main + 0.02 + lift * 0.34; p.wZ = 0.42;
  p.wYaw = 0; p.wPitch = -Math.PI / 2 + 0.02;
  p.wMain = g.main; p.wOff = g.off!; p.gM = p.gO = 1;
}

/** 돌 던지기 (k 0~1, 놓는 순간 0.5): 뒤로 젖혔다가 아래로 내던진다 */
export function throwPose(p: Pose, k: number, t: number) {
  idlePose(p, t);
  const w = k < 0.38 ? sm(k / 0.38) : k < 0.52 ? 1 - (k - 0.38) / 0.14 : 0, f = k < 0.38 ? 0 : k < 0.52 ? sm((k - 0.38) / 0.14) : 1 - sm((k - 0.6) / 0.4);
  p.torsoYaw = -0.55 * w + 0.45 * f; p.torsoPitch = -0.12 * w + 0.4 * f;
  p.shoulderR = 0.6 + w * 2.1 + f * 0.7; p.elbowR = 0.5 + w * 1.0 - f * 0.4; p.shoulderAbdR = 0.1 + w * 0.25;
  p.shoulderL = 0.5 + w * 0.5; p.elbowL = 0.6; p.hipL = 0.35 * (w + f); p.kneeL = 0.3 * (w + f); p.hipR = -0.25 * (w + f);
}
/** 오르기: 손발을 번갈아 (d = 오른 거리 m) */
export function climbPose(p: Pose, d: number) {
  Object.assign(p, createPose());
  const s = Math.sin((d / 0.6) * Math.PI * 2), a = (s + 1) / 2, b = 1 - a;
  p.torsoPitch = 0.12; p.headPitch = -0.35;
  p.shoulderL = 1.55 + a * 1.0; p.elbowL = 0.75 - a * 0.45; p.shoulderR = 1.55 + b * 1.0; p.elbowR = 0.75 - b * 0.45;
  p.hipR = 0.35 + a * 0.85; p.kneeR = 0.45 + a * 1.1; p.hipL = 0.35 + b * 0.85; p.kneeL = 0.45 + b * 1.1;
  p.shoulderAbdL = p.shoulderAbdR = 0.02;
}

export function fortVis(u: UnitStateData, t: number, seed: number, moving: boolean, phase: number): DutyVis | undefined {
  const a = u.fortAct as FortAct | undefined;
  if (!a) return undefined;
  const V = (key: string, pose: (p: Pose) => void, tool: ToolKind | null = null): DutyVis => ({ custom: { key: 'fort:' + key, pose }, tool });
  if (a === 'climb') { const d = u.climb ? u.climb.d : (u.wall?.c ?? 0) * 5; return V('climb', (p) => climbPose(p, d)); }
  if (a === 'haul') return V(moving ? 'haulWalk' : 'haul', (p) => {
    if (moving) walkPose(p, phase, 0.36); else idlePose(p, t);
    both(p, 0.12, 0.12, 0.12); p.torsoPitch = 0.1;
  });
  if (a === 'push') return V(moving ? 'pushWalk' : 'push', (p) => {
    if (moving) walkPose(p, phase, 0.5); else { idlePose(p, t); p.hipL = 0.45; p.kneeL = 0.4; p.hipR = -0.35; p.kneeR = 0.15; }
    p.torsoPitch = moving ? 0.5 : 0.25; both(p, 1.25, 0.35, 0.06); p.headPitch = -0.3; p.torsoYaw = 0;
  });
  if (a === 'log') { const k = Math.max(0, Math.min(1, u.actT ?? 0)); return V('log', (p) => { idlePose(p, t); const s = Math.sin(k * Math.PI * 2 - Math.PI / 2); both(p, 0.95 + s * 0.35, 0.55 - s * 0.35, 0.05); p.torsoPitch = 0.14 + s * 0.14; p.hipL = 0.35; p.kneeL = 0.3 + s * 0.15; p.hipR = -0.3; p.kneeR = 0.2; p.torsoYaw = 0; }); }
  if (a === 'pull') { const k = Math.max(0, Math.min(1, u.actT ?? 0)); return V('pull', (p) => { idlePose(p, t); const e = k < 0.12 ? sm(k / 0.12) : 1 - sm((k - 0.35) / 0.5); both(p, 2.75 - e * 1.9, 0.25 + e * 0.75, 0.02); p.torsoPitch = -0.08 + e * 0.5; p.kneeL = p.kneeR = 0.08 + e * 0.5; p.hipL = p.hipR = 0.05 + e * 0.45; p.pelvisY = -0.09 * e; p.headPitch = -0.35 + e * 0.3; }); }
  // 사공이 노를 젓는다: 비스듬히 서서 노 손잡이를 밀고 당긴다 (render/FerryRenderer의 노와 같은 박자)
  if (u.fortAct === 'row') return V('row', (p) => { idlePose(p, t); const s = Math.sin(t * 3.2); both(p, 1.15 + s * 0.28, 0.75 - s * 0.35, 0.05); p.torsoPitch = 0.14 + s * 0.1; p.torsoYaw = s * 0.22; p.hipL = 0.3; p.kneeL = 0.2; p.hipR = -0.25; p.kneeR = 0.1; });
  if (moving) return { tool: TOOL[a] ?? null };
  switch (a) {
    case 'ram': return { ...V('ram', (p) => ramPose(p, u.actT ?? t, (seed % 2) * 0.5)), weapon: 'dalgu' };
    case 'throw': return V('throw', (p) => throwPose(p, Math.max(0, Math.min(1, u.actT ?? 0)), t), 'rock');
    case 'shove': { const k = Math.max(0, Math.min(1, u.actT ?? 0)); return V('shove', (p) => { idlePose(p, t); const e = sm(k / 0.4) * (1 - sm((k - 0.65) / 0.35)); both(p, 1.35, 0.9 - e * 0.8, 0.05); p.torsoPitch = 0.1 + e * 0.35; p.hipL = 0.2 + e * 0.35; p.kneeL = 0.2 + e * 0.3; p.hipR = -0.15 - e * 0.3; p.pelvisZ = e * 0.12; p.torsoYaw = 0; }); }
    case 'dig': return V('dig', (p) => { idlePose(p, t); sampleLoop(CLIPS.shovel, t * (0.8 + (seed % 5) * 0.04), p); }, 'shovel');
    case 'mallet': return V('mallet', (p) => { idlePose(p, t); sampleLoop(CLIPS.hammer, t * 0.9, p); }, 'mallet');
    case 'axe': return V('axe', (p) => { idlePose(p, t); sampleLoop(CLIPS.axe, t * (0.9 + (seed % 5) * 0.03), p); p.torsoPitch += 0.2; }, 'axe');
    case 'raise': return V('raise', (p) => { idlePose(p, t); const n = noise1(t * 0.9, seed) * 0.12; both(p, 1.85 + n, 0.45 - n, 0.02); p.torsoPitch = 0.22; p.hipL = 0.45; p.kneeL = 0.42; p.hipR = -0.35; p.kneeR = 0.12; p.headPitch = -0.25; });
    case 'set': return V('set', (p) => { crouchPose(p, 0.7 + noise1(t * 0.5, seed) * 0.2, 'arms', 0.05); p.shoulderL += noise1(t * 1.4, seed + 3) * 0.25; p.shoulderR += noise1(t * 1.4, seed + 7) * 0.25; p.torsoPitch += 0.15; p.headPitch = 0.3; });
    case 'tap': return V('tap', (p) => { crouchPose(p, 0.55, 'arms', 0.05); const k = (t * 1.9 + (seed % 7) * 0.13) % 1, e = k < 0.6 ? sm(k / 0.6) : 1 - ((k - 0.6) / 0.4) ** 0.5; p.shoulderR = 0.8 + e * 0.6; p.elbowR = 0.6 + e * 0.8; p.shoulderL = 0.9; p.elbowL = 0.3; p.torsoPitch = 0.4; p.headPitch = 0.3; }, 'handMallet');
    default: return V('stand', (p) => idlePose(p, t));
  }
}
