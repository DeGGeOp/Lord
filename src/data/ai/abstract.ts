import { FORAGE } from '../forage';
import { CROP } from '../land';
import type { ResourceId } from '../resources';

/**
 * 비활성 지역 간추린 셈 (campaign/abstractSim). 게임 한 시간마다 지역 하나를 이 표로 셈한다.
 * 실제 건물·가구·자원 목록은 그대로 가진다 — 사람이 걷고 나르는 것만 빼고 '하루에 얼마'로 바꾼 것.
 *
 * 보정 (scripts/campaign-test.cjs · docs/reference/campaign_calibration.md):
 * 같은 마을을 전체 시뮬과 간추린 셈으로 나란히 돌려 하루 생산량을 맞춘다. 아래 out 값은 그 시험의 결과를 반올림한 것.
 */
export interface AbsJob {
  /** 채울 수 있는 일꾼 수 */
  workers: number;
  /** 일꾼 한 명이 하루에 내는 양 (일꾼이 다 차면 workers × out) */
  out: Partial<Record<ResourceId, number>>;
}

export const ABSTRACT = {
  /** 건물 공정 양을 날수로 나누는 값 · 연구 하나마다 생산/군사가 느는 몫 · 하루에 훈련하는 군사 */
  buildWork: 60, techProd: 0.03, techMil: 0.04, trainPerDay: 0.8,
  /** 사람 가운데 일하는 어른 비율 (시작 마을: 어른 10 · 아이 5) */
  adultFrac: 0.66,
  /** 한 사람이 하루에 먹는 양 = 어른 0.6 · 아이 0.35 (data/food) 를 섞은 값 */
  eat: 0.6 * 0.66 + 0.35 * 0.34,
  /** 먹는 차례 (data/food 순서와 같게) */
  foods: ['rice', 'fish', 'meat', 'veg', 'egg'] as ResourceId[],
  /** 일하는 시간 비율: 하루 가운데 낮 일하는 몫 (밤·밥·쉼 빼고) — 이미 out에 들어 있다. 기록용 */
  dayShare: 0.55,

  /** 건물별 일 (지금 게임의 채집 거점 · 생산 건물) */
  jobs: {
    lumber_camp: { workers: 5, out: { wood: 6.5 } },
    quarry: { workers: 5, out: { stone: 5.5 } },
    clay_pit: { workers: 5, out: { clay: 6 } },
    fishing_hut: { workers: 4, out: { fish: 6 } },
    hunting_lodge: { workers: 5, out: { meat: 4, hide: 0.6 } },
    mine: { workers: 6, out: { ore_iron: 1.6 } },
  } as Record<string, AbsJob>,
  /**
   * 논·밭 (부지): 실제 게임은 일꾼이 ㎡당 CROP.workPerM2 일·초를 들여야 한 번 거두고, 한 번에 ㎡당 CROP.perM2.
   * 일꾼 하루 일하는 시간(workSec) ÷ workPerM2 × perM2 = 일꾼 하루 소출. perWorker = 일꾼 한 명이 맡는 넓이 (일자리 수).
   * (예전 셈은 perM2를 하루 소출로 잘못 써 다섯 배쯤 많았다 — 보정 기록 docs/reference/campaign_calibration.md)
   */
  workSec: 400,
  fields: {
    paddy: { workPerM2: 8, perM2: 0.05, out: 'rice' as ResourceId, perWorker: 260, straw: CROP.straw.paddy },
    dryfield: { workPerM2: 6, perM2: 0.04, out: 'veg' as ResourceId, perWorker: 220, straw: CROP.straw.dryfield },
    /** 화전: 일은 적게 들지만 땅심이 빠져 소출이 적다 (묵히는 땅까지 친 평균) */
    hwajeon: { workPerM2: 4, perM2: 0.018, out: 'veg' as ResourceId, perWorker: 260, straw: 0.05 },
  },
  /**
   * 논·밭 짓기: 한 해 평균 소출(일꾼이 다 찼을 때)이 먹는 양 × (1 + foodSurplus)에 못 미치면 더 짓는다.
   * 어른 가운데 farmShare까지만 논밭 일자리. 먹을 것이 foodEnoughDays만큼 쌓이면 더 짓지 않는다.
   * (예전: 어른의 절반·60일 — 사람이 늘수록 겨울마다 바닥나 비축이 0이었다)
   */
  farmShare: 0.75,
  foodSurplus: 0.5,
  foodEnoughDays: 240,
  /**
   * 비축: 먹을 것이 priorityDays일치 아래면 먹을거리 일에 먼저 일꾼을 보낸다.
   * 사람 늘기는 비축이 foodDays일치일 때 0, reserveDays일치일 때 다 (겨울 30일 + 넉넉히).
   */
  priorityDays: 40,
  reserveDays: 90,
  /** 연무장이 없을 때 관아 포졸 (하루 몇 명 · 원하는 수의 몇 할까지) */
  levyPerDay: 0.3,
  levyShare: 0.5,
  /**
   * 손 채집: 일자리가 없는 어른은 둘레에서 나무·돌·흙을 조금씩 줍는다 (실제 게임의 시작 일꾼처럼 — 벌목장 없이도
   * 첫 집을 짓는다). 한 명 하루 양. 벌목장이 생기면 그쪽 일자리로 간다.
   */
  forage: FORAGE.perDay,
  /**
   * 이보다 적은 자재가 있으면 어른 가운데 forageShare는 늘 줍는다 — 채석장 한 채(돌 22) 값은 모을 수 있게.
   * (일자리가 사람보다 많으면 줍는 사람이 없어 돌 0에서 몇 해씩 멈추던 막힘)
   */
  forageBelow: { wood: 45, stone: 40, clay: 30, straw: 30 } as Partial<Record<ResourceId, number>>,
  forageShare: 0.12,
  /** 쌓인 양이 이만큼 넘는 자재를 내는 일에는 일꾼을 덜 보낸다 (무게 × saturateW). 먹을거리는 foodEnoughDays로 본다 */
  saturate: 400,
  saturateW: 0.1,
  /** 먹을거리가 아닌 자원이 쌓일 수 있는 양 = base + 사람 × perPop. 넘치면 삭거나 버린다 (볏짚이 끝없이 쌓이던 것) */
  keepMax: { base: 800, perPop: 6 },
  /** 모자란 자재 → 그것을 내는 건물 */
  producer: { wood: 'lumber_camp', stone: 'quarry', clay: 'clay_pit', straw: 'field:paddy', meat: 'hunting_lodge', fish: 'fishing_hut', rice: 'field:paddy' } as Partial<Record<ResourceId, string>>,
  /** 일꾼 나누기 차례: 먹을 것이 모자라면 먹을거리 일이 먼저 (AI 노동 비율이 이 뒤에 무게를 바꾼다) */
  foodJobs: ['field:paddy', 'field:dryfield', 'field:hwajeon', 'fishing_hut', 'hunting_lodge'],

  /** 집 (사람 수 한도) — 건물 role housing capacity를 그대로 쓰고, 관아는 이만큼 */
  hqHousing: 0,
  /**
   * 사람 늘기: 먹을 것이 foodDays일치 넘게 있고 집에 빈자리가 있으면 하루에 (사람 × growth)씩 (최소 minGrow).
   * 굶으면 하루에 (사람 × starve)씩 준다.
   */
  growth: 0.006,
  minGrow: 0.08,
  foodDays: 30,
  starve: 0.03,
  /** 논·밭 한 종류가 이만큼 넘으면 새로 놓지 않고 가장 작은 것을 넓힌다 (목록이 길어지지 않게) · 한 뙈기 최대 넓이 */
  fieldPieces: 10,
  fieldMax: 3000,
  /** 집 빈자리가 이만큼 넘으면 집을 더 짓지 않는다 */
  houseSpare: 4,
  /** 병사 유지: 한 명이 하루에 먹는 쌀 (먹는 양 위에 더) · 훈련 비용은 data/military */
  soldierRice: 0.15,
  /** 시작 병사 (관아 지킴이) 와 사람당 병사 한도 */
  garrisonStart: 4,
  garrisonPerPop: 0.18,
  /** 겨울에는 논밭 소출이 없다 (계절 배율 — 생태와 같은 뜻) */
  seasonYield: CROP.season,
  /** 집 한 채 넓이로 보는 부지 (배치 간격 m) · 건물 사이 여백 (m) */
  spacing: 4,
};
