import type { EarthKind } from '../data/earthworks';
import type { P2 } from '../core/geom';

export interface Bench { poly: P2[]; y: number }
/** 돌벽 한 토막: a→b (바깥은 오른쪽), 밑 높이 두 끝, 윗면 높이 */
export interface EarthWall { a: P2; b: P2; ya: number; yb: number; y: number }
/** 돌계단: 벽 가운데(p)에서 n 방향으로 run만큼 내려가 땅 y0에 닿는다 */
export interface EarthStair { p: P2; n: P2; run: number; y0: number; y1: number }

export interface EarthDesign {
  kind: EarthKind;
  benches: Bench[];
  walls: EarthWall[];
  stair?: EarthStair;
  /** 돌벽 넓이 (㎡) · 가장 높은 벽 (m) · 깎는 흙 · 메우는 흙 (㎥) · 가장 깊이 깎는 곳 (m) */
  face: number;
  high: number;
  cut: number;
  fill: number;
  deep: number;
  area: number;
}

export interface Earthwork extends EarthDesign {
  id: number;
  /** 단계 (EARTH_STAGES[kind]의 몇째 — 길이와 같으면 완공) · 단계 진행 0~1 · 이 단계 자재를 냈나 */
  stage: number;
  work: number;
  paid?: boolean;
  /** 계단식 논밭의 부지 */
  plot?: number;
}

export interface EarthState { list: Earthwork[]; nextId: number }
export const emptyEarth = (): EarthState => ({ list: [], nextId: 1 });

/** 저장한 것 → 지금 형식 (v25 앞의 저장에는 없다) */
export function migrateEarth(raw: unknown): EarthState {
  const r = raw as Partial<EarthState> | undefined;
  if (!r || !Array.isArray(r.list)) return emptyEarth();
  const list = r.list.filter((w) => w && typeof w.id === 'number' && Array.isArray(w.benches) && w.benches.length && Array.isArray(w.walls));
  return { list: list.map((w) => ({ ...w })), nextId: Math.max(r.nextId ?? 1, ...list.map((w) => w.id + 1), 1) };
}
