import type { TreeId } from '../data/research/types';

export interface ResearchState {
  /** 아직 쓰지 않은 학식 (연구 중인 항목이 없는 나무의 몫이 여기 쌓인다) */
  pool: number;
  /** 하루 학식 중 기술 나무 몫 (0~1, 나머지는 제도) */
  split: number;
  /** 나무마다 연구 중인 항목 */
  cur: Partial<Record<TreeId, string>>;
  /** 항목 id → 쌓인 학식 */
  prog: Record<string, number>;
  /** 마친 항목 id */
  done: string[];
}

export const emptyResearch = (): ResearchState => ({ pool: 0, split: 0.5, cur: {}, prog: {}, done: [] });

