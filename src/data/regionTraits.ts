import type { PlotTypeId } from './plots';

/**
 * 산악 지역 보완 (관북·관동): 평지가 적은 대신 숲·사냥감·광맥이 많고 고갯길을 지키기 좋다.
 * 광맥 확률은 data/regions ORE_BONUS. 값은 놀이에 맞춘 추정 — 여기 없는 지역은 모두 기본(1).
 */
export interface RegionTraits {
  /** 산비탈·숲에 더 자라는 나무 (맵 나무 수의 몫). 지을 땅을 가리지 않게 평지에는 더하지 않는다 */
  extraTrees: number;
  /** 뭍짐승 수용력 배율 (data/land animals에 더 곱한다) */
  game: number;
  /** 부지 최소 넓이 배율 (좁은 골짜기 마을) */
  plotMin: Partial<Record<PlotTypeId, number>>;
  /** 고갯길 방어: 지키는 쪽 힘 배율 — 자동 전투(고을로 드는 길이 모두 고개) / 실제 전투(뭍길 관문에서 passRange m 안) */
  passDefense: number;
  passRange: number;
  /** 간추린 셈(적 AI)의 일 소출 배율 */
  jobs: Record<string, number>;
}

const NONE: RegionTraits = { extraTrees: 0, game: 1, plotMin: {}, passDefense: 1, passRange: 0, jobs: {} };

const TRAITS: Record<string, RegionTraits> = {
  gwanbuk: {
    extraTrees: 0.2, game: 1.25,
    plotMin: { commoner: 0.8, gentry: 0.85, dryfield: 0.6, paddy: 0.6, hwajeon: 0.6, public: 0.8 },
    passDefense: 1.15, passRange: 130, jobs: { lumber_camp: 1.05, hunting_lodge: 1.05 },
  },
  gwandong: {
    extraTrees: 0.2, game: 1.3,
    plotMin: { commoner: 0.8, gentry: 0.85, dryfield: 0.6, paddy: 0.6, hwajeon: 0.6, public: 0.8 },
    passDefense: 1.35, passRange: 130, jobs: { lumber_camp: 1.2, hunting_lodge: 1.2 },
  },
};

export const traitsOf = (region?: string): RegionTraits => TRAITS[region ?? ''] ?? NONE;

/** 더 자라는 나무: 이 비탈(높이/거리) 사이에만 · 숲 노이즈 문턱 */
export const EXTRA_TREES = { slope: [0.2, 0.9] as [number, number], maxHeight: 60, noise: -0.02 };
