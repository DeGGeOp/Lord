/**
 * 물길: 강의 종류·깊이·물살과 걸어서 건너는 여울, 여름 큰물.
 * 폭은 게임 m. 근거는 docs/reference/bridges.md (여울 = 호로고루 앞 무릎 깊이, 장마철에는 못 건넘).
 */
export type WaterKind = 'sea' | 'big' | 'small' | 'stream';
export interface WaterClass { id: WaterKind; name: string; /** 이 폭까지 (m) */ maxW: number; color: number; cross: string }
export const WATER_CLASSES: WaterClass[] = [
  { id: 'stream', name: '개울', maxW: 4, color: 0x8fc7c4, cross: '사람은 어디서나 천천히 건넘, 수레는 못 건넘' },
  { id: 'small', name: '작은 강', maxW: 12, color: 0x4f93b8, cross: '사람은 여울과 다리로 건넘' },
  { id: 'big', name: '큰 강', maxW: Infinity, color: 0x2c5a94, cross: '드문 여울이나 다리로만 건넘' },
];
export const SEA_CLASS: WaterClass = { id: 'sea', name: '바다', maxW: Infinity, color: 0x2c5a94, cross: '걸어서 못 건넘' };

export const WATERWAYS = {
  /** [폭, 한가운데 깊이] (m) — 사이는 잇고 끝은 그대로 */
  depth: [[3, 0.6], [4, 0.7], [8, 1.2], [12, 1.5], [40, 2.6]] as [number, number][],
  /** 물가 끝의 깊이 (m) */
  edgeDepth: 0.25,
  /** 예전 저장(v30 전)에서 사람이 어디서나 건너는 강의 폭 (m). 새 게임은 개울만 어디서나, 작은 강은 여울과 다리로 건넌다 */
  legacyW: 8,
  /**
   * 여울: 한가운데 깊이, 강을 따라 얕은 길이의 절반, 깊어지는 데 드는 길이 (m).
   * gap = 이만큼마다 한 곳을 고른다 (강 종류별), maxW보다 넓은 곳에는 없다.
   * bank = 건너편 땅을 보는 거리, bankSlope = 오르내릴 수 있는 가장 가파른 물가
   */
  ford: { depth: 0.45, half: 6, blend: 8, gap: { small: 220, big: 1000 }, maxW: 45, bank: 14, bankSlope: 0.5, step: 10, minLen: 60 },
  /** 물살 (m/초) = (base + 기울기 제곱근 × slopeK) — 여울·큰물이면 곱한다 */
  flow: { base: 0.3, slopeK: 6, max: 2.4, ford: 1.5, flood: 1.8 },
  flowNames: [[0.5, '느림'], [1.0, '보통'], [1.7, '빠름'], [Infinity, '거셈']] as [number, string][],
  /**
   * 큰물 (여름 장마): 여름 from~to일 사이에 한 해 count번, days일씩. rise = 불어나는 깊이 (강 종류별, m).
   * 판정은 world/Waterways.floodAt 한 곳에서만 한다 (나중에 날씨가 생기면 그 함수만 바꾼다).
   */
  flood: { season: 1, from: 5, to: 24, count: [1, 2] as [number, number], days: [3, 5] as [number, number], gap: 3, rise: { stream: 0.3, small: 0.9, big: 1.4, sea: 0 } as Record<WaterKind, number> },
  /**
   * 큰물 때 화면에서 물이 불어 오르는 높이 (m, 강 종류별 — 선착장 널이 잠기지 않게 rise보다 낮다) · 1m 오를 때 한쪽으로 넓어지는 폭 (m) ·
   * 다 불어 오르는 데 걸리는 시간 (초)
   */
  swell: { up: { stream: 0.3, small: 0.42, big: 0.42, sea: 0 } as Record<WaterKind, number>, spread: 5.5, sec: 14 },
  /** 오버레이: 이보다 가까운 여울에 이름표 (m) · 가장 많이 다는 수 · 색 */
  view: { labelR: 420, labels: 14, labelDist: 700, fordColor: 0xf2d27a, closedColor: 0xc0503c },
};
