import type { P2 } from './Plot';

/**
 * 땅 조각 (자작지). 나라 땅인 경작지(논·밭 부지) 안에서 떼어 낸 다각형 — 가구 소유.
 * 원래 경작지 부지는 그대로 두고, 그 안의 자작지 넓이만큼 나라 땅 넓이가 준다 (systems/LandSystem.stateArea).
 * 순수 데이터 — 저장 대상.
 */
export interface LandParcel {
  id: number;
  /** 떼어 낸 경작지 부지 id */
  field: number;
  /** 다각형 (월드 xz, 볼록) */
  poly: P2[];
  /** 논 / 밭 */
  kind: 'paddy' | 'dryfield';
  /** 소유: 가구 id ('state'는 저장하지 않는다 — 나라 땅은 경작지에서 자작지를 뺀 나머지) */
  owner: number;
  /** 넓이 (㎡) */
  area: number;
  /** 농사 진행 (일꾼·초 누적 — data/land CROP.workPerM2 × 넓이에서 거둔다) */
  grow: number;
  /** 나눠 준 시각 (날) — 경계가 솟는 연출 */
  given: number;
  /** 지금까지 거둔 양 (패널) */
  harvested?: number;
}

/** 경작지(나라 땅)의 농사 진행 — 부지 id → 일꾼·초 누적 */
export type FieldGrowth = Record<number, number>;

export function migrateParcels(raw: unknown): LandParcel[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Partial<LandParcel>[])
    .filter((p) => p && typeof p.id === 'number' && typeof p.field === 'number' && typeof p.owner === 'number' && Array.isArray(p.poly) && p.poly.length >= 3)
    .map((p) => ({ id: p.id!, field: p.field!, poly: p.poly!.map((q) => [q[0], q[1]] as P2), kind: p.kind === 'paddy' ? 'paddy' : 'dryfield', owner: p.owner!, area: p.area ?? 0, grow: p.grow ?? 0, given: p.given ?? -99, harvested: p.harvested }));
}
