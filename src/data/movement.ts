import type { Surface, TravelMode } from './roads';

/**
 * 이동 속도 배율과 길찾기 설정.
 * 속도 = 기본 속도(도보 ECONOMY.walkSpeed, 탈것 vehicles.speed) × 배율. 배율 0 = 통행 불가.
 * 길 효과는 완성된 구간에만 붙는다.
 */
export const MOVEMENT: {
  speed: Record<TravelMode, Record<Surface, number>>;
  slopeBlock: number;
  slopePenalty: number;
  stuck: { dist: number; time: number };
  retry: { max: number; window: number };
  path: { direct: number; longDist: number; roadEntryRadius: number; entryCandidates: number; maxExpand: number; maxPerTick: number; cacheSize: number; exitRings: number; smoothSpan: number; tickMs: number; coarseDist: number; coarse: number; coarseBlock: number; leg: number };
} = {
  speed: {
    foot: { ground: 1.0, small: 1.2, medium: 1.3, large: 1.4 },
    cart: { ground: 0.4, small: 0, medium: 1.0, large: 1.2 },
  },
  /** 이 경사보다 가파르면 지나갈 수 없다 */
  slopeBlock: 0.85,
  /** 경사 비용 가산 (비용 × (1 + 경사 × 값)) */
  slopePenalty: 1.2,
  /** 붙박임: 경로를 따라가는데 이 시간(초) 동안 이 거리(m)도 못 가면 빈 자리로 비켜 서서 경로를 다시 찾는다 */
  stuck: { dist: 0.15, time: 2.5 },
  /** 같은 목표의 길을 window틱(10틱 = 1초) 안에 max번 찾고도 못 닿으면 그 창이 끝날 때까지 다시 찾지 않는다 */
  retry: { max: 4, window: 100 },
  path: {
    /** 이보다 가까운 목표는 길찾기 없이 곧장 (m) */
    direct: 4,
    /** 이보다 먼 길은 길 그래프로 먼저 경로를 잡는다 (m) */
    longDist: 36,
    /** 길에 올라탈 지점을 찾는 반경 (m) */
    roadEntryRadius: 40,
    /** 시작·끝에서 고려할 길 진입점 수 */
    entryCandidates: 6,
    /** 격자 A* 한 번에 펼칠 최대 칸 수 (넘으면 직선) — 0.5m 칸 */
    maxExpand: 150000,
    /** 건물 안에서 바깥 열린 칸을 찾는 고리 수 (칸) */
    exitRings: 48,
    /** 경로 다듬기에서 한 번에 건너뛰는 최대 거리 (m) */
    smoothSpan: 48,
    /** 한 틱 길찾기 시간 예산 (ms) — 넘으면 남은 요청은 다음 틱 */
    tickMs: 6,
    /** 한 틱에 새로 계산할 경로 수 (넘으면 다음 틱) */
    maxPerTick: 24,
    /** 경로 캐시 크기 */
    cacheSize: 600,
    /**
     * 계층형 길찾기 (큰 맵): 이보다 먼 길(m)은 굵은 격자(coarse 칸 = 0.5m × coarse)에서 큰 경로를 먼저 잡고,
     * 그 위를 leg(m)마다 끊어 0.5m 격자로 잇는다. 굵은 칸은 지형만 본다 (물·급경사 비율이 coarseBlock 넘으면 막힘).
     */
    coarseDist: 90,
    coarse: 8,
    coarseBlock: 0.55,
    leg: 40,
  },
};

/** 디버그 속도 비교: 줄 길이·간격 (m), 도착 후 쉬는 시간 (초) */
export const SPEED_TEST = { length: 60, gap: 7, pause: 2 };
