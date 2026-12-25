import type { FortId } from '../data/walls';

export type P2 = [number, number];

/** 성벽 구간 (FORT_RULES.segLen마다) */
export interface FortSeg {
  /** 성벽 선 위 시작·끝 거리 (m) */
  s0: number;
  s1: number;
  type: FortId;
  /** 지금 공정 단계 (stages 길이면 완공) · 그 단계 진행 0~1 */
  stage: number;
  work: number;
  /** 이 단계 자재를 받았나 */
  paid?: boolean;
  /** 내구도 (없으면 가득) */
  hp?: number;
  /** 불이 붙어 남은 초 · 그을림 (꺼진 뒤 검게) */
  burn?: number;
  charred?: boolean;
  /** 개축 중: 원래 종류 (공정은 새 종류로 처음부터, 그동안 약하다) */
  from?: FortId;
  /** 성문 자리 (구간 대신 성문) */
  gate?: number;
}

/** 성문 */
export interface FortGate {
  id: number;
  /** 성벽 선 위 가운데 거리 */
  s: number;
  w: number;
  stage: number;
  work: number;
  paid?: boolean;
  hp?: number;
  open: boolean;
  /** 손으로 연/닫은 상태 (자동 열고 닫기를 막는다) */
  manual?: 'open' | 'closed';
  /** 성안에 든 적이 열어젖힌 상태 (적이 곁에 없으면 풀린다) */
  forced?: boolean;
  /** 옹성 (진행 0~1, 없으면 undefined) */
  ong?: number;
  ongPaid?: boolean;
  /** 불이 붙어 남은 초 · 그을림 */
  burn?: number;
  charred?: boolean;
}

/** 치 · 등성 계단 · 망루 (성벽 선 위 거리 + 진행) */
export type FortPartKind = 'chi' | 'stair' | 'mangru';
export interface FortPart {
  kind: FortPartKind;
  /** 성문 곁에 저절로 딸린 계단 (자재 없음) */
  auto?: boolean;
  paid?: boolean;
  s: number;
  /** 0~1 진행 · 내구도 */
  prog: number;
  hp?: number;
}

/** 성벽 한 줄 (닫힌 성 또는 열린 성벽) */
export interface FortLine {
  id: number;
  /** 성벽 선 (1m 간격 표본) */
  pts: P2[];
  closed: boolean;
  /** 처음 고른 종류 */
  type: FortId;
  segs: FortSeg[];
  gates: FortGate[];
  parts: FortPart[];
  /** 해자: 파기 진행 0~1, 구간마다 메운 정도 0~1 (공격 측이 메움) · 목익 */
  moat?: { prog: number; fill: number[]; stakes: boolean };
  /** 녹각 (진행 0~1) */
  nokgak?: number;
  /** 성벽 위 돌무더기 (던질 돌 수) */
  stones?: number;
  /** 수리를 멈춤 (플레이어) */
  noRepair?: boolean;
  /** 지은 세력 (없으면 플레이어) */
  faction?: string;
  /** 공사 순서: 가장 먼저 할 구간 */
  created: number;
}

export interface FortState {
  lines: FortLine[];
  nextId: number;
}

export const emptyForts = (): FortState => ({ lines: [], nextId: 1 });

/** 저장 데이터 → 상태 (예전 세이브: 성벽 없음) */
export function migrateForts(raw: unknown): FortState {
  const r = raw as Partial<FortState> | null | undefined;
  if (!r || !Array.isArray(r.lines)) return emptyForts();
  const lines = r.lines.filter((l) => l && Array.isArray(l.pts) && l.pts.length >= 2 && Array.isArray(l.segs)).map((l) => ({
    ...l,
    gates: Array.isArray(l.gates) ? l.gates : [],
    parts: Array.isArray(l.parts) ? l.parts : [],
  }));
  const maxId = Math.max(0, ...lines.map((l) => l.id), ...lines.flatMap((l) => l.gates.map((g) => g.id)));
  return { lines, nextId: Math.max(r.nextId ?? 1, maxId + 1) };
}
