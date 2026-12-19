/** 자원 노드 (나무, 바위). 순수 데이터 — 저장 대상. */
export type ResourceNodeKind = 'tree' | 'rock';

export interface ResourceNode {
  id: number;
  kind: ResourceNodeKind;
  /** 나무: 0 소나무 / 1 활엽수, 바위: 0 */
  variant: number;
  x: number;
  z: number;
  rot: number;
  scale: number;
  /** 남은 채집량 */
  amount: number;
  /** 처음 양 (크기가 줄어드는 단계 계산용, 없으면 amount를 처음 양으로 본다) */
  max?: number;
}
