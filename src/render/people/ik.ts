import * as THREE from 'three';
import type { Pose } from './Pose';
import { BODY } from './Rig';

/** 사람 로컬 자리 → 몸통 좌표 (골반 돌리기 bodyYaw · 골반 높이·앞뒤 · 몸통 회전 YXZ의 역) */
export function toTorso(p: Pose, tx: number, ty: number, tz: number, out: THREE.Vector3): THREE.Vector3 {
  let x = tx, y = ty - (BODY.PELVIS_H + p.pelvisY), z = tz - p.pelvisZ;
  let c = Math.cos(-p.bodyYaw), s = Math.sin(-p.bodyYaw);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(-p.torsoYaw); s = Math.sin(-p.torsoYaw);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(-p.torsoPitch); s = Math.sin(-p.torsoPitch);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(-p.torsoRoll); s = Math.sin(-p.torsoRoll);
  [x, y] = [x * c - y * s, x * s + y * c];
  return out.set(x, y, z);
}

/** 팔 IK에서 팔꿈치 방향·굽힘 한계 (data/weaponPoses ArmRig) */
export interface ArmLimits {
  /** 팔꿈치가 향할 쪽 (몸통 좌표, 오른팔 기준 — 왼팔은 x를 뒤집는다) */
  pole: [number, number, number];
  /** 팔꿈치 굽힘 (rad, 0 = 쭉 폄) */
  elbowMin: number;
  elbowMax: number;
}

const _t = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3();
const _e = new THREE.Vector3(), _u = new THREE.Vector3(), _fa = new THREE.Vector3(), _x = new THREE.Vector3();
const _m = new THREE.Matrix4(), _eu = new THREE.Euler();
/** 마지막 armIKPole 풀이 (검사용, 몸통 좌표): 어깨·팔꿈치·손 */
export const lastArm = { s: new THREE.Vector3(), e: new THREE.Vector3(), h: new THREE.Vector3(), bend: 0 };

/**
 * 팔꿈치 방향을 정한 2관절 팔 IK (무기용). 팔꿈치는 늘 pole 쪽 반공간에 놓이고, 굽힘은 [elbowMin, elbowMax] 안.
 * 닿지 않으면 그 방향으로 가장 가까운 자리까지. 어깨는 벌리기·젖히기·비틀기를 모두 푼다 (뒤집힌 풀이가 없다).
 * 반환: 닿지 못한 거리 (m)
 */
export function armIKPole(out: Pose, side: 'L' | 'R', tx: number, ty: number, tz: number, lim: ArmLimits): number {
  const m = side === 'L' ? 1 : -1;
  toTorso(out, tx, ty, tz, _t);
  _s.set(m * BODY.SHOULDER_W, BODY.SHOULDER_Y, 0);
  const u = BODY.UPPER_ARM, f = BODY.FOREARM + 0.03;
  const dAt = (bend: number) => Math.sqrt(u * u + f * f + 2 * u * f * Math.cos(bend));
  const dMax = dAt(lim.elbowMin), dMin = dAt(lim.elbowMax);
  _n.subVectors(_t, _s);
  const want = _n.length();
  if (want < 1e-6) _n.set(0, -1, 0); else _n.divideScalar(want);
  const d = Math.max(dMin, Math.min(dMax, want));
  const a = (u * u - f * f + d * d) / (2 * d), h = Math.sqrt(Math.max(0, u * u - a * a));
  // 팔꿈치 방향: pole을 어깨→손 축에 수직인 면으로
  _p.set(side === 'L' ? -lim.pole[0] : lim.pole[0], lim.pole[1], lim.pole[2]);
  _p.addScaledVector(_n, -_p.dot(_n));
  if (_p.lengthSq() < 1e-8) _p.set(0, 0, -1).addScaledVector(_n, -_n.z);
  _p.normalize();
  _e.copy(_s).addScaledVector(_n, a).addScaledVector(_p, h);
  const hand = _x.copy(_s).addScaledVector(_n, d);
  _u.subVectors(_e, _s).divideScalar(u);
  _fa.subVectors(hand, _e).divideScalar(f);
  const bend = Math.acos(Math.max(-1, Math.min(1, _u.dot(_fa))));
  // 어깨 축: 팔이 -Y로 늘어져 있고 아래팔이 +Z 쪽으로 굽는다 → Y = -위팔, Z = 아래팔의 위팔 수직 성분
  const yc = _u.clone().negate();
  const zc = _fa.clone().addScaledVector(_u, -_fa.dot(_u));
  if (zc.lengthSq() < 1e-8) zc.copy(_p).negate();
  zc.normalize();
  const xc = new THREE.Vector3().crossVectors(yc, zc);
  _m.makeBasis(xc, yc, zc);
  _eu.setFromRotationMatrix(_m, 'ZYX');
  if (side === 'L') { out.shoulderL = -_eu.x; out.shoulderTwistL = -_eu.y; out.shoulderAbdL = _eu.z; out.elbowL = bend; }
  else { out.shoulderR = -_eu.x; out.shoulderTwistR = _eu.y; out.shoulderAbdR = -_eu.z; out.elbowR = bend; }
  lastArm.s.copy(_s); lastArm.e.copy(_e); lastArm.h.copy(hand); lastArm.bend = bend;
  return Math.max(0, want - d);
}

/**
 * 간단한 2관절 팔 IK: 사람 로컬 좌표(발 = 원점, 정면 +Z, 왼쪽 +X, 사람 크기 1 기준)의 목표점에
 * 손(또는 손에서 팔 방향으로 reach만큼 더 뻗은 점 — 손망치 머리)이 닿도록 어깨·팔꿈치 각도를 정한다.
 * 몸통 자세(pelvisY·torsoPitch/Yaw/Roll)는 먼저 정해 두어야 한다. 비틀기는 0 (팔꿈치는 아래·앞으로 굽는다).
 * 반환: 닿지 못한 거리 (m, 0이면 정확히 닿음)
 */
export function armIK(out: Pose, side: 'L' | 'R', tx: number, ty: number, tz: number, reach = 0): number {
  // 사람 로컬 → 몸통 좌표
  toTorso(out, tx, ty, tz, _t);
  let x = _t.x, y = _t.y, z = _t.z;
  // 어깨 기준
  x -= side === 'L' ? BODY.SHOULDER_W : -BODY.SHOULDER_W;
  y -= BODY.SHOULDER_Y;
  const u = BODY.UPPER_ARM, f = BODY.FOREARM + 0.03 + reach;
  const want = Math.hypot(x, y, z);
  const d = Math.max(Math.abs(u - f) + 1e-3, Math.min(u + f - 1e-3, want));
  const miss = Math.max(0, want - d);
  const k = want > 1e-6 ? d / want : 1;
  x *= k; y *= k; z *= k;
  const ce = Math.max(-1, Math.min(1, (d * d - u * u - f * f) / (2 * u * f)));
  const e = Math.acos(ce);
  const h0y = -(u + f * Math.cos(e)), h0z = f * Math.sin(e);
  const r = Math.hypot(x, y);
  // 두 풀이 중 덜 벌리는 쪽
  const zA = Math.atan2(x, -y), zB = Math.atan2(-x, y);
  const useA = Math.abs(zA) <= Math.abs(zB);
  const zr = r < 1e-6 ? 0 : useA ? zA : zB;
  const vy = useA ? -r : r;
  let xr = Math.atan2(z, vy) - Math.atan2(h0z, h0y);
  xr = Math.atan2(Math.sin(xr), Math.cos(xr));
  if (side === 'L') { out.shoulderL = -xr; out.shoulderAbdL = zr; out.shoulderTwistL = 0; out.elbowL = e; }
  else { out.shoulderR = -xr; out.shoulderAbdR = -zr; out.shoulderTwistR = 0; out.elbowR = e; }
  return miss;
}
