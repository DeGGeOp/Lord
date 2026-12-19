import type { RoadGradeId } from './roads';

/**
 * 디버그 "길 연결 테스트" 장면.
 * 칸마다 길 몇 개(칸 가운데 기준 좌표, 점 여러 개면 곡선)를 차례로 놓고,
 * 사람 하나·소달구지 하나가 from ↔ to 를 오가며 교차점을 지나간다 (실제 길찾기).
 */
export interface JoinCase {
  name: string;
  roads: { grade: RoadGradeId; pts: [number, number][] }[];
  /** 걷는 사람 경로 / 소달구지 경로 (소달구지는 중로 이상만) */
  walker: [[number, number], [number, number]];
  cart?: [[number, number], [number, number]];
  /** 놓아 보기만 하고 결과(막힌 이유)를 표시할 길 */
  probe?: { grade: RoadGradeId; pts: [number, number][] };
}

const deg = (a: number, r: number): [number, number] => [Math.round(Math.cos((a * Math.PI) / 180) * r * 100) / 100, Math.round(Math.sin((a * Math.PI) / 180) * r * 100) / 100];

/** 곡선이 각도 a로 (x, 0) 지점의 가로 길에 들어온다 */
const entering = (x: number, a: number): [number, number][] => {
  const [c, s] = deg(a, 1);
  return [[x - c * 22 - 6, s * 22 - 4], [x - c * 10, s * 10], [x, 0]];
};

export const JOIN_TEST = {
  /** 칸 크기 (m) */
  cell: 76,
  /** 자리 찾기: 둘레 몇 바퀴 / 바퀴 간격 (m) */
  searchRings: 14,
  searchStep: 24,
  /** 산이 많아 평지가 드물다: 장면 자리를 평평하게 고른다 (가장자리 섞는 폭 m, 물 위 최소 높이) */
  levelMargin: 16,
  minHeight: 1.2,
  /** 목적지에 닿고 다시 떠날 때까지 (초) */
  pause: 1.5,
  /** 카메라 거리 */
  viewDistance: 210,
  cases: [
    {
      name: 'T자', roads: [{ grade: 'medium', pts: [[-28, 0], [28, 0]] }, { grade: 'medium', pts: [[0, 0], [0, 28]] }],
      walker: [[-28, 0], [0, 28]], cart: [[28, 0], [0, 28]],
    },
    {
      name: '십자', roads: [{ grade: 'medium', pts: [[-28, 0], [28, 0]] }, { grade: 'medium', pts: [[0, -28], [0, 28]] }],
      walker: [[-28, 0], [0, 28]], cart: [[0, -28], [28, 0]],
    },
    {
      name: '곡선 진입 30°·45°·60°',
      roads: [{ grade: 'medium', pts: [[-34, 0], [34, 0]] }, { grade: 'medium', pts: entering(-16, 30) }, { grade: 'medium', pts: entering(4, 45) }, { grade: 'medium', pts: entering(24, 60) }],
      walker: [entering(-16, 30)[0], [34, 0]], cart: [entering(24, 60)[0], [34, 0]],
    },
    {
      name: '곡선 × 곡선',
      roads: [{ grade: 'medium', pts: [[-28, -14], [-6, 10], [28, -6]] }, { grade: 'medium', pts: [[-12, -28], [8, -4], [-4, 28]] }],
      walker: [[-28, -14], [28, -6]], cart: [[-12, -28], [-4, 28]],
    },
    {
      name: '끝과 끝 (꺾임)', roads: [{ grade: 'medium', pts: [[-28, -10], [0, -10]] }, { grade: 'medium', pts: [[0, -10], [10, 18]] }, { grade: 'medium', pts: [[-28, 14], [-6, 14]] }, { grade: 'medium', pts: [[-6, 14], [20, 24]] }],
      walker: [[-28, -10], [10, 18]], cart: [[-28, 14], [20, 24]],
    },
    {
      name: '소로·중로 → 대로', roads: [{ grade: 'large', pts: [[-30, 0], [30, 0]] }, { grade: 'small', pts: [[-8, 0], [-8, 28]] }, { grade: 'medium', pts: [[10, 0], [10, -28]] }],
      walker: [[-8, 28], [30, 0]], cart: [[10, -28], [-30, 0]],
    },
    {
      name: '5갈래',
      roads: [0, 72, 144, 216, 288].map((a) => ({ grade: 'medium' as RoadGradeId, pts: [[0, 0], deg(a + 18, 28)] as [number, number][] })),
      walker: [deg(18, 28), deg(162, 28)], cart: [deg(90, 28), deg(306, 28)],
    },
    {
      name: '좁은 각 (22°) · 15°는 막힘', roads: [{ grade: 'medium', pts: [[-30, 0], [30, 0]] }, { grade: 'medium', pts: [[-6, 0], [-6 + deg(22, 30)[0], deg(22, 30)[1]]] }],
      walker: [[-30, 0], [-6 + deg(22, 30)[0], deg(22, 30)[1]]], cart: [[-30, 0], [-6 + deg(22, 30)[0], deg(22, 30)[1]]],
      probe: { grade: 'medium', pts: [[2, 0], [2 + deg(-15, 26)[0], deg(-15, 26)[1]]] },
    },
  ] as JoinCase[],
};
