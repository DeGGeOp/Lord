import type { ResourceId } from '../data/resources';

export type BuildingStatus = 'building' | 'stalled' | 'complete';

/** 건물 상태. 순수 데이터 — 그대로 JSON 저장된다. */
export interface BuildingState {
  uid: number;
  defId: string;
  owner: string;
  x: number;
  z: number;
  /** 0~3 (90도 단위) */
  rot: number;
  /** 터를 고른 지면 높이 */
  baseY: number;
  /** 진행 중인 단계 인덱스 (def.stages 기준, 길이와 같으면 완공) */
  stageIndex: number;
  /** 현재 단계에 투입된 노동량 */
  stageWork: number;
  /** 현재 단계에 반입된 자재 */
  delivered: Partial<Record<ResourceId, number>>;
  /** 현재 투입된 일꾼 id (3단계부터 사용) */
  workers: number[];
  /** 2단계 임시: 가상 인부 수 */
  crew: number;
  status: BuildingStatus;
  /** 자재가 막혀 노동이 멈춘 누적 시간 (짧은 대기는 '자재 부족'으로 보지 않음) */
  stallTime: number;
}
