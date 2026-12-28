import type * as THREE from 'three';
import type { MatKey } from '../../data/buildings/types';
import type { Layout, Rect } from '../../entities/BuildingLayout';
import type { StageId } from '../../data/stages';

/** 부재 등장 연출 */
export type Appear =
  | 'drop'   // 위에서 내려앉음
  | 'rise'   // 아래에서 올라옴
  | 'slide'  // slide 벡터만큼 떨어진 곳에서 미끄러져 들어옴
  | 'tilt'   // pivot을 축으로 기울어진 채 일어섬 (기둥)
  | 'grow'   // pivot 기준으로 한 축 방향으로 자라남 (벽 바르기)
  | 'fade';  // 제자리에서 번지듯 나타남

/** 부재 명세 — 생성기의 출력. 로직과 무관하고 결정론적이다. */
export interface PartSpec {
  /** 이 부재가 속한 건설 단계 */
  stage: StageId;
  /** 단계 안에서의 등장 순서 (작을수록 먼저) */
  order: number;
  /** 지오메트리 키 (공용 기본형 또는 모델 전용) */
  geom: string;
  mat: MatKey;
  /** 건물 로컬 좌표의 최종 변환 */
  matrix: THREE.Matrix4;
  /** 밝기 변화 (석재 얼룩 등). 1 = 원색 */
  tint?: number;
  appear: Appear;
  dropH?: number;
  slide?: THREE.Vector3;
  pivot?: THREE.Vector3;
  axis?: THREE.Vector3;
  angle?: number;
  growAxis?: 'x' | 'y' | 'z';
  /** 시간 기반 표시: 이 단계에 도달하면 차례로 나타남 (비계, 깃발) */
  timed?: boolean;
  /** 이 단계에 도달하면 사라짐 (말뚝, 비계) */
  removeAt?: StageId;
  /** 완공 후 다른 부재에 완전히 가려짐 → 병합 때 뺀다 (욋가지, 적심) */
  buried?: boolean;
  /** 특별 연출용 표식 */
  tag?: 'sangryang';
  /** 기와 LOD: detail = 멀어지면 숨는 기와 한 장 한 장, slab = 멀어지면 기와 줄 텍스처를 입는 바탕 판(uv 있음) */
  lod?: 'detail' | 'slab';
  /** 살 무늬 판 (geom 'panel') — 무늬 재질을 입히고 병합 때도 무늬별로 따로 묶는다 */
  pattern?: import('./materials').LatticePattern;
  /** timed 부재가 하나씩 등장하는 간격 (초) */
  stagger?: number;
  /** 이 자원의 재고에 따라 보이는 양이 달라지는 부재 (장작더미, 돌더미) */
  stock?: import('../../data/resources').StockKey;
  /** 재고가 찰 때 나타나는 순서 */
  stockRank?: number;
  /** 충돌체 id (entities/BuildingColliders) — 이 부재가 나타나면 그 충돌체가 켜진다 */
  collide?: string;
  /** 벽 맞물림 표식 (칸 id, 역할) — render/hanok/jointCheck가 쓴다 */
  joint?: { bay: string; role: JointRole };
  /** 여닫이 문짝: 문 번호(L.entries), 경첩 자리(로컬 x·z), 여는 방향 부호 — 병합하지 않고 따로 움직인다 */
  door?: { id: number; hx: number; hz: number; sign: number };
}

/**
 * 벽 부재의 역할: post 문설주 · beam 하방·상인방 · fill 채움(흙벽·판벽·머름판) · core 욋가지 · stone 막돌 겉돌 ·
 * frame 문얼굴 · leaf 문짝·살창 · lattice 살 · trim 띠장 · hardware 쇠붙이 · underfill 고막이
 */
export type JointRole = 'post' | 'beam' | 'fill' | 'core' | 'stone' | 'frame' | 'leaf' | 'lattice' | 'trim' | 'hardware' | 'underfill';

/** 칸 하나의 채움 기록 */
export interface BayFill {
  id: string;
  name: string;
  kind: string;
  /** 무엇으로 채웠나 — 꼭 하나여야 한다 (트인 칸은 'open') */
  fills: string[];
  /** 칸 구멍 [왼쪽, 오른쪽, 아래, 위] (벽면 좌표) */
  hole: [number, number, number, number];
  /** 벽면 기준: 시작점, 길이 방향, 바깥 방향 (건물 좌표 x·z) */
  o: [number, number];
  t: [number, number];
  n: [number, number];
  posts: ['pillar' | 'stud', 'pillar' | 'stud'];
}

/** 생성 중 부재 추가 (matrix 생략 시 단위 행렬) */
export type PartInput = Omit<PartSpec, 'matrix'> & { matrix?: THREE.Matrix4 };

/** 생성 도우미들이 공유하는 문맥 */
export interface GenCtx {
  add(p: PartInput): void;
  custom(g: THREE.BufferGeometry): string;
  rand(): number;
  jitter(a: number): number;
}

export interface HanokModel {
  parts: PartSpec[];
  /** 이 모델 전용 지오메트리 (지붕 켜 등) */
  geoms: Map<string, THREE.BufferGeometry>;
  /** 굴뚝 연기 위치 (로컬) */
  smoke?: THREE.Vector3;
  /** 머리 위 표시 위치 (로컬) */
  top: THREE.Vector3;
  /** 종도리 위치 (상량 연출) */
  ridge: THREE.Vector3;
  /** 점유 영역 외접 사각형 (로컬) */
  site: Rect;
  layout: Layout;
  /** 처마 높이 (기단 바닥 기준) — 비계 발판·사다리 높이 (entities/SiteGeom) */
  eave: number;
  /** 이 건물에 쓴 재질 색 (시드에 따른 흙벽 색 등) */
  palette: Partial<Record<MatKey, number>>;
  /** 현장 자재 더미 자리 (로컬) */
  pileOrigin: THREE.Vector3;
  /** 정면 비율 확인용: 몸채(기단 위~처마 끝) / 지붕(처마 끝~용마루 꼭대기) 높이 (m) */
  heights: { body: number; roof: number };
  /** 기와 결 검사 (기와 지붕만): 지붕 면마다 경사 방향과 실제로 깐 기와 줄 방향 */
  grain?: RoofGrain[];
  /** 마루 들뜸 검사 (기와 지붕만): 표본 수, 허용(3cm)보다 뜬 표본 수, 가장 큰 틈 (m, 음수면 묻힘) */
  /** 지붕마다(0 = 몸채, 1~ = 날개채) 용마루 기준면 높이 - 처마 높이 (m) */
  roofTops?: number[];
  ridgeCheck?: { n: number; over: number; max: number; worst?: string; worstAt?: [number, number, number] };
  /** 지붕 연결부·박공 검사 (기와 지붕만) — 항목별 경고 수와 예시 자리 */
  roofCheck?: RoofCheck;
  /** 칸마다 채운 것 (벽 맞물림 검사) */
  bays?: BayFill[];
  /** 지붕 골격 (디버그·검사용) */
  roofs?: import('./roof').Roof[];
  /** 기단 윗면 높이 */
  floorY?: number;
}

/** 지붕 연결부·박공 검사 결과 (기와 지붕만, HanokGenerator가 채움) */
export interface RoofCheck {
  /** 지붕 바깥 경계(처마선·박공선, 귀는 들림만큼)보다 FRAME_OUT_TOL 넘게 밖으로 나간 뼈대(도리·보·장여·서까래·추녀) 끝 */
  frameOut: number;
  /** 지붕 겉(기준면)을 뚫고 위로 나온 뼈대 표본 */
  frameThrough: number;
  /** 회첨(다른 지붕과 만나는 골)·다른 지붕 위·같은 면으로 이어진 곳에 놓인 마루 토막 (추녀·내림마루) */
  ridgeValley: number;
  /** 교점을 넘어 다른 지붕 위로 드러난 용마루 토막 */
  ridgePast: number;
  /** 풍판·박공벽으로 막지 않은 맞배 박공 */
  gableOpen: number;
  /** 박공널이 개판·서까래 단면을 가리지 못한 박공 끝 선 */
  edgeOpen: number;
  /** 들린 바깥 귀 (선자연을 놓을 곳) 수 */
  fanCorners: number;
  /** 선자연(부챗살 서까래)이 2개 미만인 들린 귀 (조사 R11) */
  fanMissing: number;
  /** 다른 몸체 처마 안(덮인 끝)에 놓인 합각·박공 (조사 R14 — 덮인 끝은 우진각으로 이어진다) */
  coveredGable: number;
  /** 몸채 앞면 단면 물매: 처마 쪽 / 마루 쪽 (조사 R1: 0.35~0.45 / 0.7 이상) */
  slopeEave: number;
  slopeRidge: number;
  /** 단면 물매가 R1 범위 밖이면 1 */
  slopeBad: number;
  /** 회첨골 수와, 평면에서 처마와 45도(±6도)가 아닌 회첨골 (조사 R10) */
  valleyN: number;
  valleyAngleBad: number;
  /** 예시 (첫 몇 개) */
  where: string[];
}

/** 지붕 면 하나의 기와 결 기록 (로컬 좌표) — 디버그 화살표·검사용 */
export interface RoofGrain {
  /** 화살표 놓을 자리 (면 위 기와가 깔린 곳의 가운데) */
  at: THREE.Vector3;
  /** 면의 물매 방향 (처마 → 용마루, 면의 법선에서 따로 계산) */
  slope: THREE.Vector3;
  /** 실제로 깐 기와(암·수키와)들의 평균 방향 (처마 → 용마루) */
  tiles: THREE.Vector3;
  /** 두 방향 사이 각 (도) */
  angle: number;
  /** 골짜기(다른 지붕 안)·추녀(면 밖)로 넘어간 기와 수 */
  spill: number;
  /** 이 면에 깐 기와 수 */
  n: number;
}
