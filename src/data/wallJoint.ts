/**
 * 벽 맞물림 치수 (칸 채움). 길이는 m, sizeScale 전 — entities/WallFit이 배율을 곱한다.
 *
 * 칸 구멍 = 양쪽 기둥(또는 문설주) 안쪽 면 × 하방 윗면 ~ 창방(상인방) 밑면.
 * 한 구멍은 흙벽·판벽·창호·낮은 벽·분합문·트임 가운데 하나로만 채운다.
 */
export const WALL = {
  /** 하방·문얼굴·칸막이 상인방 두께. 기둥의 납작한 옆면보다 두꺼울 수 없다 (WallFit이 줄인다) */
  beamT: 0.17,
  /** 벽 채움이 하방·상인방·문얼굴 겉면보다 들어간 깊이 (한쪽) */
  setback: 0.018,
  /** 하방 높이 — 윗면이 방 장판 윗면과 같다 (FLOORS.room.rise - 주춧돌 높이). 배율을 곱하지 않는다 */
  plinthH: 0.22,
  sillH: 0.18,
  /** 창방: 기둥 머리를 잇는 보. 윗면 = 기둥 머리. 칸막이 상인방도 같은 높이 */
  lintel: { h: 0.29, w: 0.16 },
  /** 문설주: 기둥이 없는 칸 경계(부엌 샛문 옆)에 세우는 네모 기둥 폭 */
  stud: 0.13,
  /** 고막이: 하방 밑을 막는 돌·흙 (하방보다 얇다 — 한쪽 들임) */
  underfill: { inset: 0.01, choga: 'clay', tile: 'fieldstone' },
  /** 창호 옆에 남는 흙벽이 이보다 좁으면 창호를 칸 끝까지 넓힌다 */
  minPanel: 0.16,
  /** 문이 지나는 틈 (충돌체·길찾기) 최대 폭 */
  passage: 0.95,
  /** 띠장 두께 (판벽 겉에 덧댄 가로대) */
  band: { t: 0.03, h: 0.1 },
} as const;

/** 창호 치수 (m, sizeScale 전) */
export const OPENING = {
  /** 초가·일반: 문얼굴 굵기, 문·창·살창 */
  plain: {
    frame: 0.07,
    door: { w: 0.95, side: 0.2, head: 0.32 },
    window: { w: 0.85, side: 0.25, sill: 0.75, h: 0.75, head: 0.3 },
    vent: { side: 0.28, h: 0.48, head: 0.14, min: 0.5 },
    /** 키 큰 분합문: 한 짝 폭, 아래 널 높이, 짝 사이 선대 */
    tall: { leaf: 0.6, board: 0.45, mullion: 0.04 },
  },
  /** 기와집 */
  gentry: {
    frame: 0.09,
    door: { w: 1.6, side: 0.22, head: 0.04, meoreum: 0.3, gyochang: 0.34 },
    window: { w: 1.3, side: 0.3, min: 0.62, meoreum: 0.62, h: 0.9, head: 0.3 },
    baraji: { w: 1.5, side: 0.25, meoreum: 0.32, h: 1.85, head: 0.25 },
    /** 이보다 좁으면 두 짝 대신 외짝 */
    pairMin: 1.1,
    /** 문짝 울거미 폭 */
    stile: 0.045,
    /** 대청 분합문: 아래 문턱 높이 */
    bunhapSill: 0.12,
  },
  /** 여닫는 문짝과 문얼굴 사이 틈 */
  clearance: 0.003,
} as const;

/** 부재 맞물림 검사 허용 (m) */
export const JOINT_CHECK = { gap: 0.005, overlap: 0.005, plane: 0.001, planeArea: 0.0004 };
