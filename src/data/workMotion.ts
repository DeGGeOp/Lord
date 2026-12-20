/**
 * 일하는 사람의 동작 데이터 (렌더: render/people/anim · PeopleView, 시뮬레이션: BuildCrewSystem · FarmSystem · VillagerSystem).
 *
 * 건설 일꾼은 '주섬주섬' 하나만 쓴다 — 건물 둘레 땅에 서서 건물 쪽으로 살짝 숙이고 두 손을 꼼지락거린다.
 * 연장은 들지 않는다. 부재가 나타나면 가장 가까운 일꾼이 폴짝 뛰거나 고개를 끄덕인다.
 */

export interface ActionDef {
  name: string;
  /** 렌더 동작: anim의 클립 이름, 'fidget' = 주섬주섬(절차적), null = 그냥 서 있기 */
  clip: string | null;
  /** 손에 드는 것 (없으면 빈손) */
  tool?: 'hoe' | 'mallet';
  /** 지속 시간 범위 (초) */
  time: [number, number];
  /** 이 동작 동안 일이 된다 (건설 노동량·농사 효율) */
  work: boolean;
}

export const ACTIONS: Record<string, ActionDef> = {
  // 건설
  fidget:      { name: '주섬주섬', clip: 'fidget', time: [3, 7], work: true },
  hop:         { name: '폴짝',    clip: 'hop',    time: [0.5, 0.5], work: true },
  nod:         { name: '끄덕',    clip: 'nod',    time: [0.6, 0.6], work: true },
  // 논·밭 (systems/FarmSystem)
  hoe_field:   { name: '김매기',  clip: 'hoe', tool: 'hoe', time: [4, 9], work: true },
  rest:        { name: '쉬기',    clip: null,  time: [2, 4], work: false },
  // 일 없는 사람의 집안일 (data/labor LABOR.chore)
  pound_cloth: { name: '다듬이질', clip: 'hammerKneel', tool: 'mallet', time: [5, 10], work: false },
};

/** 주섬주섬: 사람마다 범위 안에서 무작위 (seed) — 여러 명이 똑같이 움직이지 않게 */
export const FIDGET = {
  /** 리듬 빠르기 배율 */
  speed: [0.85, 1.2] as [number, number],
  /** 기본 바운스 (초당 횟수) */
  bounceHz: 2.2,
  /** 바운스 크기 (m) */
  bounce: [0.008, 0.02] as [number, number],
  /** 손 움직임 크기 배율 */
  hands: [0.7, 1.2] as [number, number],
  /** 손 꼼지락 빠르기 (초당) */
  handHz: 1.7,
  /** 앞으로 숙이는 정도 (라디안) */
  lean: 0.2,
  /** 고개 갸웃: 몇 초마다, 한 번 길이, 각도 */
  tiltEvery: [3, 8] as [number, number],
  tiltTime: 1.0,
  tiltAngle: 0.28,
  /** 한 번 끝나면: 반 발짝 옆걸음 확률, 거리, 방향 바꾸는 각도(라디안) */
  stepChance: 0.35,
  step: [0.3, 0.5] as [number, number],
  turn: 0.35,
  /** 한 번 끝나면 다른 작업 지점으로 옮기는 확률 */
  moveChance: 0.3,
};

/** 부재가 나타날 때 반응 */
export const REACT = {
  /** 이 거리 안의 가장 가까운 일꾼 */
  radius: 3.2,
  kinds: [['hop', 1], ['nod', 1]] as [string, number][],
};

/** 작업 지점 (건물 몸체 바깥 둘레 땅) */
export const WORK_SPOTS = {
  /** 지점 간격 (m) */
  spotGap: 1.15,
  /** 지점끼리 최소 거리 */
  minApart: 0.8,
  /** 기단 가장자리에서 둘레 걷는 길까지 */
  bodyGap: 0.5,
  /** 둘레를 따라 걷는 속도 (걷기 속도 배율) */
  walkMul: 0.8,
};

/** 먼 거리 단순화: 이 거리(m) 밖은 바운스만 (손 동작 생략) */
export const WORK_LOD = { farDist: 70 };

export function pickWeighted(list: [string, number][], r: number): string | undefined {
  const total = list.reduce((a, [, w]) => a + w, 0);
  if (total <= 0) return undefined;
  let x = r * total;
  for (const [id, w] of list) if ((x -= w) <= 0) return id;
  return list[list.length - 1][0];
}
