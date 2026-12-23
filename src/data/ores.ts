import type { ResourceId } from './resources';

/**
 * 광맥 (구리·철·금) — 광맥에 관한 값은 모두 여기 한 곳에 둔다.
 *
 * 생성 (world/VeinGen): 맵을 만들 때 종류마다 chance(+ 지역 보정 regions.oreBonus)로 생길지 정하고,
 * 생기면 count 범위 안에서 개수를 정한다. 하나도 없으면 guarantee 가중치로 한 종류를 골라 하나를 반드시 만든다.
 * 광맥은 산(높이 minHeight 이상·경사 minSlope 이상)에만, 불규칙한 타원 영역으로. 물·시작 지점 바로 옆은 피한다.
 * 첫 광맥(보장된 것 또는 가장 가까운 것)은 시작 지점에서 nearMax 안의 산에 두도록 노력한다 (없으면 가장 가까운 산).
 *
 * 매장량: 종류별 범위가 겹치지 않게 (언제나 구리 > 철 > 금). 캐면 줄고 0이면 고갈 — 다시 생기지 않는다.
 */
export type OreId = 'copper' | 'iron' | 'gold';

export interface OreDef {
  id: OreId;
  name: string;
  /** 오버레이 아이콘 (한 글자) */
  icon: string;
  /** 캐서 나오는 자원 */
  resource: ResourceId;
  /** 맵 하나에 생길 확률 (0~1) */
  chance: number;
  /** 생기면 개수 [최소, 최대] */
  count: [number, number];
  /** 매장량 [최소, 최대] */
  reserve: [number, number];
  /** 보장 규칙에서 고를 가중치 */
  guarantee: number;
  /** 오버레이 색 */
  overlay: number;
  /** 산 표면 단서 바위 색 · 반짝임 (금) */
  cue: { color: number; sparkle?: number; count: number; size: [number, number] };
  /** 광석 더미·바지게 광석 색 (큰 덩이 · 작은 덩이) */
  lump: [number, number];
  /** 채광: 한 번 갱도에 들어가 캐는 시간 (초) — 수정자 yield.<자원>·노동 효율로 나눈다 */
  mineTime: number;
  /** 한 번에 지고 나오는 양 — 수정자 carry.<자원> */
  carry: number;
}

export const ORES: Record<OreId, OreDef> = {
  copper: {
    id: 'copper', name: '구리', icon: '구', resource: 'ore_copper',
    chance: 0.7, count: [1, 2], reserve: [800, 1200], guarantee: 3,
    overlay: 0x3fa89a,
    cue: { color: 0x6f9c86, count: 26, size: [0.35, 0.9] },
    lump: [0x5f8c78, 0x7fae96],
    mineTime: 16, carry: 4,
  },
  iron: {
    id: 'iron', name: '철', icon: '철', resource: 'ore_iron',
    chance: 0.55, count: [1, 2], reserve: [400, 700], guarantee: 2,
    overlay: 0xa5533a,
    cue: { color: 0x8e5a44, count: 26, size: [0.35, 0.9] },
    lump: [0x5a4038, 0x7a4c3a],
    mineTime: 20, carry: 3,
  },
  gold: {
    id: 'gold', name: '금', icon: '금', resource: 'ore_gold',
    chance: 0.25, count: [1, 1], reserve: [80, 200], guarantee: 1,
    overlay: 0xe0c040,
    cue: { color: 0x8d877a, sparkle: 0xf2cf4a, count: 22, size: [0.3, 0.75] },
    lump: [0x8a7d5a, 0xd8b84a],
    mineTime: 34, carry: 1,
  },
};

export const ORE_ORDER: OreId[] = ['copper', 'iron', 'gold'];

export const VEIN = {
  /** 산 판정: 땅 높이 (m) 이상 · 경사 (높이/거리) 이상 */
  minHeight: 9,
  minSlope: 0.22,
  /** 후보 격자 간격 (m) · 맵 가장자리에서 띄우는 거리 */
  grid: 8,
  edge: 40,
  /** 영역 반지름 [최소, 최대] (긴 축 · 짧은 축 비율) — 꼭짓점 수 · 들쭉날쭉한 정도 */
  radius: [16, 24] as [number, number],
  aspect: [0.55, 0.8] as [number, number],
  points: 16,
  wobble: 0.22,
  /** 영역 안 표본 중 산이어야 하는 비율 */
  mountainShare: 0.6,
  /** 시작 지점에서 이 거리 안은 피한다 (m) · 첫 광맥은 이 거리 안에 두도록 노력 (m) */
  startClear: 70,
  nearMax: 260,
  /** 광맥끼리 가운데 거리 (m) */
  spacing: 70,
  /** 물에서 띄우는 거리 (m) */
  waterClear: 10,
  /** 매장량 띠: 남은 비율 이상이면 그 이름 (고갈 = 0) */
  bands: [
    { min: 0.66, name: '풍부' },
    { min: 0.33, name: '보통' },
    { min: 1e-6, name: '적음' },
    { min: 0, name: '고갈' },
  ],
  /** 오버레이 투명도 */
  opacity: 0.34,
  /** 광맥 하나에 지을 수 있는 광산 수 (여러 개면 매장량을 나눠 쓴다) */
  minesPerVein: 1,
  /** 생성 검사(디버그): 돌려 볼 시드 수 */
  checkRuns: 100,
};

/** 남은 비율 → 띠 이름 */
export function veinBand(left: number, max: number): string {
  if (left <= 1e-6) return '고갈';
  const r = left / Math.max(1, max);
  for (const b of VEIN.bands) if (r >= b.min && b.min > 0) return b.name;
  return '적음';
}
