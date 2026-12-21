import { SAVE_KEY, type SaveData } from './Save';

/**
 * 저장 칸: 칸마다 localStorage 한 키 + 목록용 요약(저장한 때·지역·게임 날짜·인구)을 따로 둔다
 * (목록을 띄울 때 큰 저장 데이터를 읽지 않게). 예전 한 칸 저장(SAVE_KEY)도 '예전 저장'으로 보인다.
 */
export interface SlotMeta {
  slot: string;
  /** 저장한 때 (ms) */
  savedAt: number;
  region?: string;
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

function readMeta(): Record<string, SlotMeta> {
  try { return JSON.parse(localStorage.getItem(META_KEY) ?? '{}') as Record<string, SlotMeta>; } catch { return {}; }
}

/** 저장 칸 목록 (빈 칸은 빠짐). 예전 저장은 요약이 없으면 데이터를 한 번 읽어 만든다 */
export function listSlots(): SlotMeta[] {
  const meta = readMeta();
  const out: SlotMeta[] = [];
  for (const s of SLOTS) if (meta[s] && localStorage.getItem(slotKey(s))) out.push(meta[s]);
  const legacy = localStorage.getItem(SAVE_KEY);
  if (legacy) {
    let m = meta[LEGACY_SLOT];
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

/** 칸에 쓴다. 실패(저장 공간 없음)면 false */
export function writeSlot(slot: string, d: SaveData, region?: string): boolean {
  try {
    localStorage.setItem(slotKey(slot), JSON.stringify(d));
    const meta = readMeta();
    meta[slot] = { slot, savedAt: Date.now(), region, date: dateText(d.time ?? 0), population: d.units.length };
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    return true;
  } catch { return false; }
}

export function readSlot(slot: string): unknown {
  try { return JSON.parse(localStorage.getItem(slotKey(slot)) ?? 'null'); } catch { return null; }
}

/** 칸 이름 (목록 표시) */
export function slotName(slot: string): string {
  return slot === LEGACY_SLOT ? '예전 저장' : `저장 ${slot}`;
}
