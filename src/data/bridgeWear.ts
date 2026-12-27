import type { FloodKind } from './bridges';
import type { ResourceId } from './resources';

/** 건널 수 없게 된 까닭: 걷어 둠 · 큰물에 떠내려감 · 썩거나 다쳐 무너짐 · 불에 탐 · 헐어 끊음 */
export type BridgeDown = 'stow' | 'wash' | 'fall' | 'burn' | 'cut';

/**
 * 다리가 낡고 다치고 떠내려가고 고쳐지는 값. 근거는 docs/reference/bridges.md "게임에 넣은 유지와 계절" — 비율은 놀이에 맞춘 값이다.
 * 종류마다의 튼튼함(hp)·썩는 정도(rot)·큰물에 약한 정도(flood)는 data/bridges.
 */
export const BRIDGE_WEAR = {
  /** 내구도 비율: 이 아래면 수레가 못 건넌다 · 이 아래면 무너진다 */
  cart: 0.4, collapse: 0.1,
  /** 겉모습이 바뀌는 비율: 이 아래면 낡은 모습 (널이 몇 장 빠지고 어둡다), cart 아래면 헐린 모습 */
  worn: 0.7,
  /** 수리: 지을 때의 자재·품 × 이 몫 × 잃은 내구도. 저절로 고치기는 at 아래에서 시작한다 */
  repair: { cost: 0.6, labor: 0.5, at: 0.8 },
  /** 큰물 한 번에: 다칠 확률 · 잃는 내구도 (비율, 가장 적게~많게). sink는 잠겼다가 다시 나온다 */
  flood: {
    sink: { chance: 0, loss: [0, 0] }, wash: { chance: 1, loss: [1, 1] },
    damage: { chance: 0.45, loss: [0.15, 0.4] }, rare: { chance: 0.04, loss: [0.05, 0.15] },
  } as Record<FloodKind, { chance: number; loss: [number, number] }>,
  /** 큰물이 들고 이만큼 지나서 다친다 (날, 다리마다 다르게) */
  floodDelay: [0.15, 0.9] as [number, number],
  /** 걷어 두기의 품 = 지을 때 품의 이 몫 (헐기의 품은 종류마다 data/bridges cut) */
  stow: { labor: 0.25 },
  /**
   * 다리를 잃었을 때 곁에 남아 다시 쓸 수 있는 자재 (지을 때 자재의 몫 × 남은 내구도) · 그 가운데 이 자원만.
   * 걷으면 통나무를 챙기고, 헐면 반을, 무너진 돌다리는 물에 빠진 돌을 건져 쓴다 (농다리 근거). 떠내려가거나 타면 없다
   */
  keep: { stow: 0.65, cut: 0.5, fall: 0.4 } as Partial<Record<BridgeDown, number>>,
  keepOnly: { stow: ['wood'], fall: ['stone'] } as Partial<Record<BridgeDown, ResourceId[]>>,
  /** 걷거나 헐기 전에 다리 위 사람이 내려오기를 기다리는 가장 긴 시간 (초) · 내려선 사람이 다리 끝에서 물러나는 거리 (m) */
  clear: 25, stepOff: 1.4,
  /** 알림: 큰물 철이 이만큼 남으면 섶다리를 걷으라고 (날) · 다시 놓으라고 알리는 철 (0 봄 ~ 3 겨울, 첫날) */
  warnDays: 4, relaySeason: 2,
  /** 떠내려가는 통나무: 한 다리에서 나오는 가장 많은 수 · 떠 있는 시간 (초) · 가라앉는 시간 (초) · 한꺼번에 그리는 수 */
  drift: { max: 46, life: 46, sink: 5, cap: 240 },
};
