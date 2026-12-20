/** 부부: 남편·아내 unit id, 혼인 뒤 흐른 햇수, 다음 출산 확인까지 남은 햇수 */
export interface Couple { m: number; f: number; since: number; wait: number }

/** 가구. 거주 부지 하나 = 가구 하나. 순수 데이터 — 저장 대상 */
export interface Household {
  id: number;
  plot: number;
  surname: string;
  /** 구성원 unit id */
  members: number[];
  couples: Couple[];
  /** 개척 가구: 집이 다 될 때까지 짓고 있는 집 부지에서 천막살이 */
  camp?: boolean;
  /** 물통에 든 물 (L, data/water WATER.tub.capacity까지) — 없으면 가득 (예전 세이브) */
  water?: number;
  /** 물이 바닥난 채 지난 날 (만족도 — 물이 있으면 천천히 준다) */
  dry?: number;
}

export function migrateHouseholds(raw: unknown): Household[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Partial<Household>[])
    .filter((h) => h && typeof h.id === 'number' && typeof h.plot === 'number')
    .map((h) => ({ id: h.id!, plot: h.plot!, surname: h.surname ?? '김', members: Array.isArray(h.members) ? h.members : [], couples: Array.isArray(h.couples) ? h.couples.map((c) => ({ m: c.m, f: c.f, since: c.since ?? 0, wait: c.wait ?? 1 })) : [], camp: h.camp || undefined, water: typeof h.water === 'number' ? h.water : undefined, dry: typeof h.dry === 'number' ? h.dry : undefined }));
}
