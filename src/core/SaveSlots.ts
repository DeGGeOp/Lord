import { SAVE_KEY, type SaveData } from './Save';
import { idbGet, idbSet } from './idb';
import { sizeLabel, worldSize } from '../data/worldSizes';

/**
 * 저장 칸: 칸마다 한 키(IndexedDB — 아래) + 목록용 요약(저장한 때·지역·게임 날짜·인구)을 따로 둔다
 * (목록을 띄울 때 큰 저장 데이터를 읽지 않게). 예전 한 칸 저장(SAVE_KEY)도 '예전 저장'으로 보인다.
 */
export interface SlotMeta {
  slot: string;
  /** 저장한 때 (ms) */
  savedAt: number;
  region?: string;
  /** 지도 크기 (없으면 '크게') */
  world?: { size: string; den: number };
  /** 게임 안 날짜 글 (예: 1년 봄 3일) */
  date: string;
  population: number;
}

export const SLOTS = ['1', '2', '3'] as const;
export const LEGACY_SLOT = 'legacy';
const META_KEY = 'sangryang.slots';
const slotKey = (slot: string) => (slot === LEGACY_SLOT ? SAVE_KEY : `sangryang.slot.${slot}`);

const SEASONS = ['봄', '여름', '가을', '겨울'];
/** 게임 시간(일) → 날짜 글 (main의 시계와 같은 셈: 30일 = 한 철, 120일 = 한 해) */
export function dateText(days: number): string {
  const d = Math.floor(days);
  return `${Math.floor(d / 120) + 1}년 ${SEASONS[Math.floor(d / 30) % 4]} ${(d % 30) + 1}일`;
}

/**
 * v23부터 저장 칸은 IndexedDB에 둔다 (localStorage 5MB 한도 — 팔도 지역 통째 저장이 커서).
 * 시작할 때 initSlots()로 한 번 읽어 메모리에 두고, 쓰기는 메모리와 IndexedDB에 함께 쓴다 (읽기는 그대로 동기).
 * 예전 localStorage 칸은 처음 한 번 IndexedDB로 옮기고 지운다 ('예전 저장' SAVE_KEY는 그대로 둔다).
 */
const cache = new Map<string, unknown>();
let meta: Record<string, SlotMeta> = {};
const IDB_META = 'slots:meta';
const idbSlot = (slot: string) => `slot:${slot}`;

/** 저장 칸 데이터에는 저장한 때도 적는다 */
type Stamped = SaveData & { savedAt?: number };
const metaOf = (slot: string, d: Partial<Stamped>): SlotMeta => ({ slot, savedAt: d.savedAt ?? 0, region: d.region, world: d.world, date: dateText(d.time ?? 0), population: d.units?.length ?? 0 });

export async function initSlots(): Promise<void> {
  meta = (await idbGet<Record<string, SlotMeta>>(IDB_META)) ?? {};
  for (const s of SLOTS) {
    const v = await idbGet(idbSlot(s));
    // 요약은 저장 데이터에서 다시 만든다 (요약만 못 써지고 화면이 닫혀도 목록이 맞게)
    if (v) { cache.set(s, v); const d = v as Stamped; if (d.savedAt || !meta[s]) meta[s] = metaOf(s, d); continue; }
    // 옮기기: localStorage → IndexedDB
    const raw = localStorage.getItem(slotKey(s));
    if (!raw) continue;
    try {
      const d = JSON.parse(raw);
      if (await idbSet(idbSlot(s), d)) {
        cache.set(s, d);
        try { meta[s] = (JSON.parse(localStorage.getItem(META_KEY) ?? '{}') as Record<string, SlotMeta>)[s] ?? meta[s]; } catch { /* 없음 */ }
        localStorage.removeItem(slotKey(s));
      }
    } catch { /* 깨진 칸 */ }
  }
  await idbSet(IDB_META, meta);
}

function readLegacyMeta(): SlotMeta | undefined {
  try { return (JSON.parse(localStorage.getItem(META_KEY) ?? '{}') as Record<string, SlotMeta>)[LEGACY_SLOT]; } catch { return undefined; }
}

/** 저장 칸 목록 (빈 칸은 빠짐). 예전 저장은 요약이 없으면 데이터를 한 번 읽어 만든다 */
export function listSlots(): SlotMeta[] {
  const out: SlotMeta[] = [];
  for (const s of SLOTS) if (cache.has(s) || localStorage.getItem(slotKey(s))) out.push(meta[s] ?? { slot: s, savedAt: 0, date: '?', population: 0 });
  const legacy = localStorage.getItem(SAVE_KEY);
  if (legacy) {
    let m = readLegacyMeta();
    if (!m) {
      try {
        const d = JSON.parse(legacy) as Partial<SaveData>;
        m = { slot: LEGACY_SLOT, savedAt: 0, region: (d as { region?: string }).region, date: dateText(d.time ?? 0), population: d.units?.length ?? 0 };
      } catch { m = { slot: LEGACY_SLOT, savedAt: 0, date: '?', population: 0 }; }
    }
    out.push(m);
  }
  return out;
}

export function hasSaves(): boolean { return listSlots().length > 0; }

/** 칸에 쓴다 (메모리 + IndexedDB, IndexedDB 쓰기는 뒤에서 마친다). 실패면 false */
export function writeSlot(slot: string, d: SaveData, region?: string): boolean {
  try {
    const copy: Stamped = JSON.parse(JSON.stringify(d));
    copy.savedAt = Date.now(); copy.region ??= region;
    cache.set(slot, copy);
    meta[slot] = metaOf(slot, copy);
    void idbSet(idbSlot(slot), copy);
    void idbSet(IDB_META, meta);
    return true;
  } catch { return false; }
}
/** 쓰기를 마칠 때까지 기다린다 (곧바로 페이지를 다시 읽을 때) */
export async function writeSlotNow(slot: string, d: SaveData, region?: string): Promise<boolean> {
  if (!writeSlot(slot, d, region)) return false;
  return (await idbSet(idbSlot(slot), cache.get(slot))) && idbSet(IDB_META, meta);
}

export function readSlot(slot: string): unknown {
  if (slot !== LEGACY_SLOT && cache.has(slot)) return JSON.parse(JSON.stringify(cache.get(slot)));
  try { return JSON.parse(localStorage.getItem(slotKey(slot)) ?? 'null'); } catch { return null; }
}

/** 지도 크기 글: 저장에 적힌 분모 그대로 (크기 목록이 나중에 바뀌어도) */
export function worldText(m: SlotMeta): string {
  const s = worldSize(m.world?.size);
  return sizeLabel({ ...s, den: m.world?.den ?? s.den });
}

/** 칸 이름 (목록 표시) */
export function slotName(slot: string): string {
  return slot === LEGACY_SLOT ? '예전 저장' : `저장 ${slot}`;
}
