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

/** 마지막 쓰기 실패 까닭 (한도를 넘으면 'QuotaExceededError') */
export let idbError = '';
function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then((db) => new Promise((res) => {
    if (!db) { res(undefined); return; }
    try {
      const t = db.transaction(STORE, mode);
      const q = fn(t.objectStore(STORE));
      // 쓰기는 거래가 끝나야 정말 적힌 것이다 (용량이 모자라면 요청은 성공해도 거래가 되돌려진다)
      if (mode === 'readonly') q.onsuccess = () => res(q.result);
      else t.oncomplete = () => res(q.result);
      t.onabort = t.onerror = () => { idbError = t.error?.name ?? q.error?.name ?? 'AbortError'; res(undefined); };
    } catch (e) { idbError = (e as Error).name; res(undefined); }
  }));
}

/**
 * 한 거래로 여러 키를 바꾼다: del로 시작하는 키를 지우고 put을 모두 적는다. 하나라도 실패하면 통째로 되돌려져
 * 예전 내용이 그대로 남는다 (저장 칸을 덮어쓰다 화면이 닫히거나 용량이 모자라도 예전 저장이 깨지지 않게).
 */
export async function idbSwap(del: string, put: Record<string, unknown>): Promise<boolean> {
  const db = await open();
  idbError = '';
  if (!db) { for (const k of [...mem.keys()]) if (del && k.startsWith(del)) mem.delete(k); for (const [k, v] of Object.entries(put)) mem.set(k, v); return true; }
  const p = new Promise<boolean>((res) => {
    let t: IDBTransaction | null = null;
    try {
      t = db.transaction(STORE, 'readwrite');
      const tr = t, st = t.objectStore(STORE);
      if (del) st.delete(IDBKeyRange.bound(del, `${del}\uffff`));
      for (const [k, v] of Object.entries(put)) st.put(v, k);
      t.oncomplete = () => res(true);
      t.onabort = () => { idbError = tr.error?.name || idbError || 'AbortError'; res(false); };
    } catch (e) {
      // 적다가 바로 실패하면(용량·베낄 수 없는 값) 앞서 지우고 적은 것까지 되돌린다
      idbError = (e as Error).name;
      try { t?.abort(); } catch { /* 이미 끝남 */ }
      res(false);
    }
  });
  pending.add(p);
  void p.finally(() => pending.delete(p));
  return p;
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
