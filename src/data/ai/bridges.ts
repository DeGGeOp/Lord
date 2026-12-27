import type { BridgeId } from '../bridges';
import type { ResourceId } from '../resources';
import type { RoadGradeId } from '../roads';
import type { Stance } from './strategies';

/**
 * AI 세력이 다리와 나루를 놓고, 철마다 걷고, 전쟁 때 끊고 지키는 값 (campaign/bridges).
 * 다리의 자재·품·튼튼함은 data/bridges를 그대로 쓴다 — AI도 플레이어와 같은 값을 치른다.
 */
export const AI_BRIDGE = {
  /** 강 양쪽 땅 가르기 (korea/Banks): 칸 한 변 · 관아에서 보는 거리 (m) */
  cell: 8, half: 320,
  /** 쓸 만한 평지로 치는 기울기 · 숲으로 치는 짙기 · 이만큼(칸)은 되어야 건너편으로 친다 */
  flat: 0.22, wood: 0.45, least: 40,
  /** 놓을 만한 자리: 강을 훑는 간격 (m) · 양쪽 물가의 높이 차 (폭의 몫) · 물가 비탈의 한계 · 바다에서 띄우는 거리 (m) */
  spot: { step: 12, tilt: 0.14, bank: 0.45, sea: 15 },
  /**
   * 강 건너가 아쉬운 정도: 지을 자리가 건너편에 더 가까우면 miss, 이쪽에 아예 없으면 none만큼 쌓이고 하루에 fade씩 잊는다. need가 되면 다리나 나루를 놓기로 한다.
   * wood·hill = 이쪽 숲이나 산이 이보다 적으면(칸) 숲이나 산이 많은 건너편을 찾는다
   */
  want: { need: 3, miss: 1, none: 2, fade: 0.01, wood: 60, hill: 60 },
  /** 길 등급: 고을 사람이 이만큼 되면 그 길에 맞는 다리를 고른다 (소로 섶다리 → 중로 나무 널다리 → 대로 돌다리·배다리) */
  grades: [[0, 'small'], [90, 'medium'], [300, 'large']] as [number, RoadGradeId][],
  /** 사람이 이만큼은 있어야 놓는다 · 이보다 좁은 물에는 놓지 않는 종류 (배다리는 넓은 강에) */
  pop: 30, minW: { bae: 14 } as Partial<Record<BridgeId, number>>,
  /** 이웃 고을로 가는 큰길: 사람이 이만큼 되면 · 고을마다 이만큼까지 · 이보다 좁은 냇물은 두지 않는다 (m) */
  road: { pop: 45, max: 2, minW: 6 },
  /** 인부 = 일하는 어른의 몫 (적어도 min명) · 자재의 이 몫이 모여야 시작한다 · 다른 데 쓰려고 남기는 자재 */
  crew: 0.1, crewMin: 2, start: 0.5, keep: { wood: 60, stone: 30, clay: 15 } as Partial<Record<ResourceId, number>>,
  /** 나루의 품 (인일) · 나루가 잇는 길의 등급 */
  ferry: { ferry: { labor: 8, grade: 'small' }, ferry_large: { labor: 14, grade: 'medium' } } as Record<'ferry' | 'ferry_large', { labor: number; grade: RoadGradeId }>,
  /** 종류와 자리의 값 매기기: 자재의 값 · 품 하나 · 관아에서 1m 멀 때 · 내는 곳이 없는 자재의 배수 */
  value: { wood: 1, stone: 1.3, clay: 0.6, straw: 0.2 } as Partial<Record<ResourceId, number>>, labor: 1.5, far: 0.2, lack: 3,
  /** 무너지거나 끊은 뒤 이만큼 지나면 다시 놓는다 (날) */
  again: 8,
  war: {
    /** 이 태세의 세력은 쳐들어오는 길목의 나무 다리를 끊는다. 그러려고 이웃으로 가는 길의 다리는 돌로 놓지 않는다 (추정) */
    cut: ['defensive'] as Stance[],
    /** 헐 겨를이 이만큼(날)은 있어야 헐고, 그보다 급하면 태운다 · 이보다 급하면 늦었다 */
    hurry: 0.35, late: 0.06,
    /** 지키러 보내기: 싸울 힘 × 건널목 덤이 적의 이 배수는 되어야 · 성벽이 없는 고을에 남길 병사 몫 (성벽이 있으면 지킬 병사를 다 남긴다) · 군량 (날) · 건널목에서 물러서 진 치는 거리 (m) */
    odds: 1.05, leave: 0.15, food: 12, back: 9,
    /** 칠 곳 고르기: 가는 데 하루 걸릴 때마다 덜 친다 · 덜 치는 한도 */
    far: 0.03, farMax: 0.35,
  },
};
