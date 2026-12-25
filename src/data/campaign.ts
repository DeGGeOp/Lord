/**
 * 팔도 전략 (systems/CampaignSystem · ui/CampaignMap). 모든 숫자는 여기서 정한다.
 *
 * 두 층: 지금 보는 지역 한 곳(활성)은 지금까지처럼 사람 하나하나까지 모두 돌리고,
 * 나머지 지역(비활성)은 실제 건물·가구·자원 목록을 가진 채 게임 한 시간마다 간추려 셈한다 (data/ai/abstract).
 * 지역 사이는 길 그래프(ROUTES)로 잇는다 — 뭍길 · 나루(강 건너기) · 뱃길. 길마다 걸리는 날과 겨울 영향이 있다.
 */
export type RouteKind = 'land' | 'river' | 'sea';
/** 관문이 서는 방향 (지도 가장자리) */
export type Dir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

export interface RouteDef {
  id: string;
  a: string;
  b: string;
  kind: RouteKind;
  /** 부대가 걷는 날 (게임 날, 보통 철) */
  days: number;
  /** 겨울 배율 (걸리는 날 × 이 값). 0이면 겨울에 막힘 */
  winter: number;
  /** 길 이름 (지도에 쓰는 글) */
  name: string;
}

export const CAMPAIGN = {
  /** 한 해 · 한 철 (게임 날) — SaveSlots·ExamSystem과 같은 달력 */
  year: 120,
  season: 30,
  /** 겨울 철 번호 (0 봄 · 1 여름 · 2 가을 · 3 겨울) */
  winterSeason: 3,
  /** 비활성 지역 셈 주기 (게임 날) — 한 시간 */
  tick: 1 / 24,
  /** 한 프레임에 셈할 수 있는 지역 수 (밀린 시간은 다음 프레임에 — 2ms 안) */
  regionsPerFrame: 3,
  /** 관문: 지도 가장자리에서 이만큼 안쪽 (m) · 물·비탈을 피해 가장자리를 따라 찾는 폭 */
  gate: { inset: 26, search: 260, step: 8, maxSlope: 0.3 },
  /** 뱃길 관문(나루터): 바다 깊이 −10 m 뭍 */
  dockDepth: -10,
  /** AI 배치용 지형: 이 격자(m)로 다시 만든다 (실제 2 m보다 거칠고 빠르다) */
  aiTerrainCell: 6,
  /** 날마다 지도 알림 줄에 남기는 수 */
  logMax: 60,
};

/**
 * 길 그래프. 실제 지리를 따라 이웃 도를 잇는다 (옛 큰길 이름은 대략).
 * 제주는 뱃길로만 닿는다. 관북 길은 겨울에 크게 느려진다.
 */
export const ROUTES: RouteDef[] = [
  { id: 'buk-seo', a: 'gwanbuk', b: 'gwanseo', kind: 'land', days: 9, winter: 2, name: '개마 고갯길' },
  { id: 'buk-dong', a: 'gwanbuk', b: 'gwandong', kind: 'land', days: 8, winter: 1.8, name: '철령 길' },
  { id: 'seo-hae', a: 'gwanseo', b: 'haeseo', kind: 'river', days: 5, winter: 1.3, name: '대동강 나루' },
  { id: 'hae-gyeong', a: 'haeseo', b: 'gyeonggi', kind: 'river', days: 4, winter: 1.3, name: '임진 나루' },
  { id: 'gyeong-dong', a: 'gyeonggi', b: 'gwandong', kind: 'land', days: 6, winter: 1.5, name: '관동 큰길' },
  { id: 'gyeong-ho', a: 'gyeonggi', b: 'hoseo', kind: 'land', days: 4, winter: 1.2, name: '삼남 큰길' },
  { id: 'dong-ho', a: 'gwandong', b: 'hoseo', kind: 'land', days: 6, winter: 1.5, name: '죽령 길' },
  { id: 'dong-yeong', a: 'gwandong', b: 'yeongnam', kind: 'land', days: 7, winter: 1.4, name: '동해 바닷길(뭍)' },
  { id: 'ho-yeong', a: 'hoseo', b: 'yeongnam', kind: 'land', days: 5, winter: 1.4, name: '새재 길' },
  { id: 'ho-nam', a: 'hoseo', b: 'honam', kind: 'river', days: 4, winter: 1.2, name: '금강 나루' },
  { id: 'nam-yeong', a: 'honam', b: 'yeongnam', kind: 'land', days: 6, winter: 1.3, name: '팔량치 길' },
  { id: 'nam-ju', a: 'honam', b: 'jeju', kind: 'sea', days: 5, winter: 0, name: '제주 뱃길' },
  { id: 'yeong-ju', a: 'yeongnam', b: 'jeju', kind: 'sea', days: 7, winter: 0, name: '남해 뱃길' },
];

export const ROUTE_KIND_NAME: Record<RouteKind, string> = { land: '뭍길', river: '나루', sea: '뱃길' };

/** 세력 깃발 색 (진한 색 — 지도 칠하기). 지역 바탕색(data/regions mapColor)과 따로 */
export const FACTION_COLORS: Record<string, string> = {
  gwanbuk: '#4f6b8a', gwanseo: '#b0702c', haeseo: '#8c3b3b', gyeonggi: '#c49a1c', gwandong: '#3f7f5a',
  hoseo: '#7a5aa0', honam: '#c0502f', yeongnam: '#2f6f86', jeju: '#5d5d5d',
};
/** 주인 없는 고을 (AI 세력 수를 줄였을 때) 색 */
export const NEUTRAL_COLOR = '#b9ad94';

/** 이 지역에 닿는 길들 */
export const routesOf = (region: string) => ROUTES.filter((r) => r.a === region || r.b === region);
export const otherEnd = (r: RouteDef, region: string) => (r.a === region ? r.b : r.a);

/**
 * 부대 (지도 위 말). 출정한 병사는 지역 지도에서 빠져 말 하나가 되고, 길을 따라 하루하루 나아간다.
 */
export const ARMY = {
  /** 병사 한 명이 하루에 먹는 군량 (쌀) · 출정할 때 기본으로 지고 가는 날 수 */
  ration: 0.6,
  rationDays: 12,
  /** AI: 성벽이 있는 고을을 칠 때 군량 배율 · 떠나는 고을에 남겨 둘 먹을 것 (며칠치) · 원군은 공격군의 이 몫 이상일 때 보낸다 */
  siegeRations: 1.8,
  keepDays: 20,
  reliefMin: 0.8,
  /** 군량이 떨어지면 하루에 이 비율씩 달아난다 · 사기가 lowMorale 아래면 그 절반씩 */
  desertNoFood: 0.06,
  lowMorale: 0.3,
  /** 사기: 군량이 있으면 하루에 회복 · 없으면 깎임 */
  moraleUp: 0.03,
  moraleDown: 0.08,
  /** 겨울 길 (route winter > 1): 하루에 이 비율 병사 잃음(동상) — 관북 세력은 coldResist배 */
  winterLoss: 0.01,
  coldResist: 0.3,
  coldFaction: 'gwanbuk',
  /** 지휘관이 있으면 걷는 빠르기 · 사기 배율 */
  commanderSpeed: 1.1,
  commanderMorale: 1.15,
  /** 보이는 범위: 내 지역·내 부대에서 길 몇 개 건너까지 적 부대가 보인다 */
  vision: 1,
  /** 출정할 수 있는 최소 인원 */
  minSize: 3,
  /** 보급 수레: 한 수레에 싣는 양 · 걷는 빠르기 배율 */
  cartCap: 120,
  cartSpeed: 0.8,
};

/**
 * 자동 전투 (campaign/battle). 실제 병종 능력치(data/units)와 수정자로 힘을 셈한다:
 * 한 사람 힘 = (공격 × atkW + 방어 × defW) × 체력 비율 × (0.5 + 0.5 × 사기) × 수정자.
 * rounds번 주고받으며 매 차례 상대 힘 비율 × lossRate만큼 잃는다. 사기가 routMorale 아래로 꺾이면 물러난다.
 * 보정: scripts/campaign-test.cjs 가 같은 병력을 실제 전투(CombatSystem)로 돌려 비교한다.
 */
export const BATTLE = {
  atkW: 1,
  defW: 0.7,
  rounds: 8,
  lossRate: 0.09,
  moralePerLoss: 1.4,
  routMorale: 0.25,
  /** 무작위 폭 (±) */
  luck: 0.12,
  /** 지키는 쪽 보너스 · 관아에서 지킬 때 더 (방어 건물) */
  defender: 1.1,
  hall: 1.25,
  /** 지키는 병사 병종 · 주인 없는 고을 지킴이 수 */
  garrisonUnit: 'podol',
  neutralGarrison: 6,
  /** 진 쪽이 물러나며 더 잃는 비율 */
  routLoss: 0.15,
};

/** 점령 (campaign 점령 · 7단계) */
export const OCCUPY = {
  /** 점령 직후 민심 불안 · 하루에 내리는 몫 · 불안만큼 생산이 줄어드는 배율 */
  unrest: 0.8,
  unrestDecay: 0.006,
  unrestProd: 0.6,
  /** 점령 뒤 관아 내구도 · 하루 수리 */
  hallHpAfter: 0.3,
  hallRepair: 0.02,
  /** 점령하면 그 지역 자원 가운데 이만큼을 전리품으로 */
  plunder: 0.35,
  /** 점령하고 남는 병사(지킴이)로 두는 몫 */
  keep: 0.5,
};
