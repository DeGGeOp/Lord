import { DISPLAY, type QualityId } from '../data/display';
import { SOUND } from '../data/sound';
import { INK, type InkTier } from '../data/lobbyInk';
import { ROTATION } from '../data/occupancy';

/** 사용자 설정 (세이브 파일과 따로 — localStorage 별도 키) */
export interface UserSettings {
  /** 회전 단위 (도, 0 = 자유) */
  rotStep: number;
  /** 길 근처에서 건물을 길 방향으로 스냅 */
  roadSnap: boolean;
  /** 건물 위 일꾼 머리 아이콘: 인원이 모자란 건물만(false) / 항상(true) */
  workerBadgesAlways: boolean;
  /** 효과음 크기 (0~1) · 끄기 */
  sfxVolume: number;
  sfxMute: boolean;
  /** 화면 (data/display) */
  quality: QualityId;
  /** 자동 화질이 이 컴퓨터에서 찾은 단계 (0 = 가장 좋음) */
  autoLevel: number;
  uiScale: number;
  camSpeed: number;
  /** 마우스가 화면 가장자리에 닿으면 이동 */
  edgeScroll: boolean;
  /** 측정 표시(F3)·개발 도구(F4)를 열어 두었나 */
  showDebug: boolean;
  showDev: boolean;
  /** 새 게임을 시작할 때 길잡이를 켠다 */
  tutorial: boolean;
  /** 바꾼 글쇠 (data/keys id → code) */
  keys: Record<string, string>;
  /** 첫 실행 성능 측정 (core/perfProbe) — 없으면 아직 안 쟀다 */
  perf?: PerfResult;
  /** 로비 배경 (수묵화 한반도 · 예전 조선 마을) · 움직임을 끄고 정지 그림으로 */
  lobbyBg: LobbyBg;
  lobbyStill: boolean;
  /** 수묵화 로비가 이 컴퓨터에서 찾은 단계 (느려서 낮춘 뒤 기억) */
  lobbyTier?: InkTier | 'still';
  /** 숨은 값: 지도 크기에 맞춰 첫 공격 유예·AI 전쟁 판단을 보정 (개발자 도구에서 끈다) */
  worldTune: boolean;
}
export type LobbyBg = 'ink' | 'village';
/** 한 장 그리는 시간·셈 시간 (ms), 메모리 (GB) */
export interface PerfResult { gpuMs: number; cpuMs: number; memGB: number }

const KEY = 'sangryang.settings';
const DEFAULTS: UserSettings = { rotStep: ROTATION.defaultStep, roadSnap: true, workerBadgesAlways: false, sfxVolume: SOUND.defaultVolume, sfxMute: false, quality: 'auto', autoLevel: 0, uiScale: 1, camSpeed: 1, edgeScroll: true, showDebug: false, showDev: false, tutorial: true, keys: {}, lobbyBg: 'ink', lobbyStill: false, worldTune: true };

function load(): UserSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<UserSettings>;
    return {
      rotStep: ROTATION.steps.includes(raw.rotStep as number) ? raw.rotStep! : DEFAULTS.rotStep,
      roadSnap: typeof raw.roadSnap === 'boolean' ? raw.roadSnap : DEFAULTS.roadSnap,
      workerBadgesAlways: typeof raw.workerBadgesAlways === 'boolean' ? raw.workerBadgesAlways : DEFAULTS.workerBadgesAlways,
      sfxVolume: typeof raw.sfxVolume === 'number' ? Math.max(0, Math.min(1, raw.sfxVolume)) : DEFAULTS.sfxVolume,
      sfxMute: typeof raw.sfxMute === 'boolean' ? raw.sfxMute : DEFAULTS.sfxMute,
      quality: raw.quality && raw.quality in DISPLAY.quality ? raw.quality : Object.keys(raw).length ? 'high' : DEFAULTS.quality,   // 예전 설정은 그대로 둔다
      autoLevel: Number.isInteger(raw.autoLevel) && raw.autoLevel! >= 0 ? raw.autoLevel! : 0,
      uiScale: DISPLAY.uiScale.includes(raw.uiScale as number) ? raw.uiScale! : DEFAULTS.uiScale,
      camSpeed: typeof raw.camSpeed === 'number' ? Math.max(DISPLAY.camSpeed[0], Math.min(DISPLAY.camSpeed[1], raw.camSpeed)) : DEFAULTS.camSpeed,
      edgeScroll: typeof raw.edgeScroll === 'boolean' ? raw.edgeScroll : DEFAULTS.edgeScroll,
      showDebug: raw.showDebug === true,
      showDev: raw.showDev === true,
      tutorial: raw.tutorial !== false,
      keys: raw.keys && typeof raw.keys === 'object' ? Object.fromEntries(Object.entries(raw.keys).filter(([, v]) => typeof v === 'string')) : {},
      perf: raw.perf && [raw.perf.gpuMs, raw.perf.cpuMs, raw.perf.memGB].every((v) => typeof v === 'number') ? raw.perf : undefined,
      lobbyBg: raw.lobbyBg === 'village' ? 'village' : 'ink',
      lobbyStill: raw.lobbyStill === true,
      lobbyTier: raw.lobbyTier && (raw.lobbyTier === 'still' || raw.lobbyTier in INK.tiers) ? raw.lobbyTier : undefined,
      worldTune: raw.worldTune !== false,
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
