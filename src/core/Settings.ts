import { ROTATION } from '../data/occupancy';

/** 사용자 설정 (세이브 파일과 따로 — localStorage 별도 키) */
export interface UserSettings {
  /** 회전 단위 (도, 0 = 자유) */
  rotStep: number;
  /** 길 근처에서 건물을 길 방향으로 스냅 */
  roadSnap: boolean;
  /** 건물 위 일꾼 머리 아이콘: 인원이 모자란 건물만(false) / 항상(true) */
  workerBadgesAlways: boolean;
}

const KEY = 'sangryang.settings';
const DEFAULTS: UserSettings = { rotStep: ROTATION.defaultStep, roadSnap: true, workerBadgesAlways: false };

function load(): UserSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<UserSettings>;
    return {
      rotStep: ROTATION.steps.includes(raw.rotStep as number) ? raw.rotStep! : DEFAULTS.rotStep,
      roadSnap: typeof raw.roadSnap === 'boolean' ? raw.roadSnap : DEFAULTS.roadSnap,
      workerBadgesAlways: typeof raw.workerBadgesAlways === 'boolean' ? raw.workerBadgesAlways : DEFAULTS.workerBadgesAlways,
    };
  } catch { return { ...DEFAULTS }; }
}

export const settings: UserSettings = load();
const listeners: (() => void)[] = [];

export function setSetting<K extends keyof UserSettings>(k: K, v: UserSettings[K]) {
  settings[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* 저장 공간 없음 */ }
  for (const f of listeners) f();
}
export const onSettings = (f: () => void) => { listeners.push(f); };
