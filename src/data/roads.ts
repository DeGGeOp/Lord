import type { ResourceId } from './resources';

/** 이동 방식: 도보(지게 포함) / 수레·마차 */
export type TravelMode = 'foot' | 'cart';
export type RoadGradeId = 'small' | 'medium' | 'large';
/** 지면 종류 (길찾기·속도 배율의 열쇠) */
export type Surface = 'ground' | RoadGradeId;

/** 길 공정 한 단계 — 노동량·자재는 길이 1m당 */
export interface RoadStageDef {
  id: string;
  name: string;
  desc: string;
  workPerM: number;
  materialsPerM: Partial<Record<ResourceId, number>>;
}

export interface RoadGrade {
  id: RoadGradeId;
  name: string;
  hanja: string;
  /** 폭 (m) */
  width: number;
  /** 다닐 수 있는 이동 방식 */
  allows: TravelMode[];
  /** 공정 (앞쪽 단계는 등급끼리 같다 → 등급을 올려도 끝난 단계는 그대로) */
  stages: RoadStageDef[];
  /** 겉모습 */
  look: { color: number; edgeColor: number; ruts: boolean; edgeStones: number; gravel: boolean; paving: boolean; curbs: boolean };
}

const STAKE: RoadStageDef = { id: 'stake', name: '경계 표시', desc: '말뚝을 박고 새끼줄을 둘러 길 자리를 잡는다', workPerM: 0.25, materialsPerM: {} };
const CLEAR: RoadStageDef = { id: 'clear', name: '땅 고르기', desc: '풀을 걷고 흙을 고른다', workPerM: 0.5, materialsPerM: {} };
const TAMP: RoadStageDef = { id: 'tamp', name: '다지기', desc: '밟고 두드려 단단히 다진다', workPerM: 0.45, materialsPerM: {} };
const EDGE: RoadStageDef = { id: 'edge', name: '가장자리 돌', desc: '흙을 한 번 더 다지고 가장자리에 돌을 놓는다', workPerM: 0.5, materialsPerM: { stone: 0.12 } };
const GRAVEL: RoadStageDef = { id: 'gravel', name: '자갈 깔기', desc: '자갈을 고르게 깔고 다진다', workPerM: 0.7, materialsPerM: { stone: 0.3 } };
const PAVE: RoadStageDef = { id: 'pave', name: '박석·경계석', desc: '넓적한 박석을 깔고 양옆에 경계석을 세운다', workPerM: 1.0, materialsPerM: { stone: 0.45 } };

export const ROAD_GRADES: RoadGrade[] = [
  {
    id: 'small', name: '소로', hanja: '小路', width: 1.5, allows: ['foot'],
    stages: [STAKE, CLEAR, TAMP],
    look: { color: 0xa98d64, edgeColor: 0x7f8c4e, ruts: false, edgeStones: 0, gravel: false, paving: false, curbs: false },
  },
  {
    id: 'medium', name: '중로', hanja: '中路', width: 3, allows: ['foot', 'cart'],
    stages: [STAKE, CLEAR, TAMP, EDGE],
    look: { color: 0xa2865c, edgeColor: 0x8b8a6a, ruts: true, edgeStones: 0.35, gravel: false, paving: false, curbs: false },
  },
  {
    id: 'large', name: '대로', hanja: '大路', width: 5, allows: ['foot', 'cart'],
    stages: [STAKE, CLEAR, TAMP, EDGE, GRAVEL, PAVE],
    look: { color: 0x9e9584, edgeColor: 0x8d8a7d, ruts: false, edgeStones: 0, gravel: true, paving: true, curbs: true },
  },
];

export const roadGrade = (id: RoadGradeId) => ROAD_GRADES.find((g) => g.id === id)!;
/** 등급 순서 (올리기: 소로 → 중로 → 대로) */
export const ROAD_ORDER: RoadGradeId[] = ['small', 'medium', 'large'];

/** 길 놓기·공사 규칙 */
export const ROAD_RULES = {
  /** 공사 구간 길이 (m) — 구간마다 진행도를 가진다 */
  segmentLen: 4,
  /** 길을 이루는 점 간격 (m, 저장되는 꺾은선) */
  sampleStep: 1,
  /** 끝점·길 위로 붙는 거리 (m) */
  snapDist: 2.2,
  /** 놓을 수 있는 최대 경사 (높이/거리) */
  maxSlope: 0.42,
  /** 길 아래 지형 평탄화 세기 (0~1) */
  flatten: 0.65,
  /** 평탄화가 길 폭 밖으로 번지는 거리 (m) */
  flattenMargin: 1.2,
  /** 건물 출입구 앞에서 이 거리 안에 길이 있으면 '연결됨' (m, 길 가장자리 기준) */
  connectDist: 2.5,
  /** 길과 연결되지 않은 생산 건물의 효율 배율 */
  unconnectedEfficiency: 0.75,
  /** 길 하나에 붙는 가상 인부 수 (구간을 하나씩 맡는다) */
  crew: 2,
  /** 클릭한 점 사이 최소 간격 (m) */
  minPointGap: 1.2,
};

/** 길 겉모습 (공정 단계별 색·소품 간격) */
export const ROAD_LOOK = {
  /** 땅 고르기만 끝난 흙 */
  dirt: 0xb8a078,
  /** 자갈 */
  gravel: 0x9c978c,
  /** 박석 / 박석 줄눈 */
  paving: 0xaaa597,
  joint: 0x857f72,
  /** 바퀴 자국 (바탕색에 곱함) */
  rutShade: 0.82,
  /** 가장자리 돌·경계석 */
  stone: 0x8f8d84,
  curb: 0x9d998d,
  /** 말뚝·새끼줄 */
  stake: 0x6b5238,
  rope: 0xc9b27a,
  /** 말뚝 간격 (m), 높이 (m) */
  stakeGap: 2,
  stakeHeight: 0.45,
  /** 지면 위로 띄우는 높이 (등급별, z-싸움 방지) */
  lift: { small: 0.04, medium: 0.05, large: 0.06 } as Record<RoadGradeId, number>,
  /** 박석 한 장 크기 (m) */
  paveSize: 0.9,
  /** 경계석 간격 (m) */
  curbGap: 0.55,
  /** 미리보기 색 (가능 / 불가) */
  previewOk: 0x7fbf6a,
  previewBad: 0xd0503c,
};
