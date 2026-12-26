/**
 * 벌목 (벌목장 일꾼) — 나무 상태·작업 흐름·연출 수치.
 * 서 있음 → (도끼질) → 쓰러짐 → (가지치기·토막내기) → 원목 토막이 땅에 → (지게로 나름) → 그루터기.
 */
export const FOREST = {
  /** 벨 수 있는 다 자란 나무: 크기(node.scale)가 이 이상 */
  matureScale: 0.85,
  /** 나무 크기 → 원목 토막 수 [크기 미만, 토막] (마지막은 그 위 전부) */
  logSteps: [[1.0, 2], [1.2, 3], [99, 4]] as [number, number][],
  /** 원목 한 토막 = 목재 (1이면 초가집 한 채에 나무 일곱 그루 넘게 들어 둘레 숲이 열흘에 다한다) */
  woodPerLog: 2,
  /** 한 번에 지게로 지는 토막 수 (지게 적재 용량 안, 수정자 carry.wood) */
  carryLogs: 4,
  /** 줄기 길이 (m, 크기 1 기준) — 0 소나무 / 1 활엽수 */
  trunkLen: [3.4, 2.5],
  trunkR: [0.2, 0.22],
  /** 나무 앞에 서는 거리 (줄기 중심에서, 팔 길이) */
  standOff: 0.78,
  /** 도끼질 (베기): 찍는 횟수 묶음 사이 멈춤 — 한 묶음 [최소, 최대]번, 묶음 사이 [초] */
  chop: { swings: [3, 6] as [number, number], pause: [0.55, 1.3] as [number, number], swingTime: 1.1, hitAt: 0.38 },
  /** 베는 데 드는 일 (초, 수정자 yield.wood와 노동 효율로 나눈다) */
  fellWork: 7,
  /** 가지치기·토막내기: 자르는 곳마다 드는 일 (초) */
  cutWork: 2.6,
  /** 쓰러짐 연출 (초)·튕김(라디안)·일꾼이 물러서는 거리 */
  fall: { dur: 2.2, bounce: 0.09, backStep: 1.1, dirs: 16, clear: 1.2 },
  /** 쓰러진 나무의 가지 조각 수 (가지치기로 하나씩 떨어진다) */
  branches: 6,
  /** 그루터기: 높이·반지름 (크기 1 기준)·충돌 반지름 */
  stump: { h: 0.34, r: 0.24, collideR: 0.26 },
  /** 다시 자라기 (그루터기 → 묘목 → 다 자란 나무) — 초. 그루터기 20일 → 묘목이 60일에 걸쳐 다 자란다 */
  regrow: { enabled: true, stumpTime: 20 * 720, growTime: 60 * 720, saplingScale: 0.3 },
  /** 벌목 구역 */
  area: { minRadius: 3, farDist: 40, handlePx: 14 },
  /** 도구 꺼내기·넣기 (초) */
  draw: 0.7,
};

/** 나무 크기 → 원목 토막 수 */
export function logsOf(scale: number): number {
  for (const [lim, n] of FOREST.logSteps) if (scale < lim) return n;
  return FOREST.logSteps[FOREST.logSteps.length - 1][1];
}
