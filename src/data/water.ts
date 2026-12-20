import type { AgeGroup } from './labor';
import type { Sex } from './appearance/types';

/**
 * 우물과 물 (수맥 없이 — 어디에 지어도 물이 나온다: world/waterSource.hasWater).
 * 우물 모양 수치는 WELL, 가구 물독·물 긷기 수치는 WATER. 시간은 초, 양은 L.
 */

/** 우물 모양 (건물 로컬 m, 원점 = 우물 가운데 땅, +Z = 정면) */
export const WELL = {
  /** 우물 안 반지름 / 몸체 바깥 반지름 */
  innerR: 0.52,
  outerR: 0.92,
  /** 몸체 높이 (허리 높이) — 막돌 켜 수 */
  height: 0.74,
  courses: 4,
  /** 한 켜 돌 수 (켜마다 반 개씩 어긋난다) */
  stonesPerCourse: 12,
  /** 테두리 마감돌: 몸체보다 이만큼 넓고, 두께 */
  rimOver: 0.07,
  rimThick: 0.1,
  rimStones: 10,
  /** 수면 높이 (땅 기준, 우물 안) — 완공 때 여기까지 차오른다 */
  waterY: 0.1,
  /** 파기 단계: 어두운 구멍이 이 반지름까지 커진다 */
  holeR: 0.62,
  /** 기둥: 우물 양옆 (x = ±(outerR + gap)), 높이, 굵기 */
  post: { gap: 0.14, height: 2.25, r: 0.085, n: 2 as 2 | 4 },
  /** 가로대 높이 (도르래 고리가 매달린다) */
  barY: 1.95,
  /** 맞배 지붕: 덮는 폭(x)·깊이(z), 처마 높이, 용마루 높이, 재료 (plank 너와 판재 / thatch 볏짚) */
  roof: { span: 2.7, depth: 1.55, eaveY: 2.22, ridgeY: 2.72, material: 'plank' as 'plank' | 'thatch', boards: 7 },
  /** 물 긷는 자리 (각도: +X에서 정면 +Z 쪽으로, 도) — 한 번에 한 사람만 두레박을 쓴다 */
  spots: [90],
  /** 자리 반지름 (우물 가운데에서) — 받침돌은 자리 오른쪽 */
  spotR: 1.5,
  restStone: { side: 0.5, fwd: 0.1, r: 0.2, h: 0.12 },
  /**
   * 줄: 물 긷는 자리에서 바깥으로 한 줄 (첫 자리 거리·간격, m). 충돌체와 겹치는 자리는 조금씩 꺾는다.
   * max명이 넘으면 다른 우물로, 없으면 집에 갔다가 retry일 뒤 다시 온다. joinDist = 우물에서 이만큼 오면 줄에 선다
   */
  queue: { first: 1.0, gap: 0.85, max: 5, retry: 0.04, joinDist: 12 },
  /** 우물가 소품: 빨래돌·젖은 바닥 */
  laundry: { ang: -35, r: 1.95, w: 0.75, d: 0.45, h: 0.16 },
  wet: { r: 1.75 },
  /** 파낸 흙 더미 (파기 단계에 쌓이고 완공 때 사라진다) */
  spoil: { ang: 205, r: 2.3, size: 1.0 },
  /** 터 표시 말뚝 수 / 새끼줄 반지름 */
  stakes: 8,
  markR: 1.25,
  /** 점유: 몸채(우물+기둥) 반지름, 출입로(물 긷는 자리 둘레) 반지름 */
  coreR: 1.12,
  clearR: 2.0,
  /** 지붕 처마 점유 여유 */
  eaveMargin: 0.15,
  /** 두레박: 반지름·높이, 줄 길이 (수면까지 대략) */
  bucket: { r: 0.13, h: 0.2 },
};

export type Vessel = 'bucket' | 'small' | 'jige';

export interface VesselDef {
  /** 한 번에 나르는 양 (L) */
  capacity: number;
  /** 두레박 한 번에 붓는 양으로 차는 횟수 범위 (사람마다) */
  draws: [number, number];
  /** 물 담고 걷는 속도 배율 (빈 그릇은 1) */
  speed: number;
  /** 나무 양동이 크기 (렌더, m) — 물지게는 양끝 통 하나 */
  r: number;
  h: number;
}

export const WATER = {
  /** 집 물통: 뚜껑 덮인 큰 나무 물통 (가구마다 하나, 부엌 옆) — 용량(L)·크기(m) */
  tub: { capacity: 120, r: 0.36, h: 0.64 },
  /** 한 사람이 하루에 쓰는 물 (L/일, 하루 = data/daynight DAY.length 초) */
  perPerson: 30,
  /** 물독이 이 비율 아래면 한 사람이 길으러 간다 / 이 비율 이상이면 다른 사람은 안 간다 */
  fetchBelow: 0.6,
  /** 물독 상태 문구 기준: 넉넉함 ≥ ample, 부족 > 0, 없음 = 0 */
  ample: 0.4,
  /** 물이 바닥난 뒤 만족도가 이 배율까지 떨어지는 데 걸리는 시간 (일) — 수정자 'satisfaction.water' */
  shortage: { floor: 0.55, days: 0.5, recover: 0.25 },
  /** 예전 세이브: 불러온 뒤 이 기간(일)은 물 부족 벌점 없음 */
  graceDays: 1,
  /** 우물 사용 반경 (m) — 이 안 가구가 쓴다 (집안 우물은 그 집이 먼저) */
  radius: 40,
  /** 물 길으러 가는 시각 (하루 비율) — 밤에는 안 간다 */
  hours: [0.24, 0.78] as [number, number],
  /** 확인 간격 (초) */
  interval: 1,
  /** 이 나이보다 어린 아이는 물을 긷지 않는다 */
  minAge: 7,

  /** 누가 어떤 그릇을 쓰는가 (위에서부터 맞는 줄) */
  vessels: [
    { age: 'child', vessel: 'small' },
    { age: 'adult', sex: 'f', vessel: 'bucket' },
    { age: 'adult', sex: 'm', vessel: 'jige' },
  ] as { age?: AgeGroup; sex?: Sex; vessel: Vessel }[],
  vessel: {
    bucket: { capacity: 18, draws: [2, 3], speed: 0.82, r: 0.155, h: 0.3 },
    small: { capacity: 9, draws: [1, 2], speed: 0.85, r: 0.115, h: 0.22 },
    jige: { capacity: 36, draws: [3, 4], speed: 0.8, r: 0.145, h: 0.3 },
  } as Record<Vessel, VesselDef>,

  /** 물 긷는 동작 길이 (초, [최소, 최대] — 사람마다 다르다) */
  act: {
    /** 집에서 빈 그릇 챙기기 */
    take: [0.8, 1.2],
    /** 그릇을 받침돌(땅)에 내려놓기 */
    set: [0.9, 1.3],
    /** 두레박 들어 던져 넣기 */
    throw: [0.8, 1.1],
    /** 줄이 풀려 내려가기 (물에 닿으면 물보라) */
    lower: [1.0, 1.5],
    /** 손을 번갈아 줄 당기기 */
    pull: [2.4, 3.6],
    /** 두레박 기울여 붓기 */
    pour: [1.2, 1.7],
    /** 두레박 테두리에 걸쳐 놓기 */
    hang: [0.7, 1.0],
    /** 똬리 얹고 동이 이기 / 물지게 메고 일어나기 */
    lift: [1.4, 2.0],
    /** 물독에 붓기 */
    jar: [1.6, 2.4],
    /** 빈 그릇 부엌 옆에 두기 */
    put: [0.6, 0.9],
  } as Record<string, [number, number]>,
  /** 여자가 물 담은 양동이를 똬리 위에 이는 비율 (나머지는 손잡이를 잡고 든다, 아이는 늘 손에) */
  headCarry: 0.55,
  /** 당기기: 한 손 한 번에 올라오는 줄 길이 (렌더), 한 번 당기는 시간 */
  pullStroke: 0.55,
  /** 기다리는 동안 고개 돌려 이야기하는 정도 (노이즈) */
  chat: { yaw: 0.7, speed: 0.35 },
  /** 렌더: 이 거리보다 가까울 때만 줄·물줄기·물방울 / 그 너머는 두레박 연출 생략 */
  detailDist: 45,
  /** 렌더: 이 거리보다 멀면 그릇 수면 출렁임 생략 */
  sloshDist: 30,
};

/** 이 사람이 쓰는 그릇 */
export function vesselOf(age: AgeGroup, sex: Sex): Vessel {
  for (const r of WATER.vessels) if ((!r.age || r.age === age) && (!r.sex || r.sex === sex)) return r.vessel;
  return 'bucket';
}

/** 여자가 물 담은 양동이를 머리에 이는가 (아니면 손잡이를 잡고 든다) — 사람마다 */
export const headCarry = (seed: number) => ((seed * 2654435761) >>> 0) / 4294967296 < WATER.headCarry;

/** 한 가구가 1초에 쓰는 물 (L) */
export const usePerSecond = (members: number, dayLength: number) => (members * WATER.perPerson) / dayLength;
