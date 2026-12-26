/**
 * 지역의 성격 (data/regions의 land). 땅 모양·숲은 한반도 지도(korea/)가 정하고, 여기서는 그 밖의 것만 정한다:
 * 짐승·물고기 구성, 기온, 간추린 셈(적 AI)이 낚시터를 지을 만한지 볼 물가.
 */
export interface LandParams {
  /** 큰 강 · 개울이 있는 정도 (0이면 없음) */
  rivers: number;
  streams: number;
  /** 바다가 닿나 · 섬인가 */
  sea?: boolean;
  island?: boolean;
  /** 기온: 겨울 길이(일) · 추위 수정자 — 아직 데이터만 (계절 효과는 경제·생활 단계에서) */
  climate: { winterDays: number; cold: number };
  /** 짐승·물고기 종 구성: 종별 수용력 배율 (없으면 1, 0이면 그 종 없음) */
  animals: Partial<Record<string, number>>;
  fish: Partial<Record<string, number>>;
}

const base: LandParams = { rivers: 1, streams: 1, climate: { winterDays: 30, cold: 0 }, animals: {}, fish: {} };
const L = (o: Partial<LandParams>): LandParams => ({ ...base, ...o });

export const LANDS: Record<string, LandParams> = {
  gwanbuk: L({ streams: 3, climate: { winterDays: 45, cold: 0.3 }, animals: { boar: 1.6, deer: 1.5, pheasant: 0.7, hare: 0.8 } }),
  gwanseo: L({ rivers: 2, sea: true, climate: { winterDays: 40, cold: 0.2 }, fish: { carp: 1.3 } }),
  haeseo: L({ sea: true, climate: { winterDays: 35, cold: 0.1 } }),
  gyeonggi: L({}),
  gwandong: L({ streams: 3, sea: true, climate: { winterDays: 40, cold: 0.2 }, animals: { boar: 1.3, deer: 1.2 } }),
  hoseo: L({ rivers: 3, streams: 2 }),
  honam: L({ rivers: 2, sea: true, climate: { winterDays: 25, cold: -0.1 } }),
  yeongnam: L({ streams: 2 }),
  jeju: L({ rivers: 0, streams: 2, island: true, climate: { winterDays: 15, cold: -0.3 }, animals: { boar: 0.5, deer: 0.3, roe: 1.3 }, fish: { mackerel: 1.4 } }),
};

// ─────────────────────────────────────────────────────────────
// 땅 소유 · 자작지 (systems/LandSystem). 모든 논·밭은 처음에 나라 땅(관유지)이고,
// 그 안의 일부를 떼어 가구에 나눠 주면 그 가구의 자작지(땅 조각)가 된다.
// ─────────────────────────────────────────────────────────────
export const LAND = {
  /** 나눠 주기: 집(부지 가운데)에서 이보다 먼 땅 → mode에 따라 경고만(warn) 또는 막음(block) */
  maxDistance: 150,
  distanceMode: 'warn' as 'warn' | 'block',
  /** 나눠 줄 수 있는 땅의 총 비율 상한 (경작지 전체 넓이 대비, null = 없음) */
  shareCap: null as number | null,
  /** 떼어 줄 조각 최소 넓이 (㎡) · 남는 나라 땅 최소 넓이 (그보다 작으면 통째로 준다) */
  minParcel: 20,
  minRemain: 15,
  /** 경계: 논 → 논두렁 / 밭 → 낮은 돌 경계 (높이·폭 m), 경계가 생기는 연출 시간 (초) */
  border: { ridgeH: 0.16, ridgeW: 0.32, stoneH: 0.2, stoneW: 0.28, rise: 1.6 },
  /** 가구 표식: 모서리의 작은 나무 푯말 (글자 없음, 가구 색 띠) */
  marker: { h: 0.95, w: 0.16, band: 0.12 },
  /** 가구 색 (가구 id 순서로 돌려 쓴다) */
  householdColors: [0xd0573f, 0x3f7fd0, 0xd0a23f, 0x5fae5a, 0x9a5fc0, 0x3fb0a8, 0xc0608a, 0x7a8a3f, 0xc77d3a, 0x4f63b0],
};

/**
 * 농사 (나라 땅·자작지 공통). 일꾼이 김매는 시간이 쌓여 곡식이 자라고(성장 단계), 다 자라면 거둔다.
 * 자라는 빠르기는 철마다 다르다 (season). 수확량 = 넓이 × perM2 × 땅심 × 수정자 farm.yield (자작지는 가구 수정자도).
 * - 나라 땅: 가장 가까운 식량 창고(없으면 관아)로 바로 들어간다 (장부 '수확')
 * - 자작지: 가구 곳간으로 (세금은 운반 일꾼이 곳간에서 식량 창고로 가져간다)
 */
export const CROP = {
  /** 한 번 거두기까지 필요한 일 (㎡당 일꾼·초) */
  workPerM2: { paddy: 8, dryfield: 6 },
  /** ㎡당 수확 (쌀) */
  perM2: { paddy: 0.05, dryfield: 0.04 },
  /** 철마다 자라는 빠르기 (봄·여름·가을·겨울). 간추린 셈(data/ai/abstract)도 같은 값을 쓴다. 겨울은 보리·움파뿐이라 더디다 */
  season: [1.1, 1.2, 1.4, 0.3],
  /** 거둘 때 함께 나는 볏짚 (곡식 1당) — 실제로도 낟알과 비슷한 무게가 난다. 초가집 한 채에 16 */
  straw: { paddy: 1.2, dryfield: 0.8 },
  /** 성장 단계 이름 (진행도 0~1을 나눈다 — 오버레이·패널) */
  stages: ['갈아엎음', '모·싹', '자람', '이삭', '익음'],
  /** 성장 색 (흙 → 초록 → 누런빛) */
  colors: [0x8a6a44, 0x86a85a, 0x5c9a46, 0x9aa848, 0xd0b050],
  /** 자작지 곳간이 다 차면: 'tax' = 남는 양은 식량 창고로 (기본) / 'stop' = 곳간 용량까지만 거둔다 */
  overflow: 'tax' as 'tax' | 'stop',
  /** 곳간 건물이 없어도 집 안 독에 두는 양 (가구 곳간 기본 용량) */
  baseStore: 10,
};
