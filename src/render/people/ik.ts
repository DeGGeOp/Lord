import type { Pose } from './Pose';
import { BODY } from './Rig';

/**
 * 간단한 2관절 팔 IK: 사람 로컬 좌표(발 = 원점, 정면 +Z, 왼쪽 +X, 사람 크기 1 기준)의 목표점에
 * 손(또는 손에서 팔 방향으로 reach만큼 더 뻗은 점 — 손망치 머리)이 닿도록 어깨·팔꿈치 각도를 정한다.
 * 몸통 자세(pelvisY·torsoPitch/Yaw/Roll)는 먼저 정해 두어야 한다. 비틀기는 0 (팔꿈치는 아래·앞으로 굽는다).
 * 반환: 닿지 못한 거리 (m, 0이면 정확히 닿음)
 */
export function armIK(out: Pose, side: 'L' | 'R', tx: number, ty: number, tz: number, reach = 0): number {
  // 골반 → 몸통 좌표 (몸통 회전 YXZ의 역)
  let x = tx, y = ty - (BODY.PELVIS_H + out.pelvisY), z = tz - out.pelvisZ;
  let c = Math.cos(-out.torsoYaw), s = Math.sin(-out.torsoYaw);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(-out.torsoPitch); s = Math.sin(-out.torsoPitch);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(-out.torsoRoll); s = Math.sin(-out.torsoRoll);
  [x, y] = [x * c - y * s, x * s + y * c];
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
