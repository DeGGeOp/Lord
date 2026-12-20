/** 자원 노드 (나무, 바위). 순수 데이터 — 저장 대상. */
export type ResourceNodeKind = 'tree' | 'rock';

/**
 * 나무 상태 (없으면 서 있음):
 *  felled 쓰러짐 — cuts(자른 곳 수)가 다 차면 원목 토막(logs)이 땅에 남는다
 *  stump 그루터기 / sapling 묘목(다시 자라기 옵션) / gone 치워짐 (건물·길·부지)
 */
export type TreeState = 'stand' | 'felled' | 'stump' | 'sapling' | 'gone';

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
  /** (나무) 상태 */
  state?: TreeState;
  /** (쓰러진 나무) 쓰러진 방향 (라디안, x = cos, z = sin) */
  fall?: number;
  /** (쓰러진 나무) 가지치기·토막내기로 자른 곳 수 (다 자르면 원목 토막) */
  cuts?: number;
  /** (쓰러진 나무) 땅에 남은 원목 토막 수 */
  logs?: number;
  /** (그루터기·묘목) 다시 자라기 경과 (초) */
  grow?: number;
}

/** 서 있는 나무인가 (예전 세이브: state 없음 + amount > 0) */
export const standing = (n: ResourceNode) => n.kind === 'tree' && (n.state ?? 'stand') === 'stand' && n.amount > 0;

/** 땅 위에 무엇이든 남아 있는가 (바위: 남은 양 / 나무: 서 있음·쓰러짐·그루터기·묘목) */
export const present = (n: ResourceNode) => (n.kind === 'tree' && n.state ? n.state !== 'gone' : n.amount > 0);
