/** 시작 자리 찾기 (world/StartSite) — 관아가 가운데에 선다 */
export const START_SITE = {
  /** 맵 가장자리 여백 · 훑는 격자 (m) */
  margin: 90,
  grid: 24,
  /** 평탄한 원 반지름 (m): 안에 물이 없고 경사·높이 차가 작아야 */
  flatR: 40,
  maxSlope: 0.16,
  maxRise: 3.5,
  minHeight: 0.8,
  maxHeight: 14,
  /** 물이 이 거리 안에 있어야 (m) */
  waterMax: 150,
  /** 맵 가운데 쪽을 조금 더 좋아한다 (점수 가중) */
  centerPull: 0.6,
  /** 숲·바위 검사: 나무 treeR(m) 안 minTrees그루, 바위 rockR(m) 안 minRocks개 */
  treeR: 170,
  minTrees: 40,
  rockR: 240,
  minRocks: 4,
  /** 자연물을 다시 만들어 볼 후보 수 (모두 모자라면 첫 후보) */
  tries: 6,
};
