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
  path: { direct: number; longDist: number; roadEntryRadius: number; entryCandidates: number; maxExpand: number; maxPerTick: number; cacheSize: number };
} = {
  speed: {
    foot: { ground: 1.0, small: 1.2, medium: 1.3, large: 1.4 },
    cart: { ground: 0.4, small: 0, medium: 1.0, large: 1.2 },
  },
  /** 이 경사보다 가파르면 지나갈 수 없다 */
  slopeBlock: 0.85,
  /** 경사 비용 가산 (비용 × (1 + 경사 × 값)) */
  slopePenalty: 1.2,
  path: {
    /** 이보다 가까운 목표는 길찾기 없이 곧장 (m) */
    direct: 4,
    /** 이보다 먼 길은 길 그래프로 먼저 경로를 잡는다 (m) */
    longDist: 36,
    /** 길에 올라탈 지점을 찾는 반경 (m) */
    roadEntryRadius: 40,
    /** 시작·끝에서 고려할 길 진입점 수 */
    entryCandidates: 6,
    /** 격자 A* 한 번에 펼칠 최대 칸 수 (넘으면 직선) */
    maxExpand: 24000,
    /** 한 틱에 새로 계산할 경로 수 (넘으면 다음 틱) */
    maxPerTick: 24,
    /** 경로 캐시 크기 */
    cacheSize: 600,
  },
};

/** 디버그 속도 비교: 줄 길이·간격 (m), 도착 후 쉬는 시간 (초) */
export const SPEED_TEST = { length: 60, gap: 7, pause: 2 };
