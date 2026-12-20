import { PIT } from '../data/quarryPit';
import type { P2 } from '../core/geom';

/**
 * 채석 구덩이. 순수 데이터 — 저장 대상.
 * 로컬 좌표: x = 가로(w), z = 세로(d), 가운데가 원점. 계단은 stair 쪽 벽 (0 +z, 1 −z, 2 +x, 3 −x).
 */
export interface PitState {
  uid: number;
  /** 이 구덩이를 쓰는 채석장 (철거되면 null — 구덩이는 남되 일하지 않는다) */
  quarry: number | null;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  /** 가장자리 땅 높이 (네 모서리 중 낮은 쪽) — 바닥 = rimY − 깊이 */
  rimY: number;
  stair: number;
  /** 공정: 0 경계 표시 / 1 파 내려가기 / 2 발판 계단 / 3 완공 */
  stage: number;
  /** 지금 단계에 들인 노동 */
  work: number;
  /** 지금 단계 자재를 창고에서 꺼냈는가 */
  paid?: boolean;
  /** 캐낸 석재 */
  mined: number;
  reserve: number;
}

export const PIT_DONE = PIT.stages.length;

/** 지금 깊이 (공정·캐낸 양으로 정해짐 — 단계로 끊어서) */
export function pitDepth(p: PitState): number {
  if (p.stage < 1) return 0;
  if (p.stage === 1) {
    const s = PIT.stages[1].steps ?? 4;
    return PIT.depth * Math.floor((p.work / PIT.stages[1].work) * s) / s;
  }
  const k = Math.min(PIT.deepen.steps, Math.floor((p.mined / Math.max(1, p.reserve)) * (PIT.deepen.steps + 1)));
  return PIT.depth + k * PIT.deepen.per;
}

/** 깎인 벽 단 수 (깊어진 단계) */
export function pitBench(p: PitState): number {
  if (p.stage < PIT_DONE) return 0;
  return Math.min(PIT.deepen.steps, Math.floor((p.mined / Math.max(1, p.reserve)) * (PIT.deepen.steps + 1)));
}

/** 지금 크기 (깊어질 때마다 벽이 deepen.cut씩 바깥으로 깎여 나간다) */
export function pitDims(p: PitState): { w: number; d: number } {
  const e = pitBench(p) * PIT.deepen.cut * 2;
  return { w: p.w + e, d: p.d + e };
}

export const pitDepleted = (p: PitState) => p.stage >= PIT_DONE && p.mined >= p.reserve - 1e-6;

/** 로컬 → 월드 */
export function pitW(p: Pick<PitState, 'x' | 'z' | 'rot'>, lx: number, lz: number): P2 {
  const c = Math.cos(p.rot), s = Math.sin(p.rot);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
}
/** 월드 → 로컬 */
export function pitL(p: Pick<PitState, 'x' | 'z' | 'rot'>, x: number, z: number): P2 {
  const c = Math.cos(p.rot), s = Math.sin(p.rot);
  const dx = x - p.x, dz = z - p.z;
  return [dx * c - dz * s, dx * s + dz * c];
}

/** 계단 벽의 바깥 방향 (로컬) */
export function stairN(p: Pick<PitState, 'stair'>): P2 {
  return [[0, 1], [0, -1], [1, 0], [-1, 0]][p.stair] as P2;
}

/**
 * 계단 (로컬): 위 끝(벽 선 위)·아래 끝, 벽을 따르는 방향(t), 바깥 방향(n), 단 수.
 * 계단은 벽에 수직으로 구덩이 안쪽을 향해 내려가며, 벽의 한쪽 모서리 가까이에 놓인다.
 */
export function stairGeom(p: Pick<PitState, 'w' | 'd' | 'stair'>, depth: number) {
  const S = PIT.stairs;
  const n = stairN(p);
  const alongX = n[1] !== 0;
  const wallLen = alongX ? p.w : p.d, half = alongX ? p.d / 2 : p.w / 2;
  const t: P2 = alongX ? [1, 0] : [0, 1];
  const off = -wallLen / 2 + S.inset + S.width / 2;
  const steps = Math.max(1, Math.ceil(depth / S.rise));
  const run = steps * S.tread;
  const top: P2 = [n[0] * half + t[0] * off, n[1] * half + t[1] * off];
  const bot: P2 = [top[0] - n[0] * run, top[1] - n[1] * run];
  return { n, t, top, bot, run, steps, width: S.width };
}

/** 사각형 네 모서리 (로컬) */
export function pitCorners(p: Pick<PitState, 'w' | 'd'>): P2[] {
  const a = p.w / 2, b = p.d / 2;
  return [[-a, -b], [a, -b], [a, b], [-a, b]];
}
