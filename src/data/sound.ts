/**
 * 소리 (src/audio). 모두 코드로 합성한다 (파일 없음 — docs/ASSETS.md).
 * 이전 프로젝트(DeGGeOp Sound.ts)의 생각을 옮김: 묶음별 동시 재생 상한·최소 간격, 카메라에서 가까운 것 먼저,
 * 멀리서 나는 싸움은 낱소리 대신 전투 소음 배경으로, 마스터 압축기.
 */
export type SfxId = 'whoosh' | 'swing' | 'hitBody' | 'hitWood' | 'clashMetal' | 'clashWood' | 'parry' | 'fall' | 'shout' | 'step' | 'drum' | 'bowRelease' | 'arrow' | 'ram' | 'crash';

export interface SfxDef {
  /** 변형 수 (만들 때 무작위로 조금씩 다르게) */
  variants: number;
  /** 기본 크기 (0~1) · 재생할 때 크기·음높이 흔들림 (±) */
  vol: number;
  volJitter: number;
  pitchJitter: number;
  /** 동시에 울리는 최대 수 · 같은 소리 최소 간격 (초) */
  cap: number;
  minGap: number;
}

export const SOUND = {
  /** 동시 재생 전체 상한 (넘으면 카메라에서 먼 소리부터 뺀다) */
  maxVoices: 24,
  /** 이 거리(m)보다 멀면 낱소리 대신 배경 소음에 더한다 */
  ambientDist: 75,
  /** 소리가 줄어드는 거리: 기준 · 감쇠 · 최대 */
  refDist: 7,
  rolloff: 1.3,
  maxDist: 220,
  /** 카메라 높이(거리)가 이보다 높으면 낱소리를 줄이고 배경을 키운다 */
  zoomOut: [60, 160] as [number, number],
  /** 배경 소음: 싸움 소리 하나가 더하는 세기 · 초당 줄어듦 · 최대 크기 */
  ambient: { perHit: 0.05, decay: 0.35, max: 0.55 },
  /** 행진 발소리: 부대마다 이 간격(초)으로 한 번 */
  stepEvery: 0.5,
  /** 기본 설정 */
  defaultVolume: 0.7,
  sfx: {
    whoosh: { variants: 6, vol: 0.32, volJitter: 0.2, pitchJitter: 0.12, cap: 6, minGap: 0.03 },
    swing: { variants: 6, vol: 0.3, volJitter: 0.2, pitchJitter: 0.12, cap: 6, minGap: 0.03 },
    hitBody: { variants: 6, vol: 0.6, volJitter: 0.2, pitchJitter: 0.1, cap: 6, minGap: 0.03 },
    hitWood: { variants: 4, vol: 0.5, volJitter: 0.2, pitchJitter: 0.1, cap: 4, minGap: 0.04 },
    clashMetal: { variants: 6, vol: 0.45, volJitter: 0.25, pitchJitter: 0.08, cap: 6, minGap: 0.04 },
    clashWood: { variants: 6, vol: 0.5, volJitter: 0.25, pitchJitter: 0.1, cap: 5, minGap: 0.04 },
    parry: { variants: 6, vol: 0.45, volJitter: 0.2, pitchJitter: 0.08, cap: 4, minGap: 0.05 },
    fall: { variants: 4, vol: 0.6, volJitter: 0.15, pitchJitter: 0.1, cap: 3, minGap: 0.08 },
    shout: { variants: 8, vol: 0.38, volJitter: 0.25, pitchJitter: 0.15, cap: 4, minGap: 0.15 },
    step: { variants: 6, vol: 0.22, volJitter: 0.25, pitchJitter: 0.15, cap: 4, minGap: 0.06 },
    drum: { variants: 4, vol: 0.7, volJitter: 0.1, pitchJitter: 0.04, cap: 2, minGap: 0.12 },
    bowRelease: { variants: 4, vol: 0.4, volJitter: 0.2, pitchJitter: 0.1, cap: 4, minGap: 0.05 },
    ram: { variants: 4, vol: 0.9, volJitter: 0.1, pitchJitter: 0.06, cap: 2, minGap: 0.2 },
    crash: { variants: 4, vol: 0.85, volJitter: 0.15, pitchJitter: 0.1, cap: 3, minGap: 0.12 },
    arrow: { variants: 4, vol: 0.25, volJitter: 0.2, pitchJitter: 0.1, cap: 4, minGap: 0.05 },
  } as Record<SfxId, SfxDef>,
};

/**
 * 파일 소리로 바꾸기 (지금은 비어 있음): 라이선스를 확인한 파일만 public/sounds에 넣고 여기 적는다 (docs/ASSETS.md).
 * 예: clashMetal: ['sounds/clash_1.ogg', 'sounds/clash_2.ogg']. 불러오기에 실패하면 합성음을 그대로 쓴다.
 */
export const SAMPLES: Partial<Record<SfxId, string[]>> = {};
