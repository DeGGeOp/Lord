import type { ResourceId } from './resources';

/** 이동 방식: 도보(지게 포함) / 수레·마차 */
export type TravelMode = 'foot' | 'cart';
export type RoadGradeId = 'small' | 'medium' | 'large';
/** 지면 종류 (길찾기·속도 배율의 열쇠) */
export type Surface = 'ground' | RoadGradeId;

/** 등급별 겉모습 — 세 등급은 폭·밝기·가장자리 정돈으로 구분된다 */
export interface RoadLook {
  /** 흙 바탕색 */
  color: number;
  /** 얼룩 세기 (0 = 고름, 1 = 거침) */
  rough: number;
  /** 바퀴 자국 세기 (바탕에 곱하는 어둡기, 0 = 없음) */
  ruts: number;
  /** 바퀴 자국 사이 간격 (폭에 대한 비율, 가운데에서 양쪽) */
  rutSpread: number;
  /** 가운데 볼록함 (m) */
  crown: number;
  /** 가장자리 풀 띠 폭 (m) — 클수록 가장자리가 깔끔하게 정리된 느낌 */
  grass: number;
  /** 가장자리 선의 흔들림 (m, 소로는 들쭉날쭉) */
  ragged: number;
  /** 양옆 얕은 배수로 */
  ditch: boolean;
}

export interface RoadGrade {
  id: RoadGradeId;
  name: string;
  hanja: string;
  /** 폭 (m) */
  width: number;
  /** 다닐 수 있는 이동 방식 */
  allows: TravelMode[];
  /** 설치 비용 (길이 1m당) — 놓는 순간 창고에서 뺀다. 모자라면 놓을 수 없다 */
  cost: Partial<Record<ResourceId, number>>;
  look: RoadLook;
}

export const ROAD_GRADES: RoadGrade[] = [
  {
    id: 'small', name: '소로', hanja: '小路', width: 1.5, allows: ['foot'], cost: {},
    look: { color: 0x9c8460, rough: 1, ruts: 0, rutSpread: 0, crown: 0, grass: 0.25, ragged: 0.12, ditch: false },
  },
  {
    id: 'medium', name: '중로', hanja: '中路', width: 3, allows: ['foot', 'cart'], cost: {},
    look: { color: 0xa98e66, rough: 0.6, ruts: 0.8, rutSpread: 0.3, crown: 0.03, grass: 0.35, ragged: 0.05, ditch: false },
  },
  {
    id: 'large', name: '대로', hanja: '大路', width: 5, allows: ['foot', 'cart'], cost: {},
    look: { color: 0xc1a97f, rough: 0.2, ruts: 0.35, rutSpread: 0.22, crown: 0.07, grass: 0.45, ragged: 0, ditch: true },
  },
];

export const roadGrade = (id: RoadGradeId) => ROAD_GRADES.find((g) => g.id === id)!;
/** 등급 순서 (올리기: 소로 → 중로 → 대로) */
export const ROAD_ORDER: RoadGradeId[] = ['small', 'medium', 'large'];

/** 길 놓기·철거 규칙 */
export const ROAD_RULES = {
  /** 길찾기 그래프 꼭짓점 간격 (m) */
  graphStep: 4,
  /** 길을 이루는 점 간격 (m, 저장되는 꺾은선) */
  sampleStep: 1,
  /** 끝점·길 위로 붙는 거리 (m, 길 가장자리 기준) */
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
  /** 클릭한 점 사이 최소 간격 (m) */
  minPointGap: 1.2,
  /** 철거: 한 번 클릭에 잘라 내는 길이 (m) */
  cutLength: 2,
  /** 철거 후 이보다 짧게 남은 토막은 함께 지운다 (m) */
  minPieceLength: 1,
  /** 철거할 때 설치 비용을 돌려받는 비율 (0~1) */
  refundRate: 0,
  /** 길이 이보다 비스듬히 만나면 놓을 수 없다 (도) */
  minJunctionAngle: 20,
};

/** 길 그리기 */
export const ROAD_LOOK = {
  /** 지면 위로 띄우는 높이 (등급별, z-싸움 방지) */
  lift: { small: 0.04, medium: 0.05, large: 0.06 } as Record<RoadGradeId, number>,
  /** 가장자리 풀 띠 색 / 배수로 색 */
  grass: 0x87925c,
  ditch: 0x7d6e52,
  /** 배수로: 가장자리에서 안쪽 폭 (m), 깊이 (m) */
  ditchWidth: 0.35,
  ditchDepth: 0.05,
  /** 가로 칸 수 (지형에 붙이기·볼록 단면·바퀴 자국) */
  across: 10,
  /** 바퀴 자국: 가운데에서 떨어진 거리 (m), 가장 진할 때 어두워지는 비율 */
  rutGauge: 0.8,
  rutDark: 0.2,
  /** 흙 얼룩: 거칠기 1일 때 밝기 흔들림, 얼룩 크기 (m) */
  roughAmp: 0.14,
  noiseScale: 1.6,
  /** 거친 가장자리: 들쭉날쭉한 최대 폭 (m, ragged 1일 때) */
  raggedAmp: 0.5,
  /** 교차점 쪽으로 몸통 색·자국을 섞는 거리 (m) */
  blendLen: 2.5,
  /** 두 길만 만나는 점: 이 각도(도)보다 덜 꺾이면 한 곡선처럼 잇는다 */
  smoothTurn: 50,
  /** 교차점 몸통을 잘라 내는 최대 길이 (길 폭 절반의 배수) */
  maxTrim: 5,
  /** 모서리 곡선·교차점 안쪽 고리 나누기 */
  filletSteps: 6,
  ringStep: 1.5,
  /** 풀 띠 바깥 끝을 땅 아래로 묻는 깊이 (m) — 땅과 자연스럽게 섞인다 */
  grassSink: 0.04,
  /** 급한 곡선에서 가장자리 오프셋의 최대 배율 (마이터 길이 제한) */
  miterLimit: 1.6,
  /** 교차점 모서리를 둥글게 깎는 반경 (길 폭 절반에 대한 비율) */
  cornerRound: 0.6,
  /** 교차점에서 몸통을 잘라 낼 때 더하는 여유 (m) */
  junctionPad: 0.1,
  /** 미리보기 색 (가능 / 불가) */
  previewOk: 0x7fbf6a,
  previewBad: 0xd0503c,
};
