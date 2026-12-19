import type { ShapeKind } from '../systems/ShapeIndex';

/** 다각형 점유·겹침 규칙 */
export const OCCUPY_RULES = {
  /** 기단 바깥 몸채 여유 (m) */
  coreMargin: 0.3,
  /** 소품 둘레 여유 */
  propMargin: 0.1,
  /** 처마 끝 바깥 여유 */
  eaveMargin: 0.2,
  /** 공간 해시 칸 (m) */
  bucket: 8,
  /** 경사·높이 샘플 간격 (m) */
  sampleStep: 1,
  /** 몸채 안 샘플의 최대 경사 / 터 높이와 차이 */
  maxSlope: 0.5,
  maxHeightDiff: 1.6,
  /** 물가로 보는 높이 */
  waterHeight: 0.15,
  /** 맵 가장자리 여유 */
  edgeMargin: 4,
  /**
   * 겹침 규칙: 새 건물의 [몸채|처마|출입로]가 기존의 무엇과 겹치면 안 되는가.
   * 처마끼리·처마와 길·담장은 겹쳐도 된다 (지붕은 높이 떠 있다). 처마가 남의 몸채에 걸리면 지붕이 벽을 뚫는다.
   */
  blocks: {
    core: ['core', 'eave', 'clear', 'wall', 'road', 'node'],
    eave: ['core'],
    clear: ['core', 'wall'],
  } as Record<'core' | 'eave' | 'clear', ShapeKind[]>,
  /** 나무·바위 노드 반지름 (몸채와 겹치면 안 됨 — 배치하면 치운다면 nodeBlocks: false) */
  nodeRadius: { tree: 0.6, rock: 1.2 } as Record<string, number>,
  /** 노드가 배치를 막는가 (false면 지을 때 치운다 — 지금 동작) */
  nodeBlocks: false,
};

/** 건물 회전 */
export const ROTATION = {
  /** 설정에서 고르는 회전 단위 (도, 0 = 자유) */
  steps: [90, 45, 15, 5, 0],
  defaultStep: 15,
  /** '자유'일 때 R 한 번에 도는 각 */
  freeKeyStep: 15,
  /** R을 누른 채 마우스로 돌릴 때 화면 1px당 각 (도) */
  dragPerPx: 0.6,
  /** 고스트 출입구가 길에서 이 거리 안이면 길 방향으로 스냅 (m) */
  roadSnapDist: 6,
};

/** 길찾기 격자 */
export const PATH_GRID = {
  /** 칸 크기 (m) */
  cell: 0.5,
  /** 사람 반경 — 장애물을 이만큼 부풀려 칠한다 (좁은 틈 끼임 방지) */
  agentRadius: 0.25,
};
