/**
 * 횟수 예산: 다시 느려지지 않게 배포 전 시험(scripts/budget.cjs)이 지키는 한도.
 * 시간(ms)과 메모리는 컴퓨터마다 달라 시험으로 막지 않고 test:perf 표로만 본다. 횟수는 어디서 재도 같다.
 * 한도를 올려야 하면 까닭을 docs/GAME_DESIGN.md 결정 표에 적는다.
 */
export const PERF_BUDGET = {
  /** 장면 · 카메라 거리(m)마다: 그림자를 그리는 장과 쉬는 장의 그리기 호출, 그림자 장의 삼각형 */
  draw: {
    // 잰 값(2026-12-29)에 열에 하나쯤 남겨 둔 것. 후반은 목표(호출 600 · 삼각형 270만)를 넘지 않는다
    mid: { 45: { calls: 560, rest: 330, tris: 1.95e6 }, 160: { calls: 385, rest: 225, tris: 1.25e6 }, 450: { calls: 300, rest: 240, tris: 1.25e6 } },
    late: { 45: { calls: 580, rest: 335, tris: 2.7e6 }, 160: { calls: 400, rest: 240, tris: 2.05e6 }, 450: { calls: 325, rest: 265, tris: 2.05e6 } },
  } as Record<string, Record<number, { calls: number; rest: number; tris: number }>>,
  /** 공성 장비와 성을 그리는 호출 (그림자 장) */
  siegeCalls: 20,
  /** 한 틱에 펼치는 길찾기 칸 수: 가장 많은 틱 (data/movement tickCells + slowCells에 조금 더) · 장면마다 900틱 평균 */
  pathCells: { max: 8200, avg: { mid: 2200, late: 5000 } as Record<string, number> },
  /** 부지 하나가 바뀔 때 다시 만드는 부지 수 (테두리 · 바닥 표시) */
  plots: { line: 1, fill: 1 },
  /** 시작한 뒤 새로 만드는 셰이더 */
  shaders: 0,
};
