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
  /** 여닫이 문짝: 문 번호(L.entries), 경첩 자리(로컬 x·z), 여는 방향 부호 — 병합하지 않고 따로 움직인다 */
  door?: { id: number; hx: number; hz: number; sign: number };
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
}
