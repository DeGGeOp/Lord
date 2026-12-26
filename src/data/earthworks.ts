import type { ResourceId } from './resources';

/**
 * 비탈 다루기: 축대 · 땅 깎기 · 높은 기단 · 계단식 논밭 · 화전.
 * 숫자는 모두 여기서 고친다. 높이·비탈 한도와 돌·노동 값은 놀이에 맞춘 추정이다.
 */
export type EarthKind = 'terrace' | 'grade' | 'paddy';
export type EarthAct = 'dig' | 'lay' | 'haul' | 'ram';
export interface EarthStage { id: 'base' | 'courses' | 'fill'; name: string; act: EarthAct }

export const EARTH_STAGES: Record<EarthKind, EarthStage[]> = {
  terrace: [
    { id: 'base', name: '기초 파기', act: 'dig' },
    { id: 'courses', name: '돌 켜 쌓기', act: 'lay' },
    { id: 'fill', name: '뒤채움', act: 'haul' },
  ],
  grade: [
    { id: 'base', name: '높은 곳 깎기', act: 'dig' },
    { id: 'fill', name: '낮은 곳 메우기', act: 'ram' },
  ],
  paddy: [
    { id: 'base', name: '계단 자리 파기', act: 'dig' },
    { id: 'courses', name: '돌단 쌓기', act: 'lay' },
    { id: 'fill', name: '흙 채우고 고르기', act: 'haul' },
  ],
};

export const EARTH_RULES = {
  terrace: {
    name: '축대',
    /** 터의 한 변 최소 (m) · 넓이 (㎡) */
    minSide: 4, minArea: 24, maxArea: 700,
    /** 돌벽 높이 한도 · 뒤쪽 산을 깎는 깊이 한도 (m) */
    maxWall: 3, maxCut: 4,
  },
  grade: {
    name: '땅 깎기',
    minSide: 5, minArea: 36, maxArea: 1600,
    /** 돌 없이 메우므로 낮은 쪽은 조금만 돋운다 */
    maxFill: 1.2, maxCut: 6,
  },
  /** 계단식 논밭: 논·밭 부지를 그으면 저절로 나뉜다 */
  paddy: {
    name: '계단식 논밭', tech: 'terrace_field',
    /** 한 단 높이 (이쯤으로 나눈다) · 한도 (m) · 한 단의 최소 폭 (m) */
    riser: 0.9, maxWall: 2.6, minStrip: 3, maxCut: 2.5,
    /** 이보다 가파르면 계단으로도 못 만든다 (평균 비탈) */
    maxSlope: 0.7,
  },
  /** 휠 한 칸에 터 높이를 바꾸는 양 (m) */
  step: 0.25,
  /** 이보다 낮은 턱에는 돌벽을 세우지 않는다 · 이보다 높은 벽은 사람이 못 넘는다 (m) */
  wallMin: 0.28, wallBlock: 0.6,
  /** 땅속에 묻는 기초 깊이 (m) */
  footing: 0.35,
  /** 깎인 산비탈의 기울기 (높이 / 거리) · 비탈을 다듬는 가장 먼 거리 (m) */
  bank: 1.15, bankReach: 9,
  /** 돌벽 1㎡당 석재 */
  stonePerM2: 0.5,
  /** 흙 1㎥ = '흙' 자원 얼마 (남으면 창고로, 모자라면 창고에서) */
  clayPerM3: 0.12,
  /** 노동: 깎기·메우기 1㎥당, 돌 쌓기 1㎡당 (일꾼·초) */
  work: { cut: 9, fill: 5, stone: 26, min: 120 },
  /** 지형을 몇 번에 나눠 깎나 */
  steps: 8,
  /** 허물면 돌려받는 돌의 몫 */
  salvage: 0.5,
  /** 돌계단: 이보다 높은 축대 앞에 저절로 (폭 · 기울기 = 높이/거리 · 가장 긴 거리 m) */
  stair: { from: 0.6, width: 1.8, slope: 0.85, maxRun: 7, rise: 0.21 },
  /** 공사 인부 (그림) */
  crew: 7,
};

/** 높은 기단: 보통 규칙으로 안 되는 조금 더 가파른 자리 */
export const PODIUM = {
  maxSlope: 0.75,
  /** 터 안 가장 높은 땅과 낮은 땅의 차이 (m) */
  maxRise: 2.6,
  /** 뒤쪽 땅은 이만큼 깎아 묻는다 (m) */
  bury: 0.1,
  /** 기단 옆면 1㎡당 더 드는 석재 · 노동 */
  stonePerM2: 0.55, workPerM2: 1.2,
};

/** 논·밭을 그대로 일굴 수 있는 평균 비탈 (이보다 가파르면 계단식 논밭) */
export const FIELD_SLOPE = { paddy: 0.16, dryfield: 0.3 };

/** 화전: 숲을 태워 일구는 밭 (처음부터) */
export const SWIDDEN = {
  /** 평균 비탈 한도 */
  maxSlope: 0.8,
  /** 나무 베어 눕히기 · 태우기에 걸리는 날 */
  cutDays: 0.35, burnDays: 0.3,
  /** 땅심 (1 = 갓 태운 밭): 거둘 때마다 줄고, 일꾼을 빼 묵히면 하루에 이만큼 돌아온다 */
  lossPerHarvest: 0.16, restPerDay: 0.03, min: 0.15,
  /** 태운 나무 한 그루가 보태는 처음 땅심 · 그 한도 */
  ashPerTree: 0.02, max: 1.25,
  /** 밭에 견준 수확 · 일 (땅심 1일 때) */
  yield: 0.75, work: 0.65,
  /** 땅심이 이 아래면 '지친 땅' 표시 */
  tired: 0.45,
};

/** 팔도의 다른 세력 (간추린 셈): 비탈을 만나면 쓰는 방법 */
export const AI_SLOPE = {
  /** 평지 한도 — 논밭 · 건물 */
  field: 0.1, building: 0.16,
  /** 화전 · 계단식 논밭(배운 뒤) · 축대나 높은 기단 위 건물의 비탈 한도 */
  swidden: 0.6, terraced: 0.4, podium: 0.32,
  /** 축대·높은 기단에 더 드는 석재 · 계단식 논밭의 석재 */
  podiumCost: { stone: 8 } as Partial<Record<ResourceId, number>>,
  terraceCost: { stone: 12 } as Partial<Record<ResourceId, number>>,
};
