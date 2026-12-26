import type { Podium } from '../entities/PodiumGeom';
import type { Footprint } from './Occupancy';
import type { PlotFit } from './PlotSystem';

/** 배치 도구가 정한 자리 (건물 놓기 명령의 내용) */
export interface Placement {
  defId: string;
  variantId: string;
  seed: number;
  fp: Footprint;
  baseY: number;
  /** 부지 판정 (들어갈 부지 / 자동으로 만들 생산 부지) */
  fit?: PlotFit;
  /** (광산) 깎인 벽 높이 */
  wall?: number;
  /** 높은 기단 (비탈) */
  podium?: Podium;
}
