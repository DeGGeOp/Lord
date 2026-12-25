import type { EngineId } from '../data/siege';

/**
 * 공성 무기 하나 (순수 데이터 — 저장 대상).
 * build 만드는 중 → ready 진에서 대기 → move 밀고 가는 중 → act 쓰는 중(건 사다리·성문 치기·메우기·던지기)
 * down 밀려 넘어짐(비제 · 다시 거는 중) · wreck 부서짐(잔해, 잠시 뒤 사라짐)
 */
export type EngineState = 'build' | 'ready' | 'move' | 'raise' | 'act' | 'down' | 'wreck';
export interface SiegeEngine {
  id: number;
  kind: EngineId;
  camp: number;
  x: number;
  z: number;
  /** 앞쪽 방향 (라디안: atan2(dx, dz)) */
  rot: number;
  state: EngineState;
  /** 제작 단계 · 그 단계 진행 0~1 */
  stage: number;
  work: number;
  hp: number;
  /** 움직이는 사람 (unit id) */
  crew: number[];
  /** 목표: 성벽 id · 선 위 자리 · 성문 id */
  fort?: number;
  s?: number;
  gate?: number;
  /** 상태가 된 뒤 흐른 초 · 다음 동작까지 */
  t: number;
  cd: number;
  /** 불붙어 남은 초 · 밀려 넘어진 횟수 */
  burn?: number;
  falls?: number;
  /** 다음 사람이 오를 때까지 */
  next?: number;
}

/** 공격 군대의 진 */
export interface SiegeCamp {
  id: number;
  faction?: string;
  squads: number[];
  x: number;
  z: number;
  /** 치는 성벽 */
  fort: number;
  wood: number;
  /** 만들 차례 */
  queue: EngineId[];
  phase: 'prep' | 'fill' | 'assault' | 'in';
  /** AI가 스스로 움직이는가 (플레이어 진은 명령을 기다린다) */
  auto: boolean;
  /** 목표 구간 (선 위 자리) · 성문 */
  s: number;
  gate?: number;
  /** 시작한 때 (게임 초) · 불화살 쓰기 · 처음 인원 */
  t: number;
  men0?: number;
  fire?: boolean;
  /** 해자 메우는 중인 구간 */
  /** 베는 나무 노드 · 진행 */
  chop?: { node: number; w: number };
  /** 마지막 목표 (관아 uid) */
  goal?: number;
  /** 도적·왜구: 비제만 */
  raid?: boolean;
  /** 읽기용 계획 글 (AI 관찰) */
  note?: string;
}

export interface SiegeState { camps: SiegeCamp[]; engines: SiegeEngine[]; nextId: number }
export const emptySiege = (): SiegeState => ({ camps: [], engines: [], nextId: 1 });

export function migrateSiege(raw: unknown): SiegeState {
  const r = raw as Partial<SiegeState> | null | undefined;
  if (!r || !Array.isArray(r.engines) || !Array.isArray(r.camps)) return emptySiege();
  return { camps: r.camps, engines: r.engines.filter((e) => e && typeof e.x === 'number'), nextId: Math.max(r.nextId ?? 1, 1, ...r.engines.map((e) => e.id + 1), ...r.camps.map((c) => c.id + 1)) };
}
