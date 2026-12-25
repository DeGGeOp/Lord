/**
 * 아주 작은 IndexedDB 키·값 저장소 (저장 칸 · 지역 통째 저장). localStorage의 5MB 한도를 넘는 큰 데이터를 둔다.
 * IndexedDB를 못 쓰면(사생활 모드 등) 메모리에만 둔다 — 그 판에서는 동작하고, 페이지를 닫으면 사라진다.
 */
const DB = 'sangryang';
const STORE = 'kv';
let dbp: Promise<IDBDatabase | null> | null = null;
const mem = new Map<string, unknown>();

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then((db) => new Promise((res) => {
    if (!db) { res(undefined); return; }
    try {
      const t = db.transaction(STORE, mode);
      const q = fn(t.objectStore(STORE));
      q.onsuccess = () => res(q.result);
      q.onerror = () => res(undefined);
    } catch { res(undefined); }
  }));
}

export async function idbGet<T = unknown>(key: string): Promise<T | undefined> {
  const db = await open();
  if (!db) return mem.get(key) as T | undefined;
  return tx<T>('readonly', (s) => s.get(key) as IDBRequest<T>);
}
/** 아직 끝나지 않은 쓰기들 — 페이지를 다시 세우기 전에 기다린다 */
const pending = new Set<Promise<boolean>>();
export function idbFlush(): Promise<unknown> { return Promise.all([...pending]); }
export function idbSet(key: string, v: unknown): Promise<boolean> {
  const p = idbPut(key, v);
  pending.add(p);
  void p.finally(() => pending.delete(p));
  return p;
}
async function idbPut(key: string, v: unknown): Promise<boolean> {
  const db = await open();
  if (!db) { mem.set(key, v); return true; }
  const r = await tx('readwrite', (s) => s.put(v, key));
  return r !== undefined;
}
export async function idbDel(key: string): Promise<void> {
  const db = await open();
  if (!db) { mem.delete(key); return; }
  await tx('readwrite', (s) => s.delete(key));
}
export async function idbKeys(prefix = ''): Promise<string[]> {
  const db = await open();
  if (!db) return [...mem.keys()].filter((k) => k.startsWith(prefix));
  const all = (await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys())) ?? [];
  return all.map(String).filter((k) => k.startsWith(prefix));
}
/** prefix로 시작하는 키를 다른 prefix로 통째로 베낀다 (저장 칸 ↔ 지금 판) */
export async function idbCopy(from: string, to: string): Promise<number> {
  for (const k of await idbKeys(to)) await idbDel(k);
  let n = 0;
  for (const k of await idbKeys(from)) { await idbSet(to + k.slice(from.length), await idbGet(k)); n++; }
  return n;
}
