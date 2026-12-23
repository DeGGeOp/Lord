import type { P2 } from '../core/geom';
import type { OreId } from '../data/ores';

/** 광맥 하나. 순수 데이터 — 저장 대상 (영역·남은 매장량) */
export interface VeinState {
  id: number;
  ore: OreId;
  /** 가운데 */
  cx: number;
  cz: number;
  /** 영역 (불규칙한 타원 다각형) */
  poly: P2[];
  /** 처음 매장량 · 남은 매장량 */
  max: number;
  left: number;
}

export const veinDepleted = (v: VeinState) => v.left <= 1e-6;
