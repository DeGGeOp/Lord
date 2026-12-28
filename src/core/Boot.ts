import { PERF_BOOT } from '../data/perfScenes';
import { idbFlush } from './idb';
import { settings } from './Settings';
/**
 * 세상을 세울 때 쓰는 값 (시드·지역·지도 크기). main이 시작할 때 한 번 읽는다.
 * 다른 값으로 세상을 다시 세워야 하면(다른 시드·지역의 세이브 불러오기, 새 게임) 값과 할 일을
 * sessionStorage에 적고 페이지를 다시 읽는다 — 지형·자연물·격자를 모두 새로 만드는 가장 단순하고 확실한 길.
 * 개발용 주소 값(?seed= · ?region= · ?open=)이 있으면 그것이 먼저.
 */
export interface BootParams {
  seed?: number;
  region?: string;
  /** 한반도 한 장에서 벌이는 판: 축소 분모 (50 = 1/50) */
  open?: number;
  /** 고을 터가 강을 메운 예전 땅 (v33까지의 저장) */
  padFill?: boolean;
  /** 다시 읽은 뒤 할 일: 'load' = 저장 슬롯 불러오기, 'new' = 새 게임 */
  action?: 'load' | 'new' | 'switch';
  slot?: string;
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
  const seed = Number(q.get('seed'));
  if (seed) p.seed = seed;
  const open = Number(q.get('open'));
  if (open) p.open = open;
  const region = q.get('region');
  if (region) p.region = region;
  // 성능 재기: 주소에 ?perf=1만 있어도 정해 둔 고을이 바로 열린다
  if (perfMode() && !p.action) { p.open ??= PERF_BOOT.open; p.region ??= PERF_BOOT.region; p.seed ??= PERF_BOOT.seed; }
  cached = p;
  return p;
}

/** 성능 재기로 열었는가 (?perf=1 · ?perf=scene): 로비를 건너뛰고 자동 저장도 하지 않는다 */
export const perfMode = () => new URLSearchParams(location.search).has('perf');

/** 이 값으로 세상을 다시 세운다 (페이지 다시 읽기). 주소의 개발용 값은 지운다 */
export function reboot(p: BootParams) {
  try { sessionStorage.setItem(KEY, JSON.stringify(p)); } catch { /* 없음 */ }
  // 저장 칸·지역 저장이 IndexedDB에 다 써진 뒤 다시 세운다 (2초 넘게 걸리면 그냥 간다)
  void Promise.race([idbFlush(), new Promise((r) => setTimeout(r, 2000))]).then(() => go());
}
function go() {
  const u = new URL(location.href);
  u.searchParams.delete('seed');
  u.searchParams.delete('play');
  u.searchParams.delete('region');
  u.searchParams.delete('open');
  location.replace(u.toString());
}

/**
 * 로비로 시작하는가: 할 일(새 게임·불러오기)이 없고 개발용 주소 값(?play · ?seed · ?region · ?open · ?perf)도 없으면 로비.
 * 게임 안에서 새로고침하면 로비로 돌아간다 (이어 하려면 불러오기).
 */
export function isLobby(): boolean {
  const p = bootParams();
  if (p.action) return false;
  const q = new URLSearchParams(location.search);
  return !q.has('play') && !q.has('seed') && !q.has('open') && !q.has('region') && !q.has('perf');
}
/** 어느 로비를 띄우는가: 게임 본편 없이 도는 수묵화 로비, 또는 게임으로 세운 조선 마을. 움직임을 끄면 늘 수묵화의 정지 그림 */
export const lobbyKind = (): 'ink' | 'village' => (settings.lobbyBg === 'village' && !settings.lobbyStill && !new URLSearchParams(location.search).has('ink') ? 'village' : 'ink');
