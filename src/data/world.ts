/**
 * 큰 세상(한반도 한 장)의 땅을 메모리에 두는 방법. 지도 크기와 상관없이 성능만 보고 정한다.
 * 지금 게임의 지역 지도(960m)는 격자를 통째로 두고, denseCells보다 큰 지도만 조각으로 나눈다.
 */
export const WORLD = {
  /** 칸 수가 이보다 많으면 격자를 조각으로 (0.5m 칸 1920² ≈ 369만 = 지금 게임 지도) */
  denseCells: 6e6,
  /** 지형 높이 조각: 정점 64×64 (2m 간격 → 128m, 한반도 지도의 가장 고운 타일과 같은 자리) · 들고 있는 조각 수 */
  cell: 2,
  /** 고을 둘레 한 변 (m, 자연물 타일 128m의 짝수 배): 나무·바위가 자원으로, 광맥·서식 구역·도적이 놓이는 범위 */
  home: 1024,
  /** 다른 고을을 지도 위에 세우는 거리(m): 세우기 · 버리기 · 사람 · 이보다 멀리서 내려다보면 감춤. 보이는 사람은 인구의 몫(최대 수) */
  towns: { show: 1100, drop: 1700, people: 300, maxZoom: 1500, folkShare: 0.4, maxFolk: 26, maxGuards: 18 },
  heightPages: 1500,
  /** 길찾기 조각(32m)을 들고 있는 수 — 넘으면 오래 안 쓴 것부터 버린다 */
  pathPages: 1200,
  /**
   * 길찾기 표 미리 만들기 (systems/PathWarm): 고을 가운데에서 이 거리(m)까지 굵은 칸을, fine까지는 0.5m 칸 조각도.
   * 불러오기 화면 뒤에서 first(m)까지 만들고(길어도 waitMs), 나머지는 한 장에 ms씩 — 앞 장이 busy(ms)보다 길었으면 slowMs만.
   */
  warm: { radius: 1000, fine: 220, first: 330, waitMs: 2500, inflight: 3, ms: 2, slowMs: 0.7, busy: 24 },
  /** 먼 길의 굵은 길찾기: 먼저 tight만큼만 넓힌 좁은 상자로 찾고, 없으면 출발·도착을 감싸는 상자를 이만큼(m, 또는 거리 × 값) 넓혀 찾는다 · 이보다 먼 길(m)은 못 찾는다 */
  coarse: { tight: 40, tightK: 0.15, pad: 300, padK: 0.4, maxDist: 4000, widen: 2.5 },
};

/** 땅 놓기 시험 (한반도 지도 → 땅 놓기 시험): 마을 하나의 백성 수 · 쉬는 시간(초) · 걷기 배속 · 건물 모습을 세우고 버리는 거리(m) */
export const LAND_TRIAL = { folk: 14, rest: [1, 6] as [number, number], speeds: [1, 4, 12], show: 1100, drop: 1700, folkShow: 260 };
