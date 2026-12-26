import type { ResourceId } from './resources';
import type { LaborKind } from './labor';

/**
 * 건축 부지.
 * 길을 따라 부지를 잡고 그 안에 건물을 짓는다. 넓이 단위는 ㎡(= 칸).
 */
export type PlotTypeId = 'commoner' | 'gentry' | 'work' | 'dryfield' | 'paddy' | 'hwajeon' | 'camp' | 'public';
export type WallId = 'none' | 'fence' | 'lowstone' | 'stonewall';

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
  /** 경작지 (건물을 지을 수 없음, 이랑·논두렁으로 채워 그린다 — 생산 규칙은 경제 단계) */
  field?: 'furrow' | 'paddy';
  /** 이 부지에서 하는 일의 노동 종류 (data/labor — 논·밭 = 농사) */
  labor?: LaborKind;
  /** 임시 거처 (움막): 부지 도구·패널에 안 나오고, 아이가 생기지 않고, 민가가 생기면 비운다 (data/startConditions hut) */
  temporary?: boolean;
}

export const PLOT_TYPES: PlotType[] = [
  { id: 'commoner', name: '민가 부지', minArea: 80, minWall: 'none', residential: true, color: 0xe0c070 },
  { id: 'gentry', name: '양반가 부지', minArea: 470, minWall: 'stonewall', residential: true, color: 0xb070d0 },
  { id: 'work', name: '생산 부지', minArea: 0, minWall: 'none', residential: false, color: 0x70a8d8 },
  { id: 'dryfield', name: '밭', minArea: 60, minWall: 'none', residential: false, color: 0xb08a50, field: 'furrow', labor: 'farming' },
  { id: 'paddy', name: '논', minArea: 120, minWall: 'none', residential: false, color: 0x6fb0a8, field: 'paddy', labor: 'farming' },
  // 화전: 가파른 숲을 태운 밭 (data/earthworks SWIDDEN — 처음부터)
  { id: 'hwajeon', name: '화전', minArea: 80, minWall: 'none', residential: false, color: 0xc07a48, field: 'furrow', labor: 'farming' },
  // 공공 부지: 서당·연무장(나중에 향교·서원·관청). 담장 없음 허용 — 건물이 plotWall로 정한다
  { id: 'public', name: '공공 부지', minArea: 150, minWall: 'none', residential: false, color: 0xd08a5a },
  { id: 'camp', name: '임시 거처', minArea: 0, minWall: 'none', residential: true, color: 0xc8a878, temporary: true },
];
/** 부지 도구·패널에서 고를 수 있는 종류 (임시 거처 제외) */
export const PICKABLE_PLOTS = PLOT_TYPES.filter((t) => !t.temporary);
export const plotType = (id: PlotTypeId) => PLOT_TYPES.find((t) => t.id === id) ?? PLOT_TYPES[0];

/** 담장 등급 순서 (뒤로 갈수록 높다) */
export const WALL_ORDER: WallId[] = ['none', 'fence', 'lowstone', 'stonewall'];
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
  /** 정면 점 간격 (m) — 곡선 길을 따라간다 */
  sampleStep: 1,
  /** 곡선 변을 나누는 길이 (m) — 넓이·담장·판정은 이 꺾은선으로 */
  curveStep: 1,
  /** 가장 좁은 곳의 최소 폭 (m) */
  minWidth: 3,
  /** 길에 닿았다고 보는 거리: 부지 경계에서 길 가장자리까지 (m) */
  touchRoad: 1,
  /** 핸들을 잡는 거리 (m) */
  handlePick: 1.3,
  /** 꼭짓점 찍기 그리기 (4점 사각형) */
  draw: {
    /** 부지 꼭짓점 수 — 이만큼 찍으면 닫혀서 확정 */
    quadVerts: 4,
    /** 이웃 부지 꼭짓점·변, 길 가장자리 스냅 반경 (화면 픽셀) */
    snapPx: 12,
    /** 스냅 반경의 하한·상한 (m) — 너무 멀리·가까이 볼 때 */
    snapMin: 0.4,
    snapMax: 3,
    /** Shift 각도 스냅 단위 (도) — 직전 변 기준 */
    angleStep: 90,
    /** 직전 점과 이만큼 가까운 클릭은 무시 (m) */
    minSeg: 0.3,
    /** 같은 길 가장자리 두 점 사이를 길 곡선으로 잇는 최소 길이 (m) */
    followMin: 1,
    /** 공유 변 판정: 이웃 부지 경계에서 이 거리 안 (m) */
    shareTol: 0.15,
    /** 길이 바뀐 뒤 길 변 양 끝을 새 길에 다시 붙이는 허용 거리 (m) */
    refit: 0.5,
  },
  /** 이웃 부지와 맞댄 변은 이만큼 안쪽으로 줄여 겹침을 본다 (m) */
  touchTol: 0.05,
  /** 예전 세이브의 촘촘한 뒷변 점을 줄이는 허용 오차 (m) */
  simplify: 0.3,
  /** 자동 분할 폭: 기본·최소·최대·휠 한 칸 (m) */
  split: { width: 16, min: 8, max: 40, step: 1 },
  /** 건물은 부지 경계에서 이만큼 안쪽에 (담장 자리, m) */
  buildMargin: 0.8,
  /** 건물 출입로(입구 앞 통로)는 부지 경계에서 이만큼 안쪽에 — 담장(두께 + 걷는 폭)이 문을 막지 않게 (m) */
  clearMargin: 1.0,
  /** 부지 없이 놓은 건물에 자동으로 만드는 부지: 건물(마당·출입로 포함) 둘레 여유, 길 쪽으로 늘이는 최대 거리 (m) */
  autoMargin: 1.5,
  autoReach: 10,
  /** 모서리 말뚝 높이 (m), 경계선 띄우기 (m) */
  stakeHeight: 0.9,
  lineLift: 0.12,
  /** 오버레이 투명도 */
  overlayOpacity: 0.32,
};

/** 경작지 모양 */
export const FIELD_LOOK = {
  /** 밭 이랑 간격·두둑 폭·높이 (m) */
  furrowGap: 0.9, ridgeWidth: 0.45, ridgeHeight: 0.12,
  /** 논두렁 간격·폭·높이 (m), 가장자리 두렁 안쪽 들임 */
  leveeGap: 9, leveeWidth: 0.5, leveeHeight: 0.18, edgeInset: 0.3,
  /** 화전: 그을린 흙 → 땅심이 빠진 흙 · 타다 남은 나무 */
  swidden: { rich: 0x4a4036, poor: 0x9a8258, green: 0x7c8a4c, char: 0x231f1c, log: 0x6b5138, rowGap: 1.35 },
  colors: { soil: 0x7a5a38, ridge: 0x8e6a42, sprout: 0x7d9a48, water: 0x6b8f88, levee: 0x7d6a45 },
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
  gate: { name: string; width: number; work: number; materials: Partial<Record<ResourceId, number>>; /** 기와지붕을 높이 올린 솟을대문 */ sosul?: boolean };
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
    // 낮은 돌담: 관청 시설(연무장) 둘레 — 대문은 기와지붕 솟을대문
    id: 'lowstone', name: '낮은 돌담', segLen: 3, height: 1.15, thickness: 0.5, inset: 0.45,
    stages: [
      { id: 'base', name: '기초 다지기', workPerM: 0.8, materialsPerM: {} },
      { id: 'course1', name: '돌 쌓기 (1켜)', workPerM: 1.1, materialsPerM: { stone: 0.35 } },
      { id: 'course2', name: '돌 쌓기 (2켜)', workPerM: 1.1, materialsPerM: { stone: 0.35 } },
      { id: 'course3', name: '돌 쌓기 (3켜)', workPerM: 1.1, materialsPerM: { stone: 0.3 } },
      { id: 'cap', name: '담 지붕 얹기', workPerM: 0.9, materialsPerM: { tile: 0.3 } },
    ],
    gate: { name: '솟을대문', width: 3.2, work: 30, materials: { wood: 8, tile: 10 }, sosul: true },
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
  capByPlot: { dryfield: 'thatch', paddy: 'thatch', gentry: 'tile', commoner: 'thatch', work: 'thatch', public: 'tile', camp: 'thatch' } as Record<PlotTypeId, 'tile' | 'thatch'>,
  /** 울타리 말뚝 간격 (m), 돌 크기 (m) */
  postGap: 1,
  stone: 0.32,
  /** 이어진 띠 부재(기초·담 몸·지붕·가로대)를 나누는 길이 — 지형을 따른다 (m) */
  ribbonStep: 1,
  /** 이 각도(도) 넘게 꺾인 꼭짓점은 모서리 — 말뚝·돌 조각을 모서리에서 끊어 놓는다 (겹치거나 비지 않게) */
  cornerDeg: 20,
  /** 담 지붕을 담 몸 위로, 용마루를 담 지붕 위로 띄우는 높이 (m) — 같은 높이 면끼리 겹쳐 깜빡이지 않게 */
  capLift: 0.003,
  colors: { post: 0x6e5236, rail: 0x7d6040, wattle: 0x8f7a52, stone: 0x9a948a, stoneDark: 0x7f7a72, base: 0x8a7556, thatch: 0xc2a462, tile: 0x4d4f55, gate: 0x6a4a2e },
  /** 공정 중 구간 표시 (아직 안 지은 구간의 바닥 줄) */
  planned: 0xf0e0b0,
};
