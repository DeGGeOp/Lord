/**
 * 쉬는 자리 (systems/RestSpots). 건물 부재에서 만들어지고 (저장하지 않는다) 한 사람씩 예약해 쓴다.
 * - edge: 마루 끝 걸터앉기 — 엉덩이를 마루 가장자리에 맞추고 다리를 내린다
 * - floor: 방 안 앉기 — 벽에 등 기대기(벽과 몸 사이 틈에 맞춘다) / 책상다리
 * - yard: 마당 서성이기 — 충돌체 없는 곳
 * - lean: 벽·담장에 등 기대 서기 — 등이 벽에 닿는다
 */
export type RestKind = 'edge' | 'floor' | 'yard' | 'lean';

export const REST = {
  /** 종류별 고를 비율 (쉬는 주민이 쉬러 갈 때) */
  weights: { edge: 4, floor: 2, yard: 2, lean: 2 } as Record<RestKind, number>,
  /** 머무는 시간 (초) */
  stay: { edge: [8, 20], floor: [10, 24], yard: [4, 9], lean: [6, 14] } as Record<RestKind, [number, number]>,
  /** 자리 간격 (m) */
  gap: 0.75,
  /** 마루 끝: 엉덩이 자리 = 가장자리에서 바깥으로 (m) — 골반 뒤가 가장자리에 놓인다 */
  edgeOut: 0.1,
  /** 마루 끝: 앉을 수 있는 마루 높이 (땅에서, m) */
  edgeHeight: [0.38, 0.85] as [number, number],
  /** 벽 기대기: 벽 면에서 발 자리까지 (m) */
  leanOff: 0.24,
  /** 방 안 벽 기대 앉기: 벽 면에서 골반까지 (m) */
  wallSitOff: 0.3,
  /** 방 안 책상다리 비율 (나머지는 벽 기대기) */
  crossChance: 0.45,
  /** 마당 서성이기: 집 출입로 둘레 반경 (m) */
  yardR: 4,
  /** 가족: 가족이 쓰는 자리 가까이를 더 고른다 (거리 m 당 가중치 감소) */
  familyNear: 0.25,
  /** 자리 맞추기 (마지막 한 걸음) 속도 배율·몸 돌리기 시간 (초) */
  alignSpeed: 0.5,
  turnTime: 0.4,
  /** 앉기·일어서기 전환 시간 (초) */
  sitTime: 0.6,
  /** 쉬는 동안 작은 움직임 (노이즈 세기) */
  idleNoise: 0.6,
};
