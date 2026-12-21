import type { Habitat } from '../data/species';

/** 한 종의 개체 수 */
export interface SpeciesPop {
  /** 현재 개체 수 (소수 — 표시는 내림) */
  n: number;
  /** 수용력 */
  cap: number;
  /** 멸종한 시각 (날) — 있으면 멸종 상태 */
  extinctAt?: number;
  /** 재등장 시계 (날, 이웃이 많으면 빨리 찬다) */
  back?: number;
}

/**
 * 서식 구역 (땅: 숲·산 / 물: 강 구간). 저장 대상.
 * 다각형은 맵에서 다시 만들 수 있지만 저장해 둔다 (생성 규칙이 바뀌어도 세이브는 그대로).
 */
export interface HabitatZone {
  id: number;
  kind: Habitat;
  name: string;
  poly: [number, number][];
  cx: number;
  cz: number;
  /** 넓이 (㎡) */
  area: number;
  pop: Record<string, SpeciesPop>;
  /** 마지막으로 잡은 시각 (날) */
  lastTaken: number;
  /** 마지막으로 잡은 뒤 흐른 생태 시간 (날, 생태 배속 반영) — 휴식 회복 판정 */
  rest: number;
  /** 최근 잡힌 기록 [지난 생태 날, 종, 수] — ECOLOGY.takenWindow 안만 남긴다 */
  taken: [number, string, number][];
  /** 강 구간 번호 (물 구역) */
  seg?: number;
}
