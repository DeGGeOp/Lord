import { bootParams } from '../core/Boot';

/**
 * 맵 크기 (데이터).
 * - size: 한 변 길이(m). 맵은 (-size/2 .. size/2). 예전(v12 전) 세이브는 480m
 * - cell: 지형 높이맵 격자 간격(m)
 * 개발용: 주소에 ?map=480 을 붙이면 그 크기로 (측정·비교용)
 */
export const MAP = {
  size: 960,
  cell: 2,
  /** 지형 청크: 한 변 칸 수 (cell × chunk = 96m). LOD 간격(1·2·4·8)이 나누어떨어지게 */
  chunk: 48,
  /**
   * 지형 LOD: 카메라에서 청크까지 거리(m)가 dist 미만이면 step 칸마다 정점 하나.
   * 바꿀 때 한 프레임에 rebuildPerFrame 청크까지만 다시 만든다 (끊김 방지).
   */
  lod: [
    { dist: 200, step: 1 },
    { dist: 420, step: 2 },
    { dist: 800, step: 4 },
    { dist: Infinity, step: 8 },
  ] as { dist: number; step: number }[],
  rebuildPerFrame: 3,
  /** 자연물 청크 (m) — 청크마다 InstancedMesh, 이 거리 밖은 단순한 모양 */
  natureChunk: 96,
  natureFar: 260,
  /** 나무·바위 수: 맵 넓이 1만㎡당 (480m 맵에서 나무 3200·바위 420이던 밀도) */
  treesPer10k: 139,
  rocksPer10k: 18.2,
  /** 카메라: 가장 멀리 (맵 한 변 × 배율), 이동 속도 배율 (멀수록 빠르게) */
  camera: {
    maxDistanceK: 1.05, panSpeed: 1,
    /** 가장 가까이: 보는 자리까지 거리 (m), 지면에서 높이 (m), 이보다 가까운 면은 그리지 않는 거리 (m) */
    minDistance: 6, minHeight: 3, near: 0.5,
    /** 건물 충돌: 벽·지붕에서 띄우는 거리, 이 거리부터 지붕 위로 넘어가기 시작 (m) */
    guard: { margin: 0.9, soft: 1.6 },
  },
};

/** 예전 세이브(맵 크기 기록 없음)의 맵 크기 */
export const LEGACY_MAP_SIZE = 480;

/** 이번 세상의 맵 크기 (core/Boot: 세이브 불러오기·개발용 주소 값이 먼저) */
export function mapSize(): number {
  return bootParams().map ?? MAP.size;
}
