import type { RoadGradeId } from './roads';

/** 탈것 */
export interface VehicleDef {
  id: string;
  name: string;
  /** 한 번에 싣는 양 (자원 단위) */
  capacity: number;
  /** 기본 속도 (m/s) — 지면 배율(movement.cart)을 곱한다 */
  speed: number;
  /** 다닐 수 있는 가장 좁은 길 */
  minRoad: RoadGradeId;
  /** 끄는 것 */
  draft: 'person' | 'ox' | 'horse';
}

export const VEHICLES: VehicleDef[] = [
  // 이번에 구현: 소달구지
  { id: 'ox_cart', name: '소달구지', capacity: 12, speed: 1.7, minRoad: 'medium', draft: 'ox' },
  // 데이터만
  { id: 'hand_cart', name: '손수레', capacity: 6, speed: 2.0, minRoad: 'medium', draft: 'person' },
  { id: 'horse_cart', name: '마차', capacity: 16, speed: 3.0, minRoad: 'medium', draft: 'horse' },
];

export const vehicle = (id: string) => VEHICLES.find((v) => v.id === id)!;

/** 수레 운반 규칙 */
export const CART_RULES = {
  /** 임시 저장이 이만큼(용량 비율) 쌓이면 수레가 가지러 간다 */
  minLoadFraction: 0.5,
  /** 수레를 세우는 자리: 건물 입구에서 떨어진 거리 (m) */
  stopOut: 3.4,
};
