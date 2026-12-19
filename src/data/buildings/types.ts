import type { ResourceId } from '../resources';
import type { BuildStageId, StageId } from '../stages';

export interface StageDef {
  id: BuildStageId;
  /** 필요한 노동량 (인부 1명이 1초에 1) */
  work: number;
  /** 이 단계에 필요한 자재 */
  materials: Partial<Record<ResourceId, number>>;
}

export type BuildingRole =
  | { type: 'hq'; capacity?: number }
  | { type: 'housing'; capacity: number }
  | { type: 'production'; output: ResourceId; rate: number; workers: number }
  | { type: 'storage'; capacity: number }
  | { type: 'military'; trains: string };

/**
 * 창호/벽 종류
 * - wall 벽, door 외여닫이 문, window 창, tallDoor 키 큰 분합문
 * - open 트인 칸 (벽 없음), lifted 들어열개 분합문을 들쇠에 걸어 올린 칸
 */
export type BayKind = 'wall' | 'door' | 'window' | 'tallDoor' | 'open' | 'lifted';

export type RoofStyle = 'choga' | 'matbae' | 'paljak';

/** 재질 키. 색은 render/hanok/materials.ts 기본값을 쓰고, palette로 덮어쓸 수 있다. */
export type MatKey =
  | 'earth' | 'stake' | 'rope' | 'stone' | 'fieldstone' | 'fill'
  | 'wood' | 'woodDark' | 'beam' | 'bamboo' | 'lath' | 'clay' | 'plaster'
  | 'paper' | 'lattice' | 'deck' | 'soil' | 'thatch' | 'tile' | 'tileDark'
  | 'ridgePlaster' | 'flag' | 'pole'
  | 'floor' | 'floorFrame' | 'iron' | 'rawWood' | 'split' | 'rock' | 'signboard';

/**
 * 마루.
 * - toet  툇마루: 정면(또는 sides에 적은 면) 처마 밑을 따라 길게 놓이는 좁은 마루
 * - daecheong 대청마루: bays에 적은 칸 전체를 마루로 깐다 (toet: true면 정면 툇마루도 함께)
 * - jjok  쪽마루: 한두 칸에만 붙는 작은 마루
 * - none  마루 없음 (논·밭, 기와가마, 훈련장 등)
 */
export interface MaruSpec {
  type: 'toet' | 'daecheong' | 'jjok' | 'none';
  /** toet/jjok: 마루를 붙일 면의 칸 번호, daecheong: 대청이 될 정면 칸 번호 (0부터) */
  bays?: number[];
  /** 마루를 붙일 면 (front, back, left, right, wingInner …) 기본 front / ㄱ자는 front+wingInner */
  sides?: string[];
  /** 기단 윗면에서 마루 윗면까지 높이 (m) 기본 0.45 */
  height?: number;
  /** 툇마루·쪽마루 폭 (m) */
  depth?: number;
  /** daecheong일 때 정면 툇마루도 둘지 */
  toet?: boolean;
  /** 마루에 드는 목재 (동바리 → pillars 단계, 귀틀·마루널 → walls 단계) */
  wood?: { pillars: number; walls: number };
}

/** 평면. rect: 일자 / L: ㄱ자 (몸채 + 날개채) */
export type PlanSpec =
  | { shape: 'rect'; front: number; side: number; /** 앞뒤로 트인 칸 번호 (0부터) */ openBay?: number }
  | { shape: 'L'; main: [number, number]; wing: [number, number]; wingSide: 'left' | 'right' };

/** 한 건물의 평면 변형. 배치할 때 weight 비율로 무작위 선택된다. */
export interface VariantDef {
  id: string;
  name: string;
  weight: number;
  plan: PlanSpec;
  maru?: MaruSpec;
  /** 면 이름별 창호 (front, back, left, right / ㄱ자: wingInner, wingFront, outer, end) */
  walls?: Partial<Record<string, BayKind[]>>;
}

/** 소품. 위치는 from으로 정한 기단 가장자리 기준 (z+ = 정면, x+ = 오른쪽) */
export interface PropDef {
  kind: PropKind;
  x: number;
  z: number;
  /** 회전 (도) */
  rot?: number;
  from?: 'center' | 'front' | 'back' | 'left' | 'right';
  /** 종류별 매개변수 (개수, 길이, 크기 …) */
  params?: Record<string, number>;
  /** 등장 단계 (기본: complete) */
  stage?: StageId;
  /** 같은 단계 안의 순서 */
  order?: number;
  /** 이 자원 재고에 따라 양이 늘고 준다 */
  stock?: ResourceId;
}

export type PropKind =
  | 'logCrib' | 'woodpile' | 'choppingBlock' | 'chest' | 'logPile'
  | 'rockPile' | 'workbench' | 'splitStone' | 'jige'
  | 'canopy' | 'flagPole' | 'paving';

/**
 * 한옥 외형 파라미터. 생략한 값은 지붕 형식에 맞는 기본값으로 채워진다.
 */
export interface HanokSpec {
  roof: RoofStyle;
  /** 칸 너비 [정면, 측면] (m) */
  bay?: [number, number];
  /** 칸별 너비 (m). 정면은 왼쪽부터, 측면은 뒤에서 앞으로. 생략하면 bay 값 */
  bayWidths?: { front?: number[]; side?: number[] };
  pillarHeight?: number;
  pillarRadius?: number;
  foundation?: { height: number; margin: number; material: 'stone' | 'earth' };
  /** 지붕 물매 (높이/수평거리) */
  pitch?: number;
  /** 처마 내밀기 (m). 마루가 처마 안에 들도록 자동으로 늘어날 수 있다 */
  overhang?: number;
  /** 추녀 끝 들림 (m) */
  lift?: number;
  /** 지붕 곡선: 초가는 볼록함, 기와는 오목함의 세기 */
  curve?: number;
  walls?: {
    finish?: 'clay' | 'plaster';
    front?: BayKind[];
    back?: BayKind[];
    left?: BayKind[];
    right?: BayKind[];
  };
  /** 정면에서 개방할 칸. style: open(벽 없음) | liftedDoors(들어열개를 들어 올림) */
  openBays?: { front: number[]; style?: 'open' | 'liftedDoors'; signboard?: boolean };
  chimney?: boolean;
  /** 기단 정면 계단 (기와집 기본) */
  steps?: boolean;
  palette?: Partial<Record<MatKey, number>>;
}

export interface BuildingDef {
  id: string;
  name: string;
  hanja?: string;
  description: string;
  /** 칸 수 [정면, 측면] — plan/variants가 없을 때 쓰는 직사각형 평면 */
  footprint: [number, number];
  stages: StageDef[];
  role: BuildingRole;
  visual: HanokSpec;
  /** 평면 변형 (없으면 footprint 직사각형 하나) */
  variants?: VariantDef[];
  /** 마루 (생략 시 초가=툇마루, 기와=대청+툇마루) */
  maru?: MaruSpec;
  /** 소품 */
  props?: PropDef[];
  /** 출입구 방향 — 이 앞은 소품·다른 건물이 막지 않는다 */
  entrance?: 'front' | 'back' | 'left' | 'right';
  /** 개발자 메뉴·건설 메뉴에 노출 여부 */
  buildable?: boolean;
}

export type ResolvedSpec = Required<Omit<HanokSpec, 'palette' | 'walls' | 'bayWidths' | 'openBays'>> & {
  walls: NonNullable<HanokSpec['walls']>;
  palette: NonNullable<HanokSpec['palette']>;
  bayWidths: NonNullable<HanokSpec['bayWidths']>;
  openBays: HanokSpec['openBays'];
};

/** 지붕 형식별 기본 외형 */
export function resolveSpec(def: BuildingDef): ResolvedSpec {
  const v = def.visual;
  const straw = v.roof === 'choga';
  return {
    roof: v.roof,
    bay: v.bay ?? (straw ? [2.4, 2.6] : [2.7, 2.4]),
    bayWidths: v.bayWidths ?? {},
    pillarHeight: v.pillarHeight ?? (straw ? 2.3 : 2.9),
    pillarRadius: v.pillarRadius ?? (straw ? 0.12 : 0.16),
    foundation: v.foundation ?? (straw
      ? { height: 0.35, margin: 0.6, material: 'earth' }
      : { height: 0.75, margin: 0.9, material: 'stone' }),
    pitch: v.pitch ?? (straw ? 0.68 : 0.62),
    overhang: v.overhang ?? (straw ? 0.85 : 1.15),
    lift: v.lift ?? (straw ? 0 : 0.45),
    curve: v.curve ?? (straw ? 0.5 : 0.35),
    walls: v.walls ?? {},
    openBays: v.openBays,
    chimney: v.chimney ?? straw,
    steps: v.steps ?? !straw,
    palette: v.palette ?? {},
  };
}

/** 정의의 변형 목록 (변형이 없으면 footprint로 만든 기본 변형 하나) */
export function variantsOf(def: BuildingDef): VariantDef[] {
  if (def.variants?.length) return def.variants;
  return [{ id: 'base', name: def.name, weight: 1, plan: { shape: 'rect', front: def.footprint[0], side: def.footprint[1] } }];
}

/** id로 변형 찾기. 없거나 모르는 id면 첫 변형 (예전 세이브 호환) */
export function resolveVariant(def: BuildingDef, id?: string): VariantDef {
  const list = variantsOf(def);
  return list.find((v) => v.id === id) ?? list[0];
}

/** 가중치 무작위 선택 (rand: 0~1) */
export function pickVariant(def: BuildingDef, r: number): VariantDef {
  const list = variantsOf(def);
  const total = list.reduce((a, v) => a + Math.max(0, v.weight), 0);
  let t = r * total;
  for (const v of list) {
    t -= Math.max(0, v.weight);
    if (t < 0) return v;
  }
  return list[list.length - 1];
}

/** 변형에 적용되는 마루 설정 */
export function resolveMaru(def: BuildingDef, variant: VariantDef): MaruSpec {
  const m = variant.maru ?? def.maru;
  if (m) return m;
  return def.visual.roof === 'choga' ? { type: 'toet' } : { type: 'daecheong', toet: true };
}

const MARU_WOOD: Record<MaruSpec['type'], { pillars: number; walls: number }> = {
  toet: { pillars: 1, walls: 3 },
  daecheong: { pillars: 2, walls: 6 },
  jjok: { pillars: 1, walls: 1 },
  none: { pillars: 0, walls: 0 },
};

const stageCache = new Map<string, StageDef[]>();

/**
 * 변형까지 반영한 실제 공정표. 마루 목재를 동바리(pillars)·귀틀/마루널(walls) 단계에 더한다.
 * (daecheong + toet이면 툇마루 몫도 더한다)
 */
export function buildingStages(def: BuildingDef, variantId?: string): StageDef[] {
  const variant = resolveVariant(def, variantId);
  const key = `${def.id}|${variant.id}`;
  const hit = stageCache.get(key);
  if (hit) return hit;
  const maru = resolveMaru(def, variant);
  const wood = { ...(maru.wood ?? MARU_WOOD[maru.type]) };
  if (!maru.wood && maru.type === 'daecheong' && maru.toet) {
    wood.pillars += MARU_WOOD.toet.pillars;
    wood.walls += MARU_WOOD.toet.walls;
  }
  const stages = def.stages.map((s) => {
    const add = s.id === 'pillars' ? wood.pillars : s.id === 'walls' ? wood.walls : 0;
    if (!add) return s;
    return { ...s, materials: { ...s.materials, wood: (s.materials.wood ?? 0) + add } };
  });
  stageCache.set(key, stages);
  return stages;
}

export function totalWork(def: BuildingDef): number {
  return def.stages.reduce((a, s) => a + s.work, 0);
}
