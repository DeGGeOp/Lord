import { idbFlush } from './idb';
/**
 * 세상을 세울 때 쓰는 값 (시드·맵 크기·지역). main이 시작할 때 한 번 읽는다.
 * 다른 값으로 세상을 다시 세워야 하면(다른 시드·맵 크기의 세이브 불러오기, 새 게임) 값과 할 일을
 * sessionStorage에 적고 페이지를 다시 읽는다 — 지형·자연물·격자를 모두 새로 만드는 가장 단순하고 확실한 길.
 * 개발용 주소 값(?seed= · ?map= · ?region=)이 있으면 그것이 먼저.
 */
export interface BootParams {
  seed?: number;
  map?: number;
  region?: string;
  /** 예전 세이브(v12 이하)를 불러오려고: 예전 지형 그대로 세운다 */
  legacy?: boolean;
  /** 한반도 한 장에서 벌이는 판: 축소 분모 (50 = 1/50) */
  open?: number;
  /** 다시 읽은 뒤 할 일: 'load' = 저장 슬롯 불러오기, 'new' = 새 게임 */
  action?: 'load' | 'new' | 'switch';
  slot?: string;
  /** 'switch': 한 번도 활성이 아니었던 지역 — 관아 자리 (자연물을 그 둘레에서 비운다) */
  hall?: [number, number];
}

const KEY = 'sangryang.boot';

let cached: BootParams | null = null;

/** 이번 시작의 값 (sessionStorage 값은 읽으면 지운다 — 새로고침하면 기본으로) */
export function bootParams(): BootParams {
  if (cached) return cached;
  let p: BootParams = {};
  try {
    p = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as BootParams;
    sessionStorage.removeItem(KEY);
  } catch { p = {}; }
  const q = new URLSearchParams(location.search);
  const seed = Number(q.get('seed')), map = Number(q.get('map'));
  if (seed) p.seed = seed;
  if (Number.isFinite(map) && map >= 240 && map <= 4096) p.map = map;
  const open = Number(q.get('open'));
  if (open) p.open = open;
  const region = q.get('region');
  if (region) p.region = region;
  cached = p;
  return p;
}

/** 이 값으로 세상을 다시 세운다 (페이지 다시 읽기). 주소의 개발용 값은 지운다 */
export function reboot(p: BootParams) {
  try { sessionStorage.setItem(KEY, JSON.stringify(p)); } catch { /* 없음 */ }
  // 저장 칸·지역 저장이 IndexedDB에 다 써진 뒤 다시 세운다 (2초 넘게 걸리면 그냥 간다)
  void Promise.race([idbFlush(), new Promise((r) => setTimeout(r, 2000))]).then(() => go());
}
function go() {
  const u = new URL(location.href);
  u.searchParams.delete('seed');
  u.searchParams.delete('map');
  u.searchParams.delete('play');
  u.searchParams.delete('region');
  location.replace(u.toString());
}

/**
 * 로비로 시작하는가: 할 일(새 게임·불러오기)이 없고 개발용 주소 값(?play · ?seed · ?map)도 없으면 로비.
 * 게임 안에서 새로고침하면 로비로 돌아간다 (이어 하려면 불러오기).
 */
export function isLobby(): boolean {
  const p = bootParams();
  if (p.action) return false;
  const q = new URLSearchParams(location.search);
  return !q.has('play') && !q.has('seed') && !q.has('map') && !q.has('open') && !q.has('region');
}
