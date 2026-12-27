import type { BoatId } from './ferries';
import type { BridgeId } from './bridges';

/** 시험 장면 '다리 테스트' (systems/BridgeScene): 물 크기마다 놓아 보는 다리 · 오가는 사람과 수레 · 성능 장면의 수 */
export const BRIDGE_SCENE = {
  lay: [
    { at: '개울', kind: 'jing', wet: [0, 5] }, { at: '개울', kind: 'dolneol', wet: [2, 6] },
    { at: '작은 강', kind: 'seop', wet: [5, 12] }, { at: '작은 강', kind: 'dolssak', wet: [5, 12] }, { at: '작은 강', kind: 'namu', wet: [5, 12] }, { at: '작은 강', kind: 'hongye', wet: [5, 14] },
    { at: '큰 강', kind: 'seop', wet: [12, 30] }, { at: '큰 강', kind: 'namu', wet: [12, 36] }, { at: '큰 강', kind: 'dolneol', wet: [12, 40] }, { at: '큰 강', kind: 'bae', wet: [14, 110] },
  ] as { at: string; kind: BridgeId; wet: [number, number] }[],
  ferries: ['small', 'large'] as BoatId[],
  /** 건널목마다 양쪽에서 떠나는 사람 · 수레 · 병사 (군대가 건널 수 있는 다리만) */
  people: 2, carts: 2, men: 4,
  /** 나루 한쪽에서 떠나는 사람 · 닿은 뒤 쉬는 초 */
  riders: 5, rest: 3,
  /** 나루는 걸어서 돌아가면 이만큼(초)은 걸리는 자리에 */
  apart: 150,
  /** 시험으로 돌릴 때: 초 */
  test: 260,
  /** 성능 장면: 다리 · 나루 */
  many: { bridges: 40, ferries: 4 },
};
