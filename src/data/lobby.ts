/**
 * 로비 배경: 엔진으로 그린 조선 마을 (사진 없음). 고정 시드·작은 맵·가벼운 설정.
 * 화면은 높은 곳에서 내려다보며 천천히 돈다.
 */
export const LOBBY = {
  /** 늘 같은 마을이 보이게 고정 시드 */
  seed: 20261127,
  /** 로비 맵은 작게 (지형·자연물을 빨리 세운다) */
  map: 480,
  /** 그림자 지도 크기 (게임 2048보다 가볍게) */
  shadowMap: 1024,
  /** 마을 중심: 강에서 이만큼 떨어진 평지 (m, 양수 = 동쪽) */
  riverOffset: 46,
  village: {
    /** 길 따라 부지: 앞에서부터 이 순서를 되풀이 (commoner = 초가집 부지, dryfield = 밭) */
    plotPattern: ['commoner', 'commoner', 'dryfield', 'commoner', 'dryfield'] as const,
    plotDepth: 20,
    plotWidth: 16,
    /** 기와 지붕 건물 (마을 북쪽, 산 쪽) */
    tiled: ['gwana', 'storehouse'],
    /** 기와 건물 자리: 마을 중심에서 [동, 남] (m) */
    tiledAt: [[0, -42], [-36, -34]] as [number, number][],
    /** 담장: 부지 k번째마다 돌담 (나머지는 울타리) */
    stonewallEvery: 3,
  },
  camera: {
    distance: 128,
    /** 내려다보는 각 (rad) — 뒤로 산줄기가 보일 만큼 낮게 */
    pitch: 0.4,
    /** 북쪽(산 쪽)을 보는 방향을 가운데로 좌우로 천천히 흔든다: 폭 (rad) · 주기 (초) */
    yawSwing: 0.28,
    yawPeriod: 110,
    /** 보는 점을 마을 중심에서 북쪽으로 (m) — 마을이 화면 아래쪽에 앉게 */
    lookAhead: 8,
    /** 다가가기: 거리가 이 폭으로 천천히 오간다 (m) · 주기 (초) */
    breathe: 14,
    breathePeriod: 70,
  },
};
