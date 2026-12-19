import type { ResourceId } from '../resources';
import type { BuildStageId } from '../stages';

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

/** 창호/벽 종류: 벽, 외여닫이 문, 창, 키 큰 분합문, 트인 칸 */
export type BayKind = 'wall' | 'door' | 'window' | 'tallDoor' | 'open';

export type RoofStyle = 'choga' | 'matbae' | 'paljak';

/** 재질 키. 색은 render/hanok/materials.ts 기본값을 쓰고, palette로 덮어쓸 수 있다. */
export type MatKey =
  | 'earth' | 'stake' | 'rope' | 'stone' | 'fieldstone' | 'fill'
  | 'wood' | 'woodDark' | 'beam' | 'bamboo' | 'lath' | 'clay' | 'plaster'
  | 'paper' | 'lattice' | 'deck' | 'soil' | 'thatch' | 'tile' | 'tileDark'
  | 'ridgePlaster' | 'flag' | 'pole';

/**
 * 한옥 외형 파라미터. 생략한 값은 지붕 형식에 맞는 기본값으로 채워진다.
 * 칸 수(footprint)와 지붕 형식만 바꿔도 기둥·보·서까래 배치가 자동 계산된다.
 */
export interface HanokSpec {
  roof: RoofStyle;
  /** 칸 너비 [정면, 측면] (m) */
  bay?: [number, number];
  pillarHeight?: number;
  pillarRadius?: number;
  foundation?: { height: number; margin: number; material: 'stone' | 'earth' };
  /** 지붕 물매 (높이/수평거리) */
  pitch?: number;
  /** 처마 내밀기 (m) */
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
  chimney?: boolean;
  flag?: boolean;
  steps?: boolean;
  palette?: Partial<Record<MatKey, number>>;
}

export interface BuildingDef {
  id: string;
  name: string;
  hanja?: string;
  description: string;
  /** 칸 수 [정면, 측면] */
  footprint: [number, number];
  stages: StageDef[];
  role: BuildingRole;
  visual: HanokSpec;
  /** 개발자 메뉴·건설 메뉴에 노출 여부 */
  buildable?: boolean;
}

/** 지붕 형식별 기본 외형 */
export function resolveSpec(def: BuildingDef): Required<Omit<HanokSpec, 'palette' | 'walls'>> & {
  walls: NonNullable<HanokSpec['walls']>;
  palette: NonNullable<HanokSpec['palette']>;
} {
  const v = def.visual;
  const straw = v.roof === 'choga';
  return {
    roof: v.roof,
    bay: v.bay ?? (straw ? [2.4, 2.2] : [2.7, 2.4]),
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
    chimney: v.chimney ?? straw,
    flag: v.flag ?? false,
    steps: v.steps ?? !straw,
    palette: v.palette ?? {},
  };
}

/** 부지(터) 크기. 배치 판정과 렌더가 같은 값을 쓴다. */
export function siteSize(def: BuildingDef): { w: number; d: number } {
  const s = resolveSpec(def);
  const W = def.footprint[0] * s.bay[0];
  const D = def.footprint[1] * s.bay[1];
  const pad = s.foundation.margin + Math.max(0.8, s.overhang + 0.55 - s.foundation.margin);
  return { w: W + pad * 2, d: D + pad * 2 };
}

export function totalWork(def: BuildingDef): number {
  return def.stages.reduce((a, s) => a + s.work, 0);
}
