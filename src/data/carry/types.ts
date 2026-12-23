import type { ResourceId } from '../resources';

/**
 * 짐 적재 레이아웃 (데이터).
 * 짐은 정해진 슬롯에 순서대로(아래 → 위) 채워진다. 나르는 양이 적으면 앞쪽 슬롯만 채운다.
 *
 * 좌표계 (m):
 *  - 지게(jige): 원점 = 두 새장(기둥) 사이, 가지 윗면 높이. +Y 위, +Z 사람 쪽(등), −Z 짐 쪽(뒤). 짐은 Z<0에 쌓인다.
 *  - 머리(head): 원점 = 정수리. 똬리·함지가 그 위에 얹힌다.
 *  - 안기(arms): 원점 = 가슴 앞 (몸통 기준 높이 0.2, 앞 0.3).
 */
/** cart: 수레 짐칸 (원점 = 짐칸 바닥 가운데, +Z = 소 쪽) */
export type CarryStyle = 'jige' | 'head' | 'arms' | 'cart';
export type Container = 'none' | 'bajige' | 'hamji' | 'gwangju' | 'samtaegi';
/** brick: 엇갈려 쌓기 · bundle: 다발을 나란히 · pile: 큰 것 아래 작은 것 위 · mound: 봉우리 하나 · stack: 세워 겹친 묶음 */
export type Pattern = 'brick' | 'bundle' | 'pile' | 'mound' | 'stack';
export type PieceKind = 'log' | 'stoneL' | 'stoneM' | 'stoneS' | 'sheaf' | 'clayLump' | 'tileRow' | 'strawPad' | 'sack' | 'meat' | 'fish'
  | 'oreCuL' | 'oreCuS' | 'oreFeL' | 'oreFeS' | 'oreAuL' | 'oreAuS';
export type V3 = [number, number, number];

export interface CarrySlot {
  piece: PieceKind;
  pos: V3;
  rot?: V3;
  scale?: number;
  /** 멀리서 생략하는 작은 조각 */
  small?: boolean;
}

/** 새끼줄: axis 'x' = 짐을 위아래로 감는 고리(YZ 평면)를 x 위치마다, 'y' = 짐을 가로로 두르는 고리를 채운 높이의 비율마다 */
export interface RopeDef {
  axis: 'x' | 'y';
  at: number[];
  /** 짐 둘레에서 띄우는 여유 */
  pad?: number;
}

export interface CarryLayout {
  resource: ResourceId;
  container: Container;
  pattern: Pattern;
  /** 이만큼 나르면 모든 슬롯이 찬다 (자원 단위) */
  capacity: number;
  slots: CarrySlot[];
  rope?: RopeDef;
  /** 짐이 이 상자 밖으로 나가면 안 된다 (머리·등 침범 방지) — 개발 중 검사 */
  bounds: { min: V3; max: V3 };
  /** 시드로 흔드는 정도 (크기 비율, 회전 라디안). 슬롯 위치는 그대로 */
  jitter?: { scale?: number; rot?: number };
}

/** 나르는 양 → 채울 슬롯 수 (1개라도 있으면 맨 아래 하나) */
export function filledCount(l: CarryLayout, amt: number): number {
  if (amt <= 0) return 0;
  return Math.max(1, Math.min(l.slots.length, Math.round((l.slots.length * amt) / l.capacity)));
}

/** 엇갈려 쌓기: rows = 아래부터 줄마다 개수. 줄마다 반 칸씩 엇갈리고 위로 올라간다 */
export function brickSlots(piece: PieceKind, rows: number[], o: { gap: number; rise: number; z: number; y0?: number; zStep?: number; rot?: V3 }): CarrySlot[] {
  const out: CarrySlot[] = [];
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * o.gap;
      out.push({ piece, pos: [0, (o.y0 ?? 0) + r * o.rise, o.z + off + (o.zStep ?? 0) * r], rot: o.rot });
    }
  });
  return out;
}
