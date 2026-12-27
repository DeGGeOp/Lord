/** 로비 배경: 수묵화풍 한반도. 길이는 실제 km, 높이는 km × lift */
export const INK = {
  /** 높이 과장 */
  lift: 13,
  fov: 34,
  /** 한 바퀴 (초) */
  loop: 100,
  /**
   * 카메라 길: 보는 곳[경도, 위도] · 바라보는 자리(도, 180 = 남쪽에서) · 거리(km) · 내려다보는 각(도) · 화면 오른쪽으로 비켜 두기(폭 비율 — 메뉴에 가리지 않게) · 머무는 비중.
   * 백두산 → 개마고원 → 금강산 → 태백 → 지리산 → 남해·제주 → 한반도 전체 → 처음으로
   */
  path: [
    { at: [128.0, 41.7], from: 158, dist: 400, pitch: 27, side: 0, w: 1.1 },
    { at: [128.0, 40.8], from: 142, dist: 300, pitch: 19, side: 0, w: 1 },
    { at: [127.6, 39.6], from: 122, dist: 260, pitch: 15, side: 0, w: 1 },
    { at: [128.1, 38.3], from: 134, dist: 165, pitch: 12, side: 0, w: 1 },
    { at: [128.5, 37.1], from: 146, dist: 200, pitch: 14, side: 0, w: 1 },
    { at: [128.0, 36.0], from: 150, dist: 250, pitch: 17, side: 0, w: 1 },
    { at: [127.6, 35.2], from: 168, dist: 230, pitch: 14, side: 0, w: 1 },
    { at: [126.8, 33.9], from: 186, dist: 330, pitch: 19, side: 0, w: 1 },
    { at: [126.8, 34.6], from: 192, dist: 760, pitch: 36, side: 0.12, w: 1 },
    { at: [127.4, 36.6], from: 181, dist: 2150, pitch: 60, side: 0.23, w: 1.4 },
    { at: [127.7, 40.2], from: 168, dist: 950, pitch: 40, side: 0.14, w: 1 },
  ],
  /** 지역 선택 지도(data/koreaMap)와 겹치는 식: 지도 x = 편 동서 km × k + x, y = 남북 km × k + y */
  chart: { k: 0.8985, x: 276.6, y: 500.5 },
  /** 새 게임: 위로 올라가 옛 지도로 바뀌는 시간 · 돌아가기 · 움직임을 껐을 때 (초) · 지역 선택 종이가 나타나는 때 (0~1) */
  morph: { go: 2.8, back: 2.4, still: 0.7, sheet: 0.8 },
  /** 마우스 시차: 자리(도) · 각(도) */
  parallax: { yaw: 1.6, pitch: 0.9 },
  looks: {
    day: { paper: '#e9dfc6', sky: '#dcd9c8', far: '#e4dcc6', ink: '#23262b', wash: '#8f9a86', sea: '#b5c3c2', seaInk: '#5f7f8c', cloud: '#f5f0e2', cloudLow: '#cfcbbd', sun: '#e9dfc6', glow: 0 },
    dusk: { paper: '#ecd2ac', sky: '#d9875f', far: '#eab98f', ink: '#2b2327', wash: '#9b7568', sea: '#c2b0a6', seaInk: '#6e6a7c', cloud: '#fdeedb', cloudLow: '#d39a80', sun: '#b8321f', glow: 1 },
  },
  /** 해 자리 (노을): 방위(도, 북 0 · 서 -90) · 높이각 · 반지름(도) */
  sun: { az: -50, alt: 1.4, r: 1.7 },
  /** 이름: 나타나는 간격 · 번지기 · 머무르기 · 사라지기 (초) */
  label: { gap: 2.5, inn: 2.6, hold: 3.6, out: 2.4 },
  flags: { gwanbuk: '#34506b', gwanseo: '#8a6a2f', haeseo: '#a04a38', gyeonggi: '#b08a2c', gwandong: '#3f6a55', hoseo: '#7a5a3a', honam: '#a5402f', yeongnam: '#2f5f63', jeju: '#5a4a6b' } as Record<string, string>,
  /** 제목 먹 번짐이 끝나는 때 (초, lobby.css의 title-ink와 같게) */
  entrance: 1.9,
  /** 첫 단계: 성능 측정에서 한 장 그리는 시간(ms)이 이보다 짧을 때. 모두 넘거나 CPU로 그리면 정지 그림 */
  pick: { high: 6, mid: 16, low: 60 },
  /** 도는 동안: 몸풀기(초) · 재는 폭(초) · 한 장이 slow(ms)를 넘으면 한 단계 낮추고, 가장 낮은 단계에서 still(ms)을 넘으면 정지 그림 */
  adapt: { warm: 1.5, window: 2, slow: 22, still: 50 },
  /** 단계: 땅 칸(km) · 구름 겹 · 화면 배율 · 계단 지움 */
  tiers: {
    high: { cell: 1.2, slices: 8, ratio: 1.5, msaa: 4 },
    mid: { cell: 2, slices: 5, ratio: 1, msaa: 2 },
    low: { cell: 3, slices: 3, ratio: 0.75, msaa: 0 },
  },
};
export type InkLook = keyof typeof INK.looks;
export type InkTier = keyof typeof INK.tiers;
