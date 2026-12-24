/**
 * 건물 충돌 판정 규칙 (systems/ColliderSystem · entities/BuildingColliders).
 *
 * 충돌체는 생성기 부재(기둥·벽·기단·마루·비계·자재 더미·소품)에서 만들어지고, 그 부재가 나타날 때 켜진다.
 * 처마·서까래·지붕은 충돌하지 않는다 (높이 떠 있다). 저장하지 않는다 — 불러오면 부재에서 다시 만든다.
 */
export type PartCollide = 'circle' | 'segment' | 'platform' | 'block' | 'none';

/** 부재 종류별 충돌 모양 */
export const PART_COLLIDE: Record<string, PartCollide> = {
  pillar: 'circle',      // 기둥·주춧돌: 원
  wall: 'segment',       // 벽: 두께 있는 선분 (문 틈은 비운다)
  partition: 'segment',  // 칸막이: 벽과 같음 (방문 틈은 비운다)
  foundation: 'platform',// 기단: 올라설 수 있는 단 (높으면 계단·댓돌로만)
  maru: 'platform',      // 마루: 올라설 수 있는 단 (댓돌로)
  floor: 'platform',     // 방·부엌·헛간 바닥
  scaffold: 'circle',    // 비계 기둥
  pile: 'block',         // 현장 자재 더미
  prop: 'block',         // 소품
  fence: 'segment',      // 담장 (WallSystem 래스터 — 문 구간만 통과)
  eave: 'none', rafter: 'none', roof: 'none',
};

/** 소품 종류별 막는 모양 (없으면 상자) */
export const PROP_COLLIDE: Record<string, 'box' | 'circle' | 'none'> = {
  paving: 'none',     // 박석은 밟는다
  canopy: 'none',     // 차양 지붕은 높이 떠 있다
  flagPole: 'circle',
  woodStairs: 'none', // 식량 창고 문 앞 계단 (밟고 오른다)
  seoan: 'none',      // 서안: 학생·훈장이 바로 앞에 앉는다 (자리 맞추기 걸음)
  hoechori: 'none',
  yardTree: 'circle',
  scarecrow: 'circle',
  fruitTree: 'circle',
  pineTree: 'circle',
  laundry: 'none',    // 빨랫줄 (아래로 지나간다 — 기둥만 작다)
  gourdVine: 'none',
  dryingMat: 'none',  // 멍석은 밟고 지나간다
  vegBed: 'none',
  pyeongsang: 'none', // 평상: 식구가 걸터앉는다 (쉼 자리)
};

export const COLLIDE = {
  /** 사람 몸 반지름 (연속 충돌, m) */
  bodyR: 0.22,
  /** 기둥 원 = 기둥 반지름 + 이만큼 */
  pillarPad: 0.03,
  /** 벽 반두께 (m) */
  wallHalf: 0.08,
  /** 단 가장자리 막는 선 반두께 */
  edgeHalf: 0.04,
  /** 비계 기둥 반지름 */
  scaffoldR: 0.06,
  /** 자재 더미 반폭 (자재 칸 줄을 덮는 캡슐) */
  pileHalf: 0.55,
  /** 이 높이(땅에서, m)보다 높은 단은 계단·댓돌·입구에서만 오른다 */
  stepMax: 0.42,
  /** 낮은 기단 가장자리에서 높이가 부드럽게 오르는 거리 (m) */
  ramp: 0.3,
  /** 댓돌·계단 앞 막는 선 틈 폭 (m) */
  stepGap: 1.0,
  /** 문·댓돌·계단 통로 칸을 길찾기에서 강제로 여는 반폭 (m) */
  portalHalf: 0.22,
  /** 길찾기 래스터: 막는 모양을 이만큼 부풀려 칠한다 (m) */
  rasterPad: 0.12,
  /** 건물 안(몸채) 칸 길찾기 비용 배율 — 지나갈 일이 없으면 둘러 간다 */
  interiorCost: 3.5,
  /** 공간 해시 칸 (m) */
  bucket: 4,
  /** 밀어내기: 한 틱에 바로 고치는 최대 파고듦 (넘으면 천천히 걸어 나온다) */
  snapMax: 0.32,
  /** 새로 생긴 충돌체 안에 있던 사람이 걸어 나오는 속도 (m/s) */
  evictSpeed: 0.7,
  /** 정면으로 부딪힐 때 옆으로 비켜 가는 비율 (이동 거리 대비) */
  slide: 0.6,
  /** 사람끼리: 이 거리 안이면 서로 민다 (m) */
  sepDist: 0.46,
  /** 한 틱 최대 분리 이동 (m) */
  sepMax: 0.05,
  /** 좁은 문: 문 가운데 반경 안에 다른 사람이 지나는 중이면 기다린다 (m) */
  doorBusyR: 0.55,
  /** 문 앞에서 기다리기 시작하는 거리 (m) */
  doorWaitR: 1.1,
  /** 최대 기다림 (초) — 넘으면 그냥 간다 */
  doorWaitMax: 2.5,
  /** 화면 밖·먼 사람은 조향을 덜 자주 (m, 틱 간격) */
  farDist: 70,
  farEvery: 3,
  /** 이만큼(틱) 넘게 충돌체 안에 있으면 콘솔 경고 (밀려 나가는 잠깐은 뺀다) */
  warnTicks: 30,
  /** 디버그 색: 막힘 빨강 / 올라설 수 있음 노랑 / 문·출입점 초록 / 쉬는 자리 파랑 */
  debugColors: { block: 0xe0402a, step: 0xe8d040, door: 0x3cc060, rest: 0x3a7ad9 },
};

/** 문 열림 연출 (렌더만) */
export const DOOR_ANIM = {
  /** 이 거리 안에 사람이 다가오면 연다 (m) */
  openDist: 1.3,
  /** 열린 각 (라디안) */
  angle: 1.45,
  /** 여닫는 속도 (라디안/초) */
  speed: 4,
  /** 사람이 떠난 뒤 닫힐 때까지 (초) */
  hold: 0.8,
  /** 미는 동작을 하는 거리 (m) */
  pushDist: 0.9,
  /** 이 거리 밖 건물의 문은 움직이지 않는다 (m) */
  doorDist: 90,
};

