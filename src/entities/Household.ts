import { classOf, type ClassId } from '../data/classes';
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
  /** 못 먹은 날 (배고픔 — 먹으면 줄어든다) */
  hunger?: number;
  /** 식량 종류 → 마지막으로 먹은 날 (식단 다양성) */
  ate?: Partial<Record<string, number>>;
  /** 신분 (data/classes — 양반가 부지에 이주한 가구만 gentry, 일반 백성은 아직 정해지지 않음 unassigned) */
  class?: ClassId;
}

export function migrateHouseholds(raw: unknown): Household[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Partial<Household>[])
    .filter((h) => h && typeof h.id === 'number' && typeof h.plot === 'number')
    .map((h) => ({ id: h.id!, plot: h.plot!, surname: h.surname ?? '김', members: Array.isArray(h.members) ? h.members : [], couples: Array.isArray(h.couples) ? h.couples.map((c) => ({ m: c.m, f: c.f, since: c.since ?? 0, wait: c.wait ?? 1 })) : [], camp: h.camp || undefined, water: typeof h.water === 'number' ? h.water : undefined, dry: typeof h.dry === 'number' ? h.dry : undefined, hunger: typeof h.hunger === 'number' ? h.hunger : undefined, ate: h.ate && typeof h.ate === 'object' ? { ...h.ate } : undefined, class: classOf(h.class) }));
}
