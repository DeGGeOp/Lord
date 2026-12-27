/**
 * 팔도 전략 (systems/CampaignSystem · ui/CampaignMap). 모든 숫자는 여기서 정한다.
 *
 * 두 층: 지금 보는 지역 한 곳(활성)은 지금까지처럼 사람 하나하나까지 모두 돌리고,
 * 나머지 지역(비활성)은 실제 건물·가구·자원 목록을 가진 채 게임 한 시간마다 간추려 셈한다 (data/ai/abstract).
 * 지역 사이는 한반도 지도의 실제 땅으로 이어진다 — 고개·나루·뱃길을 지나는 길을 지형에서 찾는다 (korea/Marches).
 */
export type RouteKind = 'land' | 'sea';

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
  /** 고을 둘레(WORLD.home) 가장자리에서 이만큼 안쪽에 들면 부대가 실제 병사가 된다 (m) */
  homeInset: 26,
  /** 날마다 지도 알림 줄에 남기는 수 */
  logMax: 60,
};

/** 이웃 지역 짝 (새 게임 화면의 걷는 시간 어림 · sea = 뱃길로만 닿는 섬). 게임 안의 이웃은 지도의 국경에서 셈한다 */
export const LINKS: [string, string, 'sea'?][] = [
  ['gwanbuk', 'gwanseo'], ['gwanbuk', 'gwandong'], ['gwanseo', 'haeseo'], ['haeseo', 'gyeonggi'], ['gyeonggi', 'gwandong'], ['gyeonggi', 'hoseo'],
  ['gwandong', 'hoseo'], ['gwandong', 'yeongnam'], ['hoseo', 'yeongnam'], ['hoseo', 'honam'], ['honam', 'yeongnam'],
  ['honam', 'jeju', 'sea'], ['yeongnam', 'jeju', 'sea'],
];

/** 세력 깃발 색 (진한 색 — 지도 칠하기). 지역 바탕색(data/regions mapColor)과 따로 */
export const FACTION_COLORS: Record<string, string> = {
  gwanbuk: '#4f6b8a', gwanseo: '#b0702c', haeseo: '#8c3b3b', gyeonggi: '#c49a1c', gwandong: '#3f7f5a',
  hoseo: '#7a5aa0', honam: '#c0502f', yeongnam: '#2f6f86', jeju: '#5d5d5d',
};
/** 주인 없는 고을 (AI 세력 수를 줄였을 때) 색 */
export const NEUTRAL_COLOR = '#b9ad94';

/**
 * 부대. 출정한 병사는 고을 둘레를 벗어나면 행군 줄 하나가 되고, 땅 위 길을 따라 하루하루 나아간다.
 */
export const ARMY = {
  /** 병사 한 명이 하루에 먹는 군량 (쌀) */
  ration: 0.6,
  /** 땅 위 행군의 군량 날 수 = 가는 날 × rationTrip + rationStay (적어도 rationMin) */
  rationTrip: 2,
  rationStay: 4,
  rationMin: 6,
  /** AI: 성벽이 있는 고을을 칠 때 군량 배율 · 떠나는 고을에 남겨 둘 먹을 것 (며칠치) · 원군은 공격군의 이 몫 이상일 때 보낸다 */
  siegeRations: 1.8,
  keepDays: 20,
  /** AI: 전쟁 중 고을에 남겨 두는 병사 몫 (원하는 병사 수의 몇 할 — 태세별) */
  keepAtWar: { aggressive: 0.15, balanced: 0.22, defensive: 0.35 },
  /** AI: 성벽 없는 고을은 나갈 병사가 지키는 병사의 이 배 이상이면 친다 */
  attackOdds: 0.8,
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
 * 땅 위 행군 (한반도 한 장). 길은 실제 지형에서 찾고, 걸리는 날은 거리와 험함에서 나온다.
 * 기준: 병사는 초속 2.4m로 걷지만 하루의 절반쯤만 걷는다 (쉬고 밥 짓고 진 치는 시간).
 */
export const MARCH = {
  /** 굵은 칸 한 변 (실제 km — 1/50이면 40m) */
  cellKm: 2,
  /** 들길로 하루에 가는 거리 (m) · 기울기 1당 더디어지는 배수와 그 한도 */
  perDay: 900,
  slope: 5,
  slopeMax: 4,
  /** 배로 하루에 가는 거리 (m) · 배를 대고 타고 내리는 날 */
  boatPerDay: 1500,
  embark: 1,
  /**
   * 물 건너기. brook = 이보다 좁은 개울은 그냥 건넌다 (m) · fordW = 여울이 따로 없어도 얕은 데를 골라 걸어 건너는 폭 (m)
   * cross = 건너는 데 드는 날: 여울 · 떼를 엮어 큰 강 · 나루의 배 (다리와 임시 다리·큰물은 data/bridgeWar march)
   * seek = 길에서 이만큼 안의 여울이나 나루로 돌아간다 · weave = 같은 강을 이 거리 안에서 두 번 건너면 강가를 따라 걷는 것으로 본다 (실제 km)
   */
  brook: 4,
  fordW: 9,
  cross: { ford: 0.05, wide: 0.9, ferry: 0.2 },
  seek: 5,
  weave: 16,
  /** 겨울: 모든 길에 더하는 몫 · 기울기 몫 · 높은 곳(지도 높이/실제 km 단위)과 그 몫 · 한도 */
  winter: { base: 0.15, slope: 2.5, high: 6, highAdd: 0.4, max: 1.2 },
  /** 두 부대가 이 거리(m) 안에 들면 싸운다 */
  meet: 90,
  /** 국경 경보: 적이 우리 땅까지 이만큼(m, 1/50 기준 — 크기 보정 borderAlert) 남으면 알린다 */
  alert: 900,
  /** 화친 중인 남의 땅을 지나면 깎이는 관계 점수 · 도발 */
  trespass: { score: 6, provoked: 4 },
  /** 화면: 한 부대에 보이는 사람 수 · 보이는 거리(m) · 줄 사이(m) */
  view: { men: 40, near: 600, row: 1.7 },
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
  keep: 0.75,
};
