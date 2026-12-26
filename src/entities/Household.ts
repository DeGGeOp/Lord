import { CLASS_RULES, classOf, type ClassId } from '../data/classes';
import type { ResourceId } from '../data/resources';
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
  /** 신분 (data/classes — 양반가 부지에 이주한 가구는 gentry, 일반 백성은 천민으로 시작해 조건을 갖추면 상민) */
  class?: ClassId;
  /** 신분 승급·유예 진행 (systems/ClassSystem): since = 조건을 모두 갖춘 시각, grace = 유예 끝 시각·이유 */
  rise?: { since?: number; graceUntil?: number; reason?: string };
  /** 가구 곳간 (자작지 수확·텃밭·닭장 — 자원별 양) */
  store?: Partial<Record<ResourceId, number>>;
  /** 내야 할 세금 (곳간에서 식량 창고로 아직 안 간 양) */
  taxDue?: number;
  /** 낸 세금 누적 (패널) */
  taxPaid?: number;
  /** 서운함: 자작지 회수 등 — 만족도 −amount, until(날)까지 서서히 */
  grudge?: { amount: number; from: number; until: number };
  /** 전사 기록 (가구 패널): 이름 · 날 · 까닭 */
  deaths?: { name: string; day: number; cause: string }[];
}

const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : undefined);
/** 예전 세이브의 신분 미정 → 천민 (data/classes CLASS_RULES.legacyUnassigned) */
const loadClass = (v: unknown): ClassId => { const c = classOf(v); return c === 'unassigned' ? CLASS_RULES.legacyUnassigned : c; };

export function migrateHouseholds(raw: unknown): Household[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Partial<Household>[])
    .filter((h) => h && typeof h.id === 'number' && typeof h.plot === 'number')
    .map((h) => ({ id: h.id!, plot: h.plot!, surname: h.surname ?? '김', members: Array.isArray(h.members) ? h.members : [], couples: Array.isArray(h.couples) ? h.couples.map((c) => ({ m: c.m, f: c.f, since: c.since ?? 0, wait: c.wait ?? 1 })) : [], camp: h.camp || undefined, water: typeof h.water === 'number' ? h.water : undefined, dry: typeof h.dry === 'number' ? h.dry : undefined, hunger: typeof h.hunger === 'number' ? h.hunger : undefined, ate: h.ate && typeof h.ate === 'object' ? { ...h.ate } : undefined, class: loadClass(h.class),
      rise: h.rise && typeof h.rise === 'object' ? { since: num(h.rise.since), graceUntil: num(h.rise.graceUntil), reason: typeof h.rise.reason === 'string' ? h.rise.reason : undefined } : undefined,
      store: h.store && typeof h.store === 'object' ? { ...h.store } : undefined,
      deaths: Array.isArray(h.deaths) ? h.deaths.map((x) => ({ ...x })) : undefined,
      taxDue: num(h.taxDue), taxPaid: num(h.taxPaid),
      grudge: h.grudge && typeof h.grudge === 'object' && num(h.grudge.until) !== undefined ? { amount: num(h.grudge.amount) ?? 0, from: num(h.grudge.from) ?? 0, until: h.grudge.until } : undefined }));
}
