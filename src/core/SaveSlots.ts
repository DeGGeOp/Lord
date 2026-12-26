import { SAVE_KEY, saveProblem, type SaveData } from './Save';
import { idbDel, idbError, idbGet, idbKeys, idbSet, idbSwap } from './idb';
import { SAVES } from '../data/save';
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

export const SLOTS = SAVES.slots;
const ALL = [...SAVES.slots, ...SAVES.auto.slots];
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
 * 저장 칸은 IndexedDB에 둔다 (localStorage 5MB 한도 — 팔도 지역 통째 저장이 커서).
 * 칸 하나 = 지금 지역 저장(slot:<칸>) + 다른 지역 통째 저장(snap:<칸>:<지역>) + 요약. 셋을 한 거래로 바꾼다.
 * 예전 localStorage 칸은 처음 한 번 옮기고 지운다 ('예전 저장' SAVE_KEY는 그대로 둔다).
 */
let meta: Record<string, SlotMeta> = {};
const IDB_META = 'slots:meta';
const idbSlot = (slot: string) => `slot:${slot}`;
const snapKey = (slot: string) => `snap:${slot}:`;
/** 지금 판의 다른 지역 통째 저장 */
export const LIVE_SNAP = 'snap:live:';

/** 저장 칸 데이터에는 저장한 때도 적는다 */
type Stamped = SaveData & { savedAt?: number };
const metaOf = (slot: string, d: Partial<Stamped>): SlotMeta => ({
  slot, savedAt: d.savedAt ?? 0, region: d.region, world: d.world, date: dateText(d.time ?? 0),
  population: d.units?.filter((u) => u.household != null).length ?? 0,
});

export async function initSlots(): Promise<void> {
  meta = (await idbGet<Record<string, SlotMeta>>(IDB_META)) ?? {};
  const keys = new Set(await idbKeys('slot:'));
  for (const s of Object.keys(meta)) if (!keys.has(idbSlot(s))) delete meta[s];
  for (const s of ALL) {
    if (keys.has(idbSlot(s))) { if (!meta[s]) meta[s] = metaOf(s, (await idbGet<Stamped>(idbSlot(s))) ?? {}); continue; }
    const raw = localStorage.getItem(slotKey(s));
    if (!raw) continue;
    try {
      const d = JSON.parse(raw) as Stamped, m = { ...meta, [s]: metaOf(s, d) };
      if (await idbSwap('', { [idbSlot(s)]: d, [IDB_META]: m })) { meta = m; localStorage.removeItem(slotKey(s)); }
    } catch { /* 깨진 칸 */ }
  }
}

function readLegacyMeta(): SlotMeta | undefined {
  try { return (JSON.parse(localStorage.getItem(META_KEY) ?? '{}') as Record<string, SlotMeta>)[LEGACY_SLOT]; } catch { return undefined; }
}

/** 저장 칸 목록 (빈 칸은 빠짐). 예전 저장은 요약이 없으면 데이터를 한 번 읽어 만든다 */
export function listSlots(): SlotMeta[] {
  const out: SlotMeta[] = [];
  for (const s of ALL) if (meta[s]) out.push(meta[s]);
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

/** 저장 실패 까닭을 사람 말로 */
export const saveFailText = () => (idbError === 'QuotaExceededError'
  ? '브라우저 저장 공간이 모자랍니다. 안 쓰는 저장 칸을 지우거나 파일로 내보낸 뒤 다시 저장해 주세요. 예전 저장은 그대로 남아 있습니다.'
  : `저장하지 못했습니다 (${idbError || '까닭 모름'}). 예전 저장은 그대로 남아 있습니다.`);

/** 칸에 쓴다. 지금 지역 · 다른 지역 · 요약이 모두 적혀야 바뀐다. 실패면 까닭 글 */
export async function writeSlot(slot: string, d: SaveData, region?: string, snaps?: Record<string, unknown>): Promise<string | null> {
  const copy: Stamped = { ...d, savedAt: Date.now(), region: d.region ?? region };
  const m = { ...meta, [slot]: metaOf(slot, copy) }, put: Record<string, unknown> = { [idbSlot(slot)]: copy, [IDB_META]: m };
  for (const [k, v] of Object.entries(snaps ?? (await readSnaps(LIVE_SNAP)))) put[snapKey(slot) + k] = v;
  if (!(await idbSwap(snapKey(slot), put))) return saveFailText();
  meta = m;
  return null;
}
async function readSnaps(prefix: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const k of await idbKeys(prefix)) out[k.slice(prefix.length)] = await idbGet(k);
  return out;
}

export async function readSlot(slot: string): Promise<unknown> {
  if (slot !== LEGACY_SLOT) return (await idbGet(idbSlot(slot))) ?? null;
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null'); } catch { return null; }
}

/** 다음 자동 저장 칸: 빈 칸, 없으면 가장 오래된 칸 */
export const nextAutoSlot = () => [...SAVES.auto.slots].sort((a, b) => (meta[a]?.savedAt ?? 0) - (meta[b]?.savedAt ?? 0))[0];

export async function deleteSlot(slot: string): Promise<void> {
  if (slot === LEGACY_SLOT) { localStorage.removeItem(SAVE_KEY); return; }
  const m = { ...meta }; delete m[slot];
  if (await idbSwap(snapKey(slot), { [IDB_META]: m })) { meta = m; await idbDel(idbSlot(slot)); }
}

/** 이 칸의 다른 지역들을 지금 판으로 옮긴다 (불러오기 바로 앞) */
export async function snapsToLive(slot: string): Promise<boolean> {
  const put: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(await readSnaps(snapKey(slot)))) put[LIVE_SNAP + k] = v;
  return idbSwap(LIVE_SNAP, put);
}
export const clearLive = () => idbSwap(LIVE_SNAP, {});

/** 다시 세운 뒤 불러올 저장 (다른 시드·지역·크기) */
const PENDING = 'pending:load';
export const setPending = (d: unknown) => idbSet(PENDING, d);
export async function takePending(): Promise<unknown> { const d = await idbGet(PENDING); if (d) await idbDel(PENDING); return d ?? null; }

// ── 파일 ──
interface SaveFile { format: string; version: number; data: SaveData; snaps: Record<string, unknown> }
const pipe = (b: Blob, s: GenericTransformStream) => new Response(b.stream().pipeThrough(s as ReadableWritablePair<Uint8Array, Uint8Array>)).blob();

/** 저장 칸 → 파일 (다른 지역까지 한 파일, 압축) */
export async function exportSlot(slot: string): Promise<{ name: string; blob: Blob } | null> {
  const data = (await readSlot(slot)) as Stamped | null;
  if (!data) return null;
  const f: SaveFile = { format: SAVES.file.format, version: data.version, data, snaps: slot === LEGACY_SLOT ? {} : await readSnaps(snapKey(slot)) };
  return { name: `상량_${data.region ?? ''}_${dateText(data.time ?? 0).replace(/ /g, '_')}${SAVES.file.ext}`, blob: await pipe(new Blob([JSON.stringify(f)]), new CompressionStream('gzip')) };
}

/** 파일 → 저장 칸. 실패면 까닭 글 (칸은 그대로) */
export async function importFile(file: Blob, slot: string): Promise<string | null> {
  let f: SaveFile;
  try {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer()), gz = head[0] === 0x1f && head[1] === 0x8b;
    f = JSON.parse(await (gz ? await pipe(file, new DecompressionStream('gzip')) : file).text()) as SaveFile;
  } catch { return '파일을 읽을 수 없습니다. 내려받다 잘렸거나 저장 파일이 아닙니다.'; }
  if (f?.format !== SAVES.file.format) return '이 게임의 저장 파일이 아닙니다.';
  return saveProblem(f.data) ?? writeSlot(slot, f.data, f.data.region, f.snaps && typeof f.snaps === 'object' ? f.snaps : {});
}
/** 지도 크기 글: 저장에 적힌 분모 그대로 (크기 목록이 나중에 바뀌어도) */
export function worldText(m: SlotMeta): string {
  const s = worldSize(m.world?.size);
  return sizeLabel({ ...s, den: m.world?.den ?? s.den });
}

/** 칸 이름 (목록 표시) */
export function slotName(slot: string): string {
  return slot === LEGACY_SLOT ? '예전 저장' : slot[0] === 'a' ? `자동 저장 ${slot.slice(1)}` : `저장 ${slot}`;
}
