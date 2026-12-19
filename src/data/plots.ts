import type { ResourceId } from './resources';

/**
 * 건축 부지.
 * 길을 따라 부지를 잡고 그 안에 건물을 짓는다. 넓이 단위는 ㎡(= 칸).
 */
export type PlotTypeId = 'commoner' | 'gentry' | 'work';
export type WallId = 'none' | 'fence' | 'stonewall';

export interface PlotType {
  id: PlotTypeId;
  name: string;
  /** 최소 넓이 (㎡) */
  minArea: number;
  /** 필요한 담장 (이 등급 이상) */
  minWall: WallId;
  /** 거주 부지 (가구가 산다) */
  residential: boolean;
  /** 지도 위 오버레이·경계선 색 */
  color: number;
}

export const PLOT_TYPES: PlotType[] = [
  { id: 'commoner', name: '민가 부지', minArea: 80, minWall: 'none', residential: true, color: 0xe0c070 },
  { id: 'gentry', name: '양반가 부지', minArea: 200, minWall: 'stonewall', residential: true, color: 0xb070d0 },
  { id: 'work', name: '생산 부지', minArea: 0, minWall: 'none', residential: false, color: 0x70a8d8 },
];
export const plotType = (id: PlotTypeId) => PLOT_TYPES.find((t) => t.id === id) ?? PLOT_TYPES[0];

/** 담장 등급 순서 (뒤로 갈수록 높다) */
export const WALL_ORDER: WallId[] = ['none', 'fence', 'stonewall'];
export const wallRank = (w: WallId) => WALL_ORDER.indexOf(w);

export const PLOT_RULES = {
  /** 길 가장자리에서 부지 정면까지 띄우는 거리 (m) */
  frontGap: 0.3,
  /** 부지 그리기: 길 가운데선에서 이 거리(+길 폭 절반) 안을 눌러야 시작 */
  pickRoad: 4,
  /** 정면 폭 최소 (m), 깊이 최소·최대 (m) */
  minFront: 4,
  minDepth: 6,
  maxDepth: 40,
  /** 정면·뒷면 점 간격 (m) — 곡선 길을 따라간다 */
  sampleStep: 2,
  /** 자동 분할 폭: 기본·최소·최대·휠 한 칸 (m) */
  split: { width: 16, min: 8, max: 40, step: 1 },
  /** 건물은 부지 경계에서 이만큼 안쪽에 (담장 자리, m) */
  buildMargin: 0.8,
  /** 부지 없이 놓은 건물에 자동으로 만드는 부지: 건물(마당·출입로 포함) 둘레 여유, 길 쪽으로 늘이는 최대 거리 (m) */
  autoMargin: 1.5,
  autoReach: 10,
  /** 모서리 말뚝 높이 (m), 경계선 띄우기 (m) */
  stakeHeight: 0.9,
  lineLift: 0.12,
  /** 오버레이 투명도 */
  overlayOpacity: 0.32,
};

/** 담장 공정 한 단계: 1m당 노동·자재 */
export interface WallStage { id: string; name: string; workPerM: number; materialsPerM: Partial<Record<ResourceId, number>> }

export interface WallDef {
  id: WallId;
  name: string;
  /** 구간 길이 (m) — 구간마다 따로 진행 */
  segLen: number;
  stages: WallStage[];
  /** 문: 폭 (m), 노동·자재, 이름 */
  gate: { name: string; width: number; work: number; materials: Partial<Record<ResourceId, number>> };
  /** 높이 (m), 두께 (m), 경계에서 안쪽으로 들인 거리 (m) */
  height: number;
  thickness: number;
  inset: number;
}

export const WALLS: WallDef[] = [
  { id: 'none', name: '없음', segLen: 3, stages: [], gate: { name: '', width: 0, work: 0, materials: {} }, height: 0, thickness: 0, inset: 0 },
  {
    id: 'fence', name: '나무 울타리', segLen: 3, height: 1.1, thickness: 0.12, inset: 0.35,
    stages: [
      { id: 'posts', name: '말뚝 박기', workPerM: 0.8, materialsPerM: { wood: 0.15 } },
      { id: 'rails', name: '가로대', workPerM: 0.6, materialsPerM: { wood: 0.12 } },
      { id: 'weave', name: '싸리 엮기', workPerM: 1.2, materialsPerM: { wood: 0.1 } },
    ],
    gate: { name: '사립문', width: 1.6, work: 4, materials: { wood: 1 } },
  },
  {
    id: 'stonewall', name: '돌담', segLen: 3, height: 1.6, thickness: 0.55, inset: 0.45,
    stages: [
      { id: 'base', name: '기초 다지기', workPerM: 1, materialsPerM: {} },
      { id: 'course1', name: '돌 쌓기 (1켜)', workPerM: 1.4, materialsPerM: { stone: 0.5 } },
      { id: 'course2', name: '돌 쌓기 (2켜)', workPerM: 1.4, materialsPerM: { stone: 0.5 } },
      { id: 'course3', name: '돌 쌓기 (3켜)', workPerM: 1.4, materialsPerM: { stone: 0.4 } },
      { id: 'cap', name: '담 지붕 얹기', workPerM: 1, materialsPerM: { straw: 0.3 } },
    ],
    gate: { name: '나무 대문', width: 2.4, work: 10, materials: { wood: 3 } },
  },
];
export const wallDef = (id: WallId) => WALLS.find((w) => w.id === id) ?? WALLS[0];

export const WALL_RULES = {
  /** 담장마다 붙는 가상 인부 수 (건물 공사와 같은 배속·자동 공급) */
  crew: 2,
  /** 문 위치를 옮길 때 클릭이 경계에서 이 거리 안이어야 (m) */
  gatePick: 4,
};

export const WALL_LOOK = {
  /** 담 지붕: 양반가는 기와, 그 밖은 이엉(볏짚) */
  capByPlot: { gentry: 'tile', commoner: 'thatch', work: 'thatch' } as Record<PlotTypeId, 'tile' | 'thatch'>,
  /** 울타리 말뚝 간격 (m), 돌 크기 (m) */
  postGap: 1,
  stone: 0.32,
  colors: { post: 0x6e5236, rail: 0x7d6040, wattle: 0x8f7a52, stone: 0x9a948a, stoneDark: 0x7f7a72, base: 0x8a7556, thatch: 0xc2a462, tile: 0x4d4f55, gate: 0x6a4a2e },
  /** 공정 중 구간 표시 (아직 안 지은 구간의 바닥 줄) */
  planned: 0xf0e0b0,
};
