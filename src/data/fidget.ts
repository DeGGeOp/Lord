/**
 * 건설 일꾼의 '주섬주섬'과 '뚝딱' (시뮬레이션: systems/BuildCrewSystem, 렌더: render/people/anim fidgetPose · PeopleView).
 *
 * - 자세는 작업 높이(맡은 지점에서 가장 가까운 다음 부재의 높이, 땅 기준)로 고른다:
 *   낮음 = 쪼그리기·한쪽 무릎 / 중간 = 서기 / 높음 = 서서 올려다보기. 부재가 없으면 단계의 height (data/stages).
 * - 일은 '작은 동작 조각'의 연속이다. 다음 조각은 자세·연장별 가중치로, 길이는 범위 안에서 무작위.
 * - 손·상체·고개는 부드러운 노이즈로 움직여 같은 주기로 반복되지 않는다.
 * - 사람마다 성향(seed)이 있어 손 빠르기·두리번거림·쉬는 정도가 다르다.
 * - 망치는 '서서 하는 큰 공사'만: TOOL_RULE (노동 종류 × 작업 높이). 바닥 작업은 단계와 상관없이 앉아서 맨손.
 * - 망치질은 앞에 이미 선 부재(기둥·보·비계 기둥…)의 면을 친다: 왼손은 면에 손바닥을 대고(IK),
 *   오른손 망치 머리가 타격 지점에 닿는 순간이 타격 (HIT·SWING). 칠 부재가 없으면 서서 맨손.
 */

/** 작업 높이 구간 */
export type WorkLevel = 'low' | 'mid' | 'high';
/** 망치 결정 표: 노동 종류 × 작업 높이 → 손에 드는 것 (없는 노동 종류는 맨손) */
export const TOOL_RULE: Record<string, Record<WorkLevel, 'mallet' | 'none'>> = {
  build_heavy: { low: 'none', mid: 'mallet', high: 'mallet' },
  build_light: { low: 'none', mid: 'none', high: 'none' },
};

/** 망치질 타격 지점·선 자리 (m, 사람 크기 1 기준 — 사람 scale을 곱한다) */
export const HIT = {
  /** 타격 높이 범위 (선 바닥에서): 중간 = 가슴~어깨, 높음 = 머리 위 (치켜 치기) */
  mid: [0.95, 1.2] as [number, number],
  high: [1.45, 1.62] as [number, number],
  /** 부재 면에서 선 자리(발)까지 거리: 중간 / 높음 */
  standDist: 0.42,
  standDistHigh: 0.33,
  /** 비계 기둥 같은 보조 부재를 칠 곳으로 고를 때 점수 불이익 (m 거리만큼) — 기둥·보를 먼저, 없으면 비계 */
  auxPenalty: 1.6,
  /** 칠 부재를 찾는 거리 (둘레 지점에서, m) */
  searchDist: 2.4,
  /** 몸 반지름 (선 자리가 다른 부재 안에 들지 않게) */
  bodyR: 0.24,
  /** 왼손 손바닥: 타격 지점에서 면을 따라 왼쪽으로(면 폭 안으로 줄임)·아래로 (m) */
  palmSide: 0.22,
  palmDrop: 0.2,
  /** 손바닥이 면에서 떨어진 거리 (손 반지름 쯤) */
  palmGap: 0.05,
  /** 망치 머리가 면에서 떨어진 거리 (머리 반지름) */
  headGap: 0.05,
};

/** 망치 휘두르기 (각도 라디안) */
export const SWING = {
  /** 한 번 칠 때 당기는 구간 비율 (나머지가 치는 구간 — 빠르게) */
  windupFrac: 0.6,
  /** 뒤로 당기기: 어깨 들기(−면 뒤로)·팔꿈치 더 굽히기·벌리기 */
  shoulder: -0.75,
  elbow: 0.85,
  abd: 0.3,
  /** 위로 치켜 칠 때 (높음): 어깨를 내렸다가 올려 친다 */
  shoulderHigh: -0.8,
  elbowHigh: 0.55,
  /** 몸통 비틀기 (당길 때 오른쪽으로)·앞으로 실리기 (칠 때) */
  twist: 0.32,
  lean: 0.12,
  /** 타격 순간 고개 까딱·상체 들썩 (빠르게 사그라든다) */
  nod: 0.16,
  bob: 0.035,
  decay: 11,
};

/** 맨손 주섬주섬 크기 (예전 대비 배율·각도) */
export const AMP = {
  /** 손·팔 움직임 배율 */
  hand: 1.8,
  /** 좌우로 뻗었다 모으기 (어깨 벌리기 폭) */
  spread: 0.55,
  /** 앉아서: 상체 숙였다 펴기·좌우로 돌기 */
  seatLean: 0.28,
  seatTurn: 0.45,
  /** 서서: 체중 옮기기 (몸통 기울기·무릎)·앞으로 기울이기 */
  shift: 0.09,
  shiftKnee: 0.18,
  standLean: 0.22,
  /** 손 움직임 빠르기 */
  speed: 1.25,
};

/** 손망치 크기 배율 (자루·머리) */
export const MALLET = { scale: 1.4 };

export type Posture = 'squat' | 'kneel' | 'stand' | 'reach';
export type PieceId = 'settle' | 'fiddle' | 'tap' | 'pause' | 'tilt' | 'look' | 'step' | 'turn' | 'draw' | 'holster';

export interface PieceDef {
  name: string;
  /** 길이 범위 (초) */
  time: [number, number];
  /** 자세별 가중치 (없거나 0이면 그 자세에서 안 고른다) */
  weight: Partial<Record<Posture, number>>;
  /** 성향 값으로 가중치를 키우는 조각 (look = 두리번, rest = 쉬기) */
  trait?: 'look' | 'rest';
}

/** 작업 높이 기준 (다음 부재 모양 가운데 높이 − 땅, m). 고른 높이는 단계 데이터 height에서 한 칸 아래 ~ 그 높이로 묶는다 */
export const WORK_HEIGHT = {
  /** 이보다 낮으면 낮음 (무릎 아래) */
  lowMax: 0.55,
  /** 이보다 높으면 높음 (머리 위) */
  highMin: 1.55,
  /** 낮은 자세에서 한쪽 무릎을 꿇을 확률 (나머지는 쪼그려 앉기) — 성향으로 흔든다 */
  kneelChance: 0.4,
};

/** 맨손 조각 (바닥 작업·가벼운 공사·칠 부재가 없을 때) */
export const HAND_PIECES: Partial<Record<PieceId, PieceDef>> = {
  fiddle: { name: '손 꼼지락',        time: [3, 7],     weight: { squat: 7, kneel: 7, stand: 7, reach: 7 } },
  pause:  { name: '멈춰 바라보기',     time: [0.6, 1.4], weight: { squat: 1.2, kneel: 1.2, stand: 1.2, reach: 1.2 }, trait: 'rest' },
  tilt:   { name: '고개 갸웃',        time: [0.8, 1.3], weight: { squat: 0.8, kneel: 0.8, stand: 0.8, reach: 0.8 }, trait: 'look' },
  look:   { name: '옆 돌아보기',      time: [1, 1.8],   weight: { squat: 0.8, kneel: 0.8, stand: 1, reach: 0.8 }, trait: 'look' },
  step:   { name: '반 발짝 옆으로',    time: [0.8, 1.2], weight: { stand: 1, reach: 1 } },
  turn:   { name: '앉은 채 몸 돌리기', time: [0.9, 1.5], weight: { squat: 1, kneel: 1 } },
};

/** 망치 조각 (서서 하는 큰 공사: 부재 면 치기) — 망치를 든 채로. 왼손은 늘 면에 (선 자리는 타격 거리에 맞춰 두므로 옆걸음 없음) */
export const MALLET_PIECES: Partial<Record<PieceId, PieceDef>> = {
  tap:    { name: '탕탕',            time: [2.2, 4.5], weight: { stand: 8, reach: 8 } },
  pause:  { name: '친 곳 확인하기',    time: [0.6, 1.3], weight: { stand: 1.5, reach: 1.5 }, trait: 'rest' },
  tilt:   { name: '고개 갸웃',        time: [0.7, 1.2], weight: { stand: 0.6, reach: 0.6 }, trait: 'look' },
  look:   { name: '둘러보기',         time: [1, 1.6],   weight: { stand: 0.6, reach: 0.6 }, trait: 'look' },
};

/** 고정 조각 */
export const FIXED_PIECES = {
  /** 지점에 닿은 뒤 잠깐 멈춤 (이 사이에 자세가 바뀐다 — 앉기·일어서기) */
  settle: [0.7, 1.4] as [number, number],
  /** 망치 꺼내기·꽂기 (허리 → 손, 손 → 허리) */
  draw: 0.7,
  holster: 0.7,
};

/** 사람마다 성향 (seed로 범위 안에서) */
export const TRAITS = {
  /** 손 빠르기 배율 */
  handSpeed: [0.75, 1.35] as [number, number],
  /** 두리번거림 (look 조각 가중치 배율) */
  look: [0.5, 1.8] as [number, number],
  /** 쉬는 정도 (rest 조각 가중치 배율) */
  rest: [0.6, 1.6] as [number, number],
  /** 손 움직임 크기 배율 */
  handSize: [0.75, 1.2] as [number, number],
  /** 바운스(몸 까딱) 크기 (m) */
  bounce: [0.004, 0.012] as [number, number],
};

/** 지점 옮기기 */
export const MOVE = {
  /** 한 지점에 머무는 시간 (이 시간이 지나면 조각이 끝날 때 옮긴다) */
  stay: [7, 18] as [number, number],
};

/** 손망치 뚝딱 리듬: 몇 번 두드리고 잠깐 멈춤을 되풀이 (조각 안에서, 사람·조각마다 다르게) */
export const TAP = {
  /** 한 묶음에 두드리는 횟수 */
  count: [3, 5] as [number, number],
  /** 두드리는 간격 (초) */
  interval: [0.22, 0.32] as [number, number],
  /** 묶음 사이 멈춤 — 친 곳 확인 (초) */
  gap: [0.35, 0.75] as [number, number],
  /** 세기 (팔을 당기는 정도 배율) */
  strength: [0.75, 1.0] as [number, number],
};

/** 망치가 닿을 때 튀는 먼지·나뭇조각 */
export const DUST = {
  /** 한 번에 입자 수 */
  count: [2, 4] as [number, number],
  /** 수명 (초) */
  life: 0.45,
  /** 튀는 속도 (m/s) */
  speed: 0.9,
  size: 0.025,
  /** 이 거리(m) 밖은 생략 */
  farDist: 35,
  /** 최대 입자 (InstancedMesh 칸) */
  max: 400,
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
  /** 반 발짝 옆걸음 거리·방향 바꾸는 각도(라디안) */
  step: [0.3, 0.5] as [number, number],
  turn: 0.35,
};

/** 먼 거리 단순화: 이 거리(m) 밖은 바운스만 (손 동작·망치 리듬 생략) */
export const WORK_LOD = { farDist: 70 };

/** 자세 바꾸기·동작 바꾸기 크로스페이드 (초) */
export const BLEND = {
  /** 앉기·일어서기 (자세가 바뀔 때) */
  posture: 0.6,
  /** 그 밖의 동작 전환 */
  normal: 0.25,
  /** 발 높이 따라가기: 최대 속도 (m/s)와 보간 빠르기 */
  maxRise: 1.5,
  follow: 14,
  /** 발 높이 오르내림 상한 (m/s) — 빨리 감기로 빨리 걸어도 기단 턱에서 한 프레임에 떨어지지 않게 */
  maxVert: 2.4,
};

/** 디버그 점프 검사: 몸 높이(발 + 골반)가 60fps 한 프레임 기준 이보다 많이 바뀌면 경고 (m) */
export const JUMP_CHECK = { maxPerFrame: 0.05 };

/** 그 밖의 일 동작 (논·밭) */
export interface ActionDef {
  name: string;
  /** anim 클립 이름 (null = 그냥 서 있기) */
  clip: string | null;
  tool?: 'hoe';
  time: [number, number];
  work: boolean;
}
export const ACTIONS: Record<string, ActionDef> = {
  hoe_field: { name: '김매기', clip: 'hoe', tool: 'hoe', time: [4, 9], work: true },
  rest:      { name: '쉬기',   clip: null,  time: [2, 4], work: false },
};

/** 가중치 목록에서 하나 */
export function pickWeighted<T extends string>(list: [T, number][], r: number): T | undefined {
  const total = list.reduce((a, [, w]) => a + Math.max(0, w), 0);
  if (total <= 0) return undefined;
  let x = r * total;
  for (const [id, w] of list) if ((x -= Math.max(0, w)) <= 0) return id;
  return list[list.length - 1][0];
}

/** 사람마다 고정된 0~1 난수 (seed, k번째) — 성향·리듬 */
export function hash01(seed: number, k: number): number {
  const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}
export const span = (r: readonly [number, number], f: number) => r[0] + (r[1] - r[0]) * f;
