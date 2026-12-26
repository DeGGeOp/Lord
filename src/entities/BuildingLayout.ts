import { mulberry32 } from '../core/rng';
import { doorGap, wallDims } from './WallFit';
import { wellLayout } from './WellGeom';
import { mineLayout } from './MineGeom';
import { yardLayout } from './YardGeom';
import { OCCUPY_RULES } from '../data/occupancy';
import { ENTRY, KITCHEN_DOOR_BAY, PARTITION, defaultBayUses, type PartitionKind, type PartitionPlan, type RoomPlan, type RoomUse } from '../data/rooms';
import {
  resolveMaru, resolveSpec, resolveVariant, variantsOf,
  type BayKind, type BuildingDef, type MaruSpec, type PropDef, type PropKind, type ResolvedSpec, type VariantDef,
} from '../data/buildings/types';

/**
 * 건물 평면 계산기 (렌더와 무관한 순수 계산).
 *
 * 평면 정의(직사각형 / ㄱ자 / 트인 칸 / 칸별 폭 / 개방 칸)와 마루·소품 데이터를 받아
 * 칸 격자, 외곽선, 기둥 자리, 벽면(창호 종류 포함), 마루 영역, 기단 다각형, 점유 영역을 계산한다.
 * 3D 생성기, 점유 판정, 선택 표시가 모두 이 결과 하나를 쓴다. 특정 변형 전용 좌표는 없다.
 *
 * 좌표: 건물 로컬, 원점 = 몸채 중심, +Z = 정면, +X = 오른쪽.
 */

export type P2 = [number, number];
export interface Rect { x0: number; x1: number; z0: number; z1: number }

/** 지붕 하나가 덮는 몸체 (몸채, 날개채) */
export interface Mass {
  /** 기둥 중심선 기준 사각형 */
  rect: Rect;
  /** 용마루 방향 */
  axis: 'x' | 'z';
  /** 용마루 방향으로 놓인 칸 경계선 (절대 좌표, 양 끝 포함) */
  lines: number[];
  /** 가로지르는 방향 칸 경계선 (절대 좌표, 양 끝 포함) */
  spanLines: number[];
}

export interface Facade {
  name: string;
  /** a → b 방향으로 칸 번호가 0, 1, 2 … */
  a: P2;
  b: P2;
  /** 바깥쪽 (내부 칸막이는 대청·통로 쪽) */
  n: P2;
  /** a에서 잰 칸 경계 거리 (0과 전체 길이 포함) */
  cuts: number[];
  kinds: BayKind[];
  /** 칸 경계마다 선 것: 기둥 / 문설주 (기둥이 없는 자리) — cuts와 같은 길이 */
  posts?: ('pillar' | 'stud')[];
  interior: boolean;
}

export interface MaruZone {
  kind: 'toet' | 'daecheong' | 'jjok';
  rect: Rect;
  /** 마루널이 놓이는 긴 방향 */
  along: 'x' | 'z';
  /** 바깥 방향 (툇마루·쪽마루) */
  n?: P2;
  /** 댓돌 자리 */
  step?: P2;
}

/** 출입문 하나 (resolveDoors가 벽면 창호에서 뽑는다) */
export interface Door {
  facade: string;
  /** 벽면의 칸 번호 */
  bay: number;
  /** 문 가운데 (기둥 중심선 위) */
  p: P2;
  /** 문이 여는 쪽 (바깥 / 내부 칸막이는 대청·통로 쪽) */
  n: P2;
  width: number;
  interior: boolean;
}

export interface PlacedProp {
  def: PropDef;
  x: number;
  z: number;
  /** 놓이는 높이 (기단 위 소품은 기단 높이) */
  y: number;
  /** 라디안 */
  rot: number;
  rect: Rect;
}

/** 칸 용도별 방 (같은 용도 칸 묶음 — 정면 한 칸 = 한 방, ㄱ자 날개채도 칸마다) */
export interface Room {
  use: RoomUse;
  /** 기둥 중심선 사각형 */
  rect: Rect;
  /** 이 방의 칸들 */
  cells: Rect[];
}

/** 드나드는 곳 (바깥 문·트인 면·방문) */
export interface Entry {
  facade: string;
  bay: number;
  /** 문 가운데 (기둥 중심선 위) */
  p: P2;
  /** 문이 여는 쪽 (바깥 / 칸막이는 n 쪽 방) */
  n: P2;
  /** 열린 폭 (m) */
  width: number;
  /** 문 앞 바깥 점 (마루가 있으면 마루 위) */
  out: P2;
  /** 문 안 실내 점 */
  inn: P2;
  /** 거쳐 오르는 댓돌 (있으면) */
  step?: P2;
  /** 실내 쪽 방 번호 (rooms) */
  room: number;
  /** n 쪽 방 번호 (칸막이 문만) */
  room2?: number;
  /** 여닫이 문 (열고 닫는 연출) — 아니면 트인 면·들어열개·분합문 */
  hinged: boolean;
  interior: boolean;
  /** 접어 여는 분합문 (기와집 대청 정면, 닫힌 상태) — 사람이 오면 접혀 열린다 */
  folding?: boolean;
  /** 이 칸의 창호 종류 */
  kind?: BayKind;
}

export interface Layout {
  variant: VariantDef;
  /** 처마 깊이 등 마루에 맞춰 보정된 외형 값 */
  spec: ResolvedSpec;
  maruSpec: MaruSpec;
  masses: Mass[];
  /** 기둥 중심선 외곽 (정면 변이 +X로 진행하는 방향, 실내가 오른쪽) */
  outline: P2[];
  pillars: P2[];
  facades: Facade[];
  /** 칸 (open = 앞뒤로 트인 칸) */
  cells: (Rect & { open: boolean })[];
  foundation: P2[];
  foundationRects: Rect[];
  maru: MaruZone[];
  /** 출입문 (문 앞 마루 규칙·검증에 쓴다) */
  doors: Door[];
  /** 기단 윗면에서 마루 윗면까지 */
  maruHeight: number;
  props: PlacedProp[];
  /** 점유 영역 (겹치지 않는 사각형들 — 예전 칸 판정용, 외접 범위 계산에만 쓴다) */
  occupancy: Rect[];
  /** 몸채 다각형들 (기단+여유·계단·굴뚝·소품) — 겹침 불가. ㄱ자집은 ㄱ자 그대로 */
  core: P2[][];
  /** 처마 외곽 — 겹침 허용 영역 (처마끼리는 겹쳐도 되고 남의 몸채와는 안 됨) */
  eave: P2[];
  /** 출입로 다각형 */
  clearPoly: P2[];
  /** 비워 둘 출입 통로 */
  clearance: Rect[];
  /** 점유 영역의 외접 사각형 */
  site: Rect;
  entrance: { p: P2; n: P2; width: number };
  chimney?: P2;
  center: P2;
  /** 시드에 따른 작은 차이 */
  vary: { straw: number; rope: number; clay: number; tint: number };
  /** 방 (칸 용도) */
  rooms: Room[];
  /** 드나드는 곳 */
  entries: Entry[];
  /** 우물 평면 (entities/WellGeom — 한옥 칸·벽·마루 없음) */
  well?: boolean;
  /** 광산 평면 (entities/MineGeom — 깎은 마당 + 바위벽·갱구, 배치·지형 깎기가 다르다) */
  mine?: boolean;
  /** 넓은 마당 평면 (entities/YardGeom — 연무장 연병장, 부속 건물은 따로) */
  yard?: boolean;
  /** 누마루 칸 (기단 위 height만큼 띄운 바닥 + 계자 난간, 밑은 기둥만) */
  numaru?: { cells: Rect[]; height: number };
  /** 대문간 칸 (대문 겸 사랑채 — 앞뒤로 트인 흙바닥 통로, 부지 문을 대신한다) */
  gate?: Rect;
}

const EPS = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
const cum = (start: number, widths: number[]) => {
  const out = [start];
  for (const w of widths) out.push(out[out.length - 1] + w);
  return out;
};
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const fill = (n: number, v: number, given?: number[]) =>
  given && given.length === n ? [...given] : Array.from({ length: n }, () => v);

/* ───────────────────────── 문 규칙 ─────────────────────────
 * 문은 벽면 창호 종류에서만 정해진다 (variant.walls → visual.walls → defaultKind 순, 개방 칸은 lifted).
 * 마루 배치와 검증이 모두 이 함수들의 결과를 받는다.
 */
export const DOOR_KINDS: BayKind[] = ['door', 'tallDoor', 'lifted'];

export function doorBays(f: Facade): number[] {
  const out: number[] = [];
  f.kinds.forEach((k, i) => { if (DOOR_KINDS.includes(k)) out.push(i); });
  return out;
}

export function doorOf(f: Facade, bay: number): Door {
  const t = dir(f.a, f.b);
  const u = (f.cuts[bay] + f.cuts[bay + 1]) / 2;
  return {
    facade: f.name, bay, p: [f.a[0] + t[0] * u, f.a[1] + t[1] * u], n: f.n,
    width: f.cuts[bay + 1] - f.cuts[bay], interior: f.interior,
  };
}

export function resolveDoors(facades: Facade[]): Door[] {
  return facades.flatMap((f) => doorBays(f).map((k) => doorOf(f, k)));
}

/** 문 바로 앞(문틀에서 0.4m)이 마루 위인지 */
export function doorCovered(d: Door, zones: MaruZone[]): boolean {
  const q: P2 = [d.p[0] + d.n[0] * 0.4, d.p[1] + d.n[1] * 0.4];
  return zones.some((z) => q[0] > z.rect.x0 - 0.02 && q[0] < z.rect.x1 + 0.02 && q[1] > z.rect.z0 - 0.02 && q[1] < z.rect.z1 + 0.02);
}

/* ───────────────────────── 기하 도구 ───────────────────────── */

/** 칸 집합의 외곽선. 미세 격자로 쪼개 경계를 따라가므로 칸 크기가 달라도 맞는다. */
function traceOutline(cells: Rect[]): P2[] {
  const xs = [...new Set(cells.flatMap((c) => [c.x0, c.x1]).map((v) => +v.toFixed(5)))].sort((a, b) => a - b);
  const zs = [...new Set(cells.flatMap((c) => [c.z0, c.z1]).map((v) => +v.toFixed(5)))].sort((a, b) => a - b);
  const nx = xs.length - 1, nz = zs.length - 1;
  const cov = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= nz) return false;
    const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
    return cells.some((c) => cx > c.x0 && cx < c.x1 && cz > c.z0 && cz < c.z1);
  };
  // 수학 좌표계 반시계 (실내가 왼쪽)로 경계 변 수집
  const next = new Map<string, P2>();
  const key = (p: P2) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
  const edge = (a: P2, b: P2) => next.set(key(a), b);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (!cov(i, j)) continue;
    const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
    if (!cov(i, j - 1)) edge([x0, z0], [x1, z0]);
    if (!cov(i + 1, j)) edge([x1, z0], [x1, z1]);
    if (!cov(i, j + 1)) edge([x1, z1], [x0, z1]);
    if (!cov(i - 1, j)) edge([x0, z1], [x0, z0]);
  }
  const startKey = next.keys().next().value as string;
  const [sx, sz] = startKey.split(',').map(Number);
  const loop: P2[] = [[sx, sz]];
  let cur: P2 = next.get(startKey)!;
  let guard = 0;
  while (key(cur) !== startKey && guard++ < 10000) {
    loop.push(cur);
    cur = next.get(key(cur))!;
  }
  // 일직선 위 꼭짓점 제거
  const simp = loop.filter((p, i) => {
    const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
    return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > EPS;
  });
  // 정면 변이 +X로 진행하는 방향(실내가 오른쪽)으로 뒤집는다
  return simp.reverse();
}

const dir = (a: P2, b: P2): P2 => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
};
/** 외곽선 변의 바깥 방향 (실내가 오른쪽인 진행 기준) */
export const outward = (a: P2, b: P2): P2 => {
  const t = dir(a, b);
  return [-t[1], t[0]];
};

/** 변마다 다른 거리로 바깥으로 민 직교 다각형 */
export function offsetPolygon(poly: P2[], margin: (edge: number) => number): P2[] {
  const n = poly.length;
  return poly.map((v, i) => {
    const ip = (i + n - 1) % n;
    const np = outward(poly[ip], poly[i]), ni = outward(poly[i], poly[(i + 1) % n]);
    const mp = margin(ip), mi = margin(i);
    return [v[0] + np[0] * mp + ni[0] * mi, v[1] + np[1] * mp + ni[1] * mi] as P2;
  });
}

/** 꼭짓점이 볼록한가 (실내가 오른쪽인 진행 기준) */
export function isConvex(poly: P2[], i: number): boolean {
  const n = poly.length;
  const a = dir(poly[(i + n - 1) % n], poly[i]), b = dir(poly[i], poly[(i + 1) % n]);
  return a[0] * b[1] - a[1] * b[0] < 0;
}

/** 직교 다각형 → 겹치지 않는 사각형들 */
export function polygonToRects(poly: P2[]): Rect[] {
  const xs = [...new Set(poly.map((p) => +p[0].toFixed(5)))].sort((a, b) => a - b);
  const slabs: { x0: number; x1: number; iv: [number, number][] }[] = [];
  for (let k = 0; k < xs.length - 1; k++) {
    const xm = (xs[k] + xs[k + 1]) / 2;
    const zs: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      if (!near(a[1], b[1])) continue;
      if (xm > Math.min(a[0], b[0]) && xm < Math.max(a[0], b[0])) zs.push(a[1]);
    }
    zs.sort((a, b) => a - b);
    const iv: [number, number][] = [];
    for (let i = 0; i + 1 < zs.length; i += 2) iv.push([zs[i], zs[i + 1]]);
    slabs.push({ x0: xs[k], x1: xs[k + 1], iv });
  }
  return mergeSlabs(slabs);
}

/** 사각형 합집합 → 겹치지 않는 사각형들 */
export function unionRects(rects: Rect[]): Rect[] {
  const xs = [...new Set(rects.flatMap((r) => [r.x0, r.x1]).map((v) => +v.toFixed(5)))].sort((a, b) => a - b);
  const slabs: { x0: number; x1: number; iv: [number, number][] }[] = [];
  for (let k = 0; k < xs.length - 1; k++) {
    const xm = (xs[k] + xs[k + 1]) / 2;
    const ivs = rects.filter((r) => r.x0 < xm && r.x1 > xm).map((r) => [r.z0, r.z1] as [number, number]).sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const v of ivs) {
      const last = merged[merged.length - 1];
      if (last && v[0] <= last[1] + EPS) last[1] = Math.max(last[1], v[1]);
      else merged.push([v[0], v[1]]);
    }
    slabs.push({ x0: xs[k], x1: xs[k + 1], iv: merged });
  }
  return mergeSlabs(slabs);
}

function mergeSlabs(slabs: { x0: number; x1: number; iv: [number, number][] }[]): Rect[] {
  const out: Rect[] = [];
  let open: Rect[] = [];
  let prevIv = '';
  for (const s of slabs) {
    const sig = s.iv.map((v) => `${v[0].toFixed(4)}:${v[1].toFixed(4)}`).join('|');
    if (sig === prevIv && open.length) {
      open.forEach((r) => (r.x1 = s.x1));
    } else {
      out.push(...open);
      open = s.iv.map((v) => ({ x0: s.x0, x1: s.x1, z0: v[0], z1: v[1] }));
      prevIv = sig;
    }
  }
  out.push(...open);
  return out;
}

export const rectsOverlap = (a: Rect, b: Rect, pad = 0) =>
  a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;

const bbox = (rects: Rect[]): Rect => ({
  x0: Math.min(...rects.map((r) => r.x0)), x1: Math.max(...rects.map((r) => r.x1)),
  z0: Math.min(...rects.map((r) => r.z0)), z1: Math.max(...rects.map((r) => r.z1)),
});

const onSegment = (p: P2, a: P2, b: P2) => {
  const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  if (Math.abs(cross) > 1e-4) return false;
  const dot = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
  const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  return dot >= -1e-4 && dot <= len2 + 1e-4;
};

/* ───────────────────────── 소품 크기 ───────────────────────── */

const PROP_SIZE: Record<PropKind, (p: Record<string, number>) => [number, number]> = {
  logCrib: (p) => [p.len ?? 2.2, p.len ?? 2.2],
  woodpile: (p) => [p.len ?? 2, p.depth ?? 0.55],
  choppingBlock: () => [1, 1],
  chest: (p) => [p.w ?? 0.9, p.d ?? 0.55],
  logPile: (p) => [p.len ?? 2.4, 1.3],
  rockPile: (p) => [(p.r ?? 1.2) * 2, (p.r ?? 1.2) * 2],
  workbench: (p) => [p.w ?? 1.5, p.d ?? 0.7],
  splitStone: () => [1.3, 0.9],
  jige: () => [0.9, 0.9],
  canopy: (p) => [(p.w ?? 3) + 0.6, (p.d ?? 2.2) + 0.6],
  flagPole: () => [0.7, 0.7],
  paving: (p) => [p.w ?? 6, p.d ?? 4],
  derrick: (p) => [(p.r ?? 1.35) * 2.6, (p.r ?? 1.35) * 2.2],
  stoneStack: () => [2.8, 1.4],
  sleepers: (p) => [p.w ?? 5, p.d ?? 1.8],
  toolStone: () => [1.1, 0.9],
  stretcher: (p) => [p.len ?? 2.2, 0.8],
  strawStack: (p) => [(p.r ?? 0.9) * 2, (p.r ?? 0.9) * 2],
  clayMound: (p) => [(p.r ?? 1) * 2, (p.r ?? 1) * 1.6],
  tileStack: (p) => [p.len ?? 1.6, 0.9],
  woodStairs: (p) => [(p.w ?? 1.1) + 0.3, (p.h ?? 0.9) * 1.25 + 0.6],
  strawSheaves: (p) => [p.w ?? 1.5, p.d ?? 3],
  sackPile: () => [1.5, 1.0],
  packStack: (p) => [p.w ?? 1.6, p.d ?? 1.6],
  sieve: () => [1.3, 0.8],
  mixPit: (p) => [(p.r ?? 0.9) * 2, (p.r ?? 0.9) * 2],
  shovels: () => [1.2, 0.5],
  baskets: () => [1.1, 0.8],
  meatRack: (p) => [(p.len ?? 2) + 0.3, 0.5],
  hideFrame: (p) => [(p.w ?? 1.1) + 0.2, 1.0],
  seoan: () => [0.9, 0.42],
  hoechori: () => [0.5, 0.1],
  bookshelf: () => [1.4, 0.4],
  yardTree: (p) => [(p.r ?? 1.6) * 0.5, (p.r ?? 1.6) * 0.5],
  scarecrow: () => [0.6, 0.6],
  spearRack: (p) => [p.len ?? 2.2, 0.6],
  drum: () => [1.5, 1.2],
  archeryTarget: () => [1.6, 0.6],
  bowRack: () => [1.3, 0.6],
  fishRack: (p) => [(p.len ?? 2) + 0.3, 0.5],
  netHang: () => [1.4, 0.5],
  rodLean: () => [1.0, 0.7],
  fishTrap: () => [1.1, 0.5],
  basket: () => [0.85, 0.85],
  jangdok: (p) => [p.w ?? 2.2, p.d ?? 1.4],
  vegBed: (p) => [p.w ?? 3, p.d ?? 2],
  coop: () => [1.6, 1.2],
  bangat: () => [2.6, 1.2],
  manurePile: () => [1.6, 1.4],
  pyeongsang: (p) => [p.w ?? 2, p.d ?? 1.5],
  laundry: (p) => [p.len ?? 3.2, 0.4],
  fruitTree: () => [0.8, 0.8],
  pineTree: () => [0.8, 0.8],
  gourdVine: (p) => [p.len ?? 2, 0.5],
  dryingMat: () => [2, 1.4],
  hwagye: (p) => [p.w ?? 4, 2.2],
  pond: (p) => [p.w ?? 5, p.d ?? 4],
  pavilion: () => [3, 3],
  cow: () => [2, 0.8],
  lowWall: (p) => [p.len ?? 3, 0.45],
  farmTools: () => [1.2, 0.5],
};

export function propSize(def: PropDef): [number, number] {
  return PROP_SIZE[def.kind](def.params ?? {});
}

/* ───────────────────────── 평면 계산 ───────────────────────── */

const cache = new Map<string, Layout>();
/** 배치 경고를 모아 둔다 (모양 무결성 검사가 읽고 비운다) */
export const LAYOUT_WARNS = new Map<string, Set<string>>();

export function getLayout(def: BuildingDef, variantId: string | undefined, seed: number): Layout {
  const variant = resolveVariant(def, variantId);
  const key = `${def.id}|${variant.id}|${seed}`;
  let l = cache.get(key);
  if (!l) {
    l = def.structure === 'well' ? wellLayout(def, variant.id, seed) : def.structure === 'mine' ? mineLayout(def, variant.id, seed) : def.structure === 'yard' || def.structure === 'addon' ? yardLayout(def, variant.id, seed) : computeLayout(def, variant, seed);
    if (cache.size > 400) cache.clear();
    cache.set(key, l);
  }
  return l;
}

/**
 * 날개채 기본: 몸채와 같은 깊이 — 두 지붕 용마루가 같은 높이에서 만나 꺾이고, 바깥 귀는 추녀, 안쪽 귀는 45도 회첨 (조사 R10·R14).
 * (예전 82%·0.6m 낮춤은 지붕을 따로 얹은 모양이 되어 T자 이음·ㄷ자 상자를 만들었다 — docs 결정 기록)
 */
export const WING_ROOF = { depth: 1, minDrop: 0 };
/**
 * 날개채 폭(깊이, m). 같은 물매라 용마루 높이 차 = (몸채 깊이 - 날개채 폭) / 2 × 물매.
 * 폭 비율만으로 minDrop이 안 나오면 폭을 더 줄인다 (처마 높이는 몸채와 같다).
 */
export function wingSpan(def: BuildingDef, spec: ResolvedSpec, mainD: number): number {
  const wr = def.visual?.wingRoof;
  const ratio = wr?.depth ?? WING_ROOF.depth;
  const minDrop = (wr?.minDrop ?? WING_ROOF.minDrop) * (def.sizeScale ?? 1);
  return Math.max(1.2, Math.min(ratio * mainD, mainD - (2 * minDrop) / spec.pitch));
}

function computeLayout(def: BuildingDef, variant: VariantDef, seed: number): Layout {
  const base = resolveSpec(def);
  const ks = def.sizeScale ?? 1;
  const spec: ResolvedSpec = { ...base, walls: { ...base.walls }, palette: { ...base.palette } };
  if (variant.roof) spec.roof = variant.roof;
  if (variant.steps !== undefined) spec.steps = variant.steps;
  // 변형만의 칸 너비
  if (variant.bay) spec.bay = [variant.bay[0] * ks, variant.bay[1] * ks];
  if (variant.bayWidths) {
    const vb = variant.bayWidths;
    spec.bayWidths = {
      front: vb.front?.map((x) => x * ks) ?? spec.bayWidths.front,
      side: vb.side?.map((x) => x * ks) ?? spec.bayWidths.side,
      wing: vb.wing?.map((x) => x * ks) ?? spec.bayWidths.wing,
    };
  }
  const rand = mulberry32((seed >>> 0) * 2654435761 + 17);
  const straw = spec.roof === 'choga';
  const [bw, bd] = spec.bay;
  const plan = variant.plan;
  const pr = spec.pillarRadius;

  /* 1. 몸체와 칸 */
  const masses: Mass[] = [];
  const cells: (Rect & { open: boolean })[] = [];
  let sx = 1;
  let xr = 0;          // ㄱ자: 안쪽 모서리 x
  let mainFrontZ = 0;
  if (plan.shape === 'rect') {
    const fw = fill(plan.front, bw, spec.bayWidths.front);
    const sw = fill(plan.side, bd, spec.bayWidths.side);
    const W = sum(fw), D = sum(sw);
    const lines = cum(-W / 2, fw), spanLines = cum(-D / 2, sw);
    masses.push({ rect: { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 }, axis: 'x', lines, spanLines });
    for (let i = 0; i < plan.front; i++) for (let j = 0; j < plan.side; j++) {
      cells.push({ x0: lines[i], x1: lines[i + 1], z0: spanLines[j], z1: spanLines[j + 1], open: plan.openBay === i });
    }
    mainFrontZ = D / 2;
  } else if (plan.shape === 'U') {
    // ㄷ자: 몸채 양 끝 칸 = 날개채 너비 (기둥 공유), 날개채는 몸채 뒤 기둥선부터 앞으로
    const [mf, ms] = plan.main;
    const [wf, ws] = plan.wing;
    const sw = fill(ms, bd, spec.bayWidths.side);
    const D = sum(sw);
    const spanW = wingSpan(def, spec, D);
    const fw = [spanW, ...fill(mf - 2, bw, spec.bayWidths.front), spanW];
    const W = sum(fw);
    const lines = cum(-W / 2, fw), spanLines = cum(-D / 2, sw);
    masses.push({ rect: { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 }, axis: 'x', lines, spanLines });
    for (let i = 0; i < mf; i++) for (let j = 0; j < ms; j++) {
      cells.push({ x0: lines[i], x1: lines[i + 1], z0: spanLines[j], z1: spanLines[j + 1], open: false });
    }
    const ww = fill(wf, bw, spec.bayWidths.wing);
    const wCum = cum(D / 2, ww);
    const wLines = [...spanLines, ...wCum.slice(1)];
    for (const [wx0, wx1] of [[-W / 2, -W / 2 + spanW], [W / 2 - spanW, W / 2]]) {
      const wSpan = cum(wx0, fill(ws, spanW / ws));
      masses.push({ rect: { x0: wx0, x1: wx1, z0: -D / 2, z1: D / 2 + sum(ww) }, axis: 'z', lines: wLines, spanLines: wSpan });
      for (let i = 0; i < wf; i++) for (let j = 0; j < ws; j++) {
        cells.push({ x0: wSpan[j], x1: wSpan[j + 1], z0: wCum[i], z1: wCum[i + 1], open: false });
      }
    }
    xr = W / 2 - spanW;
    mainFrontZ = D / 2;
  } else {
    sx = plan.wingSide === 'left' ? -1 : 1;
    const [mf, ms] = plan.main;
    const [wf, ws] = plan.wing;
    const sw = fill(ms, bd, spec.bayWidths.side);
    const D = sum(sw);
    const spanW = wingSpan(def, spec, D);        // 날개채 너비 = 모서리 칸 너비 (기둥 공유)
    const fwRight = [...fill(mf - 1, bw, spec.bayWidths.front), spanW];
    const fw = sx > 0 ? fwRight : [...fwRight].reverse();
    const W = sum(fw);
    const lines = cum(-W / 2, fw), spanLines = cum(-D / 2, sw);
    masses.push({ rect: { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 }, axis: 'x', lines, spanLines });
    for (let i = 0; i < mf; i++) for (let j = 0; j < ms; j++) {
      cells.push({ x0: lines[i], x1: lines[i + 1], z0: spanLines[j], z1: spanLines[j + 1], open: false });
    }
    // 날개채: 몸채 뒤 기둥선부터 앞으로 뻗는다 (모서리 칸을 함께 덮어 지붕이 둥글게 만난다)
    xr = sx > 0 ? W / 2 - spanW : -W / 2 + spanW;
    const wx0 = Math.min(xr, sx * W / 2), wx1 = Math.max(xr, sx * W / 2);
    const ww = fill(wf, bw, spec.bayWidths.wing);
    const wingLen = sum(ww);
    const wCum = cum(D / 2, ww);
    const wLines = [...spanLines, ...wCum.slice(1)];
    const wSpan = cum(wx0, fill(ws, spanW / ws));
    masses.push({ rect: { x0: wx0, x1: wx1, z0: -D / 2, z1: D / 2 + wingLen }, axis: 'z', lines: wLines, spanLines: wSpan });
    for (let i = 0; i < wf; i++) for (let j = 0; j < ws; j++) {
      cells.push({ x0: wSpan[j], x1: wSpan[j + 1], z0: wCum[i], z1: wCum[i + 1], open: false });
    }
    mainFrontZ = D / 2;
  }

  /* 2. 외곽선과 기둥 */
  const outline = traceOutline(cells);
  const corners: P2[] = [];
  for (const c of cells) corners.push([c.x0, c.z0], [c.x1, c.z0], [c.x0, c.z1], [c.x1, c.z1]);
  const pillars: P2[] = [];
  for (const p of corners) {
    if (pillars.some((q) => near(q[0], p[0]) && near(q[1], p[1]))) continue;
    const onOutline = outline.some((a, i) => onSegment(p, a, outline[(i + 1) % outline.length]));
    if (onOutline) pillars.push(p);
  }
  const ob = bbox(cells);
  const center: P2 = [(ob.x0 + ob.x1) / 2, (ob.z0 + ob.z1) / 2];

  /* 3. 벽면 */
  const wallsData = (name: string): BayKind[] | undefined =>
    variant.walls?.[name] ?? (spec.walls as Record<string, BayKind[] | undefined>)[name];
  const facades: Facade[] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const n = outward(a, b);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = dir(a, b);
    const cuts = pillars
      .filter((p) => onSegment(p, a, b))
      .map((p) => (p[0] - a[0]) * t[0] + (p[1] - a[1]) * t[1])
      .sort((u, v) => u - v);
    if (!near(cuts[0], 0)) cuts.unshift(0);
    if (!near(cuts[cuts.length - 1], len)) cuts.push(len);
    let name: string;
    if (plan.shape === 'rect') {
      name = n[1] > 0.5 ? 'front' : n[1] < -0.5 ? 'back' : n[0] > 0.5 ? 'right' : 'left';
    } else if (plan.shape === 'U') {
      // 양쪽 날개채 면은 같은 이름 (데이터 한 줄로 양쪽 — 오른쪽은 좌우 대칭이 되게 뒤집는다)
      if (n[1] > 0.5) name = near(a[1], mainFrontZ) ? 'front' : 'wingFront';
      else if (n[1] < -0.5) name = 'back';
      else name = near(Math.abs(a[0]), xr) ? 'wingInner' : 'outer';
    } else {
      if (n[1] > 0.5) name = near(a[1], mainFrontZ) ? 'front' : 'wingFront';
      else if (n[1] < -0.5) name = 'back';
      else if (Math.sign(n[0]) === sx) name = 'outer';
      else name = near(a[0], xr) ? 'wingInner' : 'end';
    }
    const bays = cuts.length - 1;
    let data = wallsData(name);
    if (data && sx < 0) data = [...data].reverse();
    // ㄷ자 오른쪽 날개: 왼쪽과 좌우 대칭 (외곽선 방향이 반대)
    if (data && plan.shape === 'U' && name !== 'front' && name !== 'back' && (a[0] + b[0]) / 2 > 0) data = [...data].reverse();
    const kinds: BayKind[] = Array.from({ length: bays }, (_, k) => data?.[k] ?? defaultKind(name, k, bays));
    // 트인 칸 (가운데 트인 집): 앞뒤 벽이 없다
    for (let k = 0; k < bays; k++) {
      const m = (cuts[k] + cuts[k + 1]) / 2;
      const p: P2 = [a[0] + t[0] * m - n[0] * 0.1, a[1] + t[1] * m - n[1] * 0.1];
      const cell = cells.find((c) => p[0] > c.x0 && p[0] < c.x1 && p[1] > c.z0 && p[1] < c.z1);
      if (cell?.open) kinds[k] = 'open';
    }
    // 개방 칸 (관아 어칸)
    if (name === 'front' && spec.openBays) {
      for (const k of spec.openBays.front) if (k < bays) kinds[k] = spec.openBays.style === 'liftedDoors' ? 'lifted' : 'open';
    }
    facades.push({ name, a, b, n, cuts, kinds, interior: false });
  });

  const main = masses[0];
  // 누마루: 몸채의 그 칸들 — 바깥 면은 트인다 (난간은 생성기가 두른다)
  const nuSpec = variant.numaru;
  // 칸 번호: 몸채 정면 칸 → 날개채 칸 (모서리에서 바깥으로)
  const nMainB = main.lines.length - 1;
  const numaruCells: Rect[] = nuSpec ? cells.filter((c) => {
    const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
    return nuSpec.bays.some((k) => {
      if (k < nMainB) return cz > main.rect.z0 && cz < main.rect.z1 && cx > main.lines[k] && cx < main.lines[k + 1];
      const w = masses[1];
      if (!w) return false;
      const ls = w.lines.slice(main.spanLines.length - 1), j = k - nMainB;
      return cx > w.rect.x0 && cx < w.rect.x1 && j + 1 < ls.length && cz > ls[j] && cz < ls[j + 1];
    });
  }) : [];
  const inNu = (p: P2) => numaruCells.some((c) => p[0] > c.x0 && p[0] < c.x1 && p[1] > c.z0 && p[1] < c.z1);
  const bayInner = (f: Facade, k: number): P2 => {
    const t = dir(f.a, f.b), m = (f.cuts[k] + f.cuts[k + 1]) / 2;
    return [f.a[0] + t[0] * m - f.n[0] * 0.1, f.a[1] + t[1] * m - f.n[1] * 0.1];
  };
  if (numaruCells.length) for (const f of facades) f.kinds.forEach((_, k) => { if (inNu(bayInner(f, k))) f.kinds[k] = 'open'; });
  const gateCell = variant.gateBay !== undefined ? cells.find((c) => c.open) : undefined;
  // 통로(트인 칸)를 앞뒤로 이은 열 — 측면이 여러 칸이어도 하나로 다룬다
  const passages: Rect[] = [];
  for (const c of cells.filter((c) => c.open)) {
    const col = passages.find((p) => near(p.x0, c.x0) && near(p.x1, c.x1));
    if (col) { col.z0 = Math.min(col.z0, c.z0); col.z1 = Math.max(col.z1, c.z1); }
    else passages.push({ x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 });
  }
  // 통로 양옆의 칸막이벽 (칸마다 창호 한 칸)
  for (const c of passages) {
    let side = 0;
    for (const x of [c.x0, c.x1]) {
      const other = cells.some((o) => !o.open && (near(o.x1, x) || near(o.x0, x)) && o.z0 < c.z1 && o.z1 > c.z0);
      if (!other) continue;
      const nIn: P2 = [x === c.x0 ? 1 : -1, 0];
      const name = side === 0 ? 'passageL' : 'passageR';
      const data = wallsData(name);
      const zs = [...new Set(cells.filter((o) => o.open && near(o.x0, c.x0)).flatMap((o) => [o.z0, o.z1]).map((v) => +v.toFixed(5)))].sort((p, q) => q - p);
      const cuts = zs.map((z) => c.z1 - z);
      facades.push({
        name, a: [x, c.z1], b: [x, c.z0], n: nIn, cuts,
        // 기본: 왼쪽 칸막이 앞 칸에 문 하나, 나머지는 벽
        kinds: cuts.slice(1).map((_, k) => data?.[k] ?? (side === 0 && k === 0 ? 'door' : 'wall')), interior: true,
      });
      side++;
    }
  }

  /* 4. 마루 */
  const maruSpec = resolveMaru(def, variant);
  const maruHeight = maruSpec.height ?? 0.45 * ks;
  const gap = pr + 0.06;
  const maru: MaruZone[] = [];
  const marginOf = new Map<string, number>();
  const frontFacade = facades.find((f) => f.name === 'front');

  const addEdgeZone = (f: Facade, k0: number, k1: number, depth: number, kind: 'toet' | 'jjok', force = false) => {
    const t = dir(f.a, f.b);
    // 면 끝까지 꽉 채운다 (시드에 따른 길이 차이 없음): 바깥 모서리는 조금 내밀고,
    // 꺾인 안쪽 모서리(ㄱ자)는 옆 벽에서 띄워 그 벽의 마루와 맞닿게 한다
    const len = f.cuts[f.cuts.length - 1];
    const ia = outline.findIndex((q) => near(q[0], f.a[0]) && near(q[1], f.a[1]));
    const ib = outline.findIndex((q) => near(q[0], f.b[0]) && near(q[1], f.b[1]));
    const endA = ia >= 0 && !isConvex(outline, ia) ? gap : -0.05;
    const endB = ib >= 0 && !isConvex(outline, ib) ? gap : -0.05;
    let u0 = k0 === 0 ? endA : f.cuts[k0], u1 = k1 === f.cuts.length - 2 ? len - endB : f.cuts[k1 + 1];
    // 쪽마루를 억지로 붙일 때는 칸 폭 안쪽으로
    if (force) { u0 = f.cuts[k0] + 0.15; u1 = f.cuts[k1 + 1] - 0.15; }
    const p0: P2 = [f.a[0] + t[0] * u0 + f.n[0] * gap, f.a[1] + t[1] * u0 + f.n[1] * gap];
    const p1: P2 = [f.a[0] + t[0] * u1 + f.n[0] * (gap + depth), f.a[1] + t[1] * u1 + f.n[1] * (gap + depth)];
    let rect: Rect = { x0: Math.min(p0[0], p1[0]), x1: Math.max(p0[0], p1[0]), z0: Math.min(p0[1], p1[1]), z1: Math.max(p0[1], p1[1]) };
    const along: 'x' | 'z' = Math.abs(t[0]) > 0.5 ? 'x' : 'z';
    // 다른 마루와 겹치면 (ㄱ자 안쪽 모서리) 긴 방향으로 잘라내되, 많이 남는 쪽을 남긴다
    for (const z of maru) {
      if (!rectsOverlap(rect, z.rect, -1e-3)) continue;
      if (along === 'x') {
        const left = Math.min(rect.x1, z.rect.x0) - rect.x0, right = rect.x1 - Math.max(rect.x0, z.rect.x1);
        rect = left >= right ? { ...rect, x1: rect.x0 + left } : { ...rect, x0: rect.x1 - right };
      } else {
        const lo = Math.min(rect.z1, z.rect.z0) - rect.z0, hi = rect.z1 - Math.max(rect.z0, z.rect.z1);
        rect = lo >= hi ? { ...rect, z1: rect.z0 + lo } : { ...rect, z0: rect.z1 - hi };
      }
    }
    if ((along === 'x' ? rect.x1 - rect.x0 : rect.z1 - rect.z0) < (force ? 0.5 : 0.8)) return;
    // 댓돌: 문 칸 앞, 없으면 가운데
    let su = (u0 + u1) / 2;
    for (let k = k0; k <= k1; k++) {
      if (DOOR_KINDS.includes(f.kinds[k])) { su = (f.cuts[k] + f.cuts[k + 1]) / 2; break; }
    }
    const sd = gap + depth + 0.32;
    const step: P2 = [f.a[0] + t[0] * su + f.n[0] * sd, f.a[1] + t[1] * su + f.n[1] * sd];
    maru.push({ kind, rect, along, n: f.n, step });
    marginOf.set(f.name, Math.max(marginOf.get(f.name) ?? 0, gap + depth + 0.62));
  };

  const edgeRuns = (f: Facade, wanted: number[] | undefined, kind: 'toet' | 'jjok'): [number, number][] => {
    const bays = f.kinds.length;
    // 툇마루는 면 전체(트인 칸 앞도 지나간다 → 양옆 방채가 끊기지 않는다). 쪽마루는 고른 칸만, 트인 칸에는 두지 않는다
    const usable = (k: number) => k >= 0 && k < bays && (kind === 'toet' || f.kinds[k] !== 'open') && !inNu(bayInner(f, k))
      && !(gateCell && f.kinds[k] === 'open');
    let sel = (kind === 'toet' || !wanted ? Array.from({ length: bays }, (_, k) => k) : wanted).filter(usable);
    // 문 칸은 언제나 포함 (문 앞에는 반드시 마루)
    for (const d of doorBays(f)) sel.push(d);
    sel = [...new Set(sel)].sort((a, b) => a - b);
    const runs: [number, number][] = [];
    for (const k of sel) {
      const last = runs[runs.length - 1];
      if (last && last[1] === k - 1) last[1] = k;
      else runs.push([k, k]);
    }
    return runs;
  };

  if (maruSpec.type === 'daecheong') {
    const nb = main.lines.length - 1;
    const bays = maruSpec.bays ?? (nb >= 5 ? [1, 2, 3].map((k) => k + Math.floor((nb - 5) / 2)) : [Math.floor(nb / 2)]);
    const b0 = Math.min(...bays), b1 = Math.max(...bays);
    const r = main.rect;
    const wi = wallDims(spec).beamT / 2;   // 마루 끝 = 하방 안쪽 면
    const rect: Rect = { x0: main.lines[b0] + wi, x1: main.lines[b1 + 1] - wi, z0: r.z0 + wi, z1: r.z1 - wi };
    maru.push({ kind: 'daecheong', rect, along: rect.x1 - rect.x0 >= rect.z1 - rect.z0 ? 'x' : 'z' });
    // 대청 양옆 칸막이 (분합문)
    for (const [x, nx] of [[main.lines[b0], 1], [main.lines[b1 + 1], -1]] as const) {
      if (near(x, r.x0) || near(x, r.x1)) continue;
      const cuts = main.spanLines.map((z) => z - r.z0);
      facades.push({
        name: 'daecheongSide', a: [x, r.z0], b: [x, r.z1], n: [nx, 0], cuts,
        kinds: cuts.slice(1).map(() => 'tallDoor' as BayKind), interior: true,
      });
    }
    if (maruSpec.toet) {
      // 툇마루: 정면 전체 (ㄱ·ㄷ자는 날개채 안쪽 면도 — 안마당을 둘러 이어진다)
      const names = maruSpec.sides ?? (plan.shape !== 'rect' ? ['front', 'wingInner'] : ['front']);
      for (const f of facades.filter((x) => !x.interior && names.includes(x.name))) {
        for (const [k0, k1] of edgeRuns(f, undefined, 'toet')) addEdgeZone(f, k0, k1, maruSpec.depth ?? 0.95 * ks, 'toet');
      }
    }
  } else if (maruSpec.type === 'toet' || maruSpec.type === 'jjok') {
    const sides = maruSpec.sides ?? (plan.shape !== 'rect' ? ['front', 'wingInner'] : ['front']);
    const kind = maruSpec.type;
    const depth = maruSpec.depth ?? (kind === 'jjok' ? 0.6 : straw ? 0.78 : 0.95) * ks;
    sides.forEach((name, si) => facades.filter((x) => x.name === name && !x.interior).forEach((f) => {
      const wanted = si === 0 ? maruSpec.bays?.map((k) => (sx < 0 ? f.kinds.length - 1 - k : k)) : undefined;
      const want = kind === 'jjok' && !wanted ? [Math.floor(f.kinds.length / 2)] : wanted;
      for (const [k0, k1] of edgeRuns(f, want, kind)) addEdgeZone(f, k0, k1, depth, kind);
    }));
  }

  if (maruSpec.type !== 'none') {
    // 트인 칸(가운데 트인 집): 칸 전체를 앞뒤로 트인 마루로 깔아 양쪽 방채를 잇는다 (대문간은 흙바닥 통로)
    for (const c of passages) {
      if (gateCell) continue;
      const front = maru.find((z) => z.kind === 'toet' && z.n && z.n[1] > 0.5 && z.rect.x0 < c.x0 + 0.1 && z.rect.x1 > c.x1 - 0.1);
      const back = maru.find((z) => z.kind === 'toet' && z.n && z.n[1] < -0.5 && z.rect.x0 < c.x0 + 0.1 && z.rect.x1 > c.x1 - 0.1);
      const rect: Rect = {
        x0: c.x0 + 0.09, x1: c.x1 - 0.09,
        z0: back ? back.rect.z1 : c.z0 - 0.05,
        z1: front ? front.rect.z0 : c.z1 + 0.05,
      };
      maru.push({ kind: 'daecheong', rect, along: 'z' });
    }
    // 그래도 마루가 없는 바깥 문 앞에는 쪽마루
    for (const f of facades) {
      if (f.interior) continue;
      for (const k of doorBays(f)) {
        if (doorCovered(doorOf(f, k), maru)) continue;
        addEdgeZone(f, k, k, 0.6 * ks, 'jjok', true);
      }
    }
  }

  /* 5. 처마: 마루가 처마 안에 들도록 */
  const maxEdgeDepth = Math.max(0, ...maru.filter((z) => z.kind !== 'daecheong').map((z) => {
    const d = z.along === 'x' ? z.rect.z1 - z.rect.z0 : z.rect.x1 - z.rect.x0;
    return d + gap;
  }));
  if (maxEdgeDepth > 0) spec.overhang = Math.max(spec.overhang, maxEdgeDepth + spec.eaveCover);
  const ov = spec.overhang;

  /* 6. 기단 */
  const fm = spec.foundation.margin;
  const edgeMargin = (i: number) => {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const f = facades.find((x) => !x.interior && x.a === a && x.b === b);
    return Math.max(fm, f ? marginOf.get(f.name) ?? 0 : 0);
  };
  const foundation = offsetPolygon(outline, edgeMargin);
  const foundationRects = polygonToRects(foundation);
  const fb = bbox(foundationRects);

  /* 7. 소품 */
  const props: PlacedProp[] = (variant.props ?? def.props ?? []).map((p0) => {
    // 크기 배율: 위치와 바닥 소품(박석 등)의 넓이만 늘린다
    const p: PropDef = ks === 1 ? p0 : {
      ...p0, x: p0.x * ks, z: p0.z * ks,
      params: p0.params && Object.fromEntries(Object.entries(p0.params).map(([key, v]) => [key, key === 'w' || key === 'd' ? v * ks : v])),
    };
    const from = p.from ?? 'center';
    const ox = from === 'left' ? fb.x0 : from === 'right' ? fb.x1 : 0;
    const oz = from === 'front' ? fb.z1 : from === 'back' ? fb.z0 : 0;
    const x = ox + p.x, z = oz + p.z;
    const rot = ((p.rot ?? 0) * Math.PI) / 180;
    const [w, d] = propSize(p);
    const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
    const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
    return { def: p, x, y: p.onMaru ? spec.foundation.height + maruHeight : p.onFloor ? spec.foundation.height + (spec.raisedFloor ? 0.22 + spec.raisedFloor.height : 0) : 0, z, rot, rect: { x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd } };
  });

  /* 8. 출입구 */
  const entName = def.entrance ?? 'front';
  const ef = facades.find((f) => f.name === entName && !f.interior) ?? frontFacade ?? facades[0];
  let ek = -1, best = Infinity;
  const mid = ef.cuts[ef.cuts.length - 1] / 2;
  ef.kinds.forEach((k, i) => {
    if (!['lifted', 'open', 'door', 'tallDoor'].includes(k)) return;
    const d = Math.abs((ef.cuts[i] + ef.cuts[i + 1]) / 2 - mid);
    if (d < best) { best = d; ek = i; }
  });
  if (ek < 0) ek = Math.floor(ef.kinds.length / 2);
  const et = dir(ef.a, ef.b);
  const eu = (ef.cuts[ek] + ef.cuts[ek + 1]) / 2;
  const entrance = {
    p: [ef.a[0] + et[0] * eu, ef.a[1] + et[1] * eu] as P2,
    n: ef.n,
    width: ef.cuts[ek + 1] - ef.cuts[ek],
  };

  // 돌계단이 있는 면에는 댓돌(발판)을 두지 않는다 — 계단이 그 역할 (관아 계단 앞 발판 제거)
  if (spec.steps) {
    for (const z of maru) {
      if (z.step && z.n && near(z.n[0], entrance.n[0]) && near(z.n[1], entrance.n[1])) z.step = undefined;
    }
  }

  /* 9. 굴뚝 */
  let chimney: P2 | undefined;
  if (spec.chimney) {
    const back = outline.filter((p) => near(p[1], ob.z0)).map((p) => p[0]);
    const xEnd = sx > 0 ? Math.min(...back) + 0.55 : Math.max(...back) - 0.55;
    chimney = [xEnd, fb.z0 - 0.5];
  }

  /* 10. 점유 영역 */
  const occ: Rect[] = [
    ...polygonToRects(offsetPolygon(outline, () => ov + 0.3)),
    ...foundationRects.map((r) => ({ x0: r.x0 - 0.3, x1: r.x1 + 0.3, z0: r.z0 - 0.3, z1: r.z1 + 0.3 })),
    ...props.map((p) => p.rect),
  ];
  if (chimney) occ.push({ x0: chimney[0] - 0.5, x1: chimney[0] + 0.5, z0: chimney[1] - 0.5, z1: chimney[1] + 0.5 });
  if (spec.steps) {
    const courses = Math.max(2, Math.round(spec.foundation.height / 0.24));
    const sw = Math.max(2.2, entrance.width);
    const e = entrance;
    const edge = e.n[1] > 0.5 ? fb.z1 : e.n[1] < -0.5 ? fb.z0 : e.n[0] > 0 ? fb.x1 : fb.x0;
    const len = courses * 0.34 + 0.2;
    if (Math.abs(e.n[1]) > 0.5) occ.push({ x0: e.p[0] - sw / 2 - 0.2, x1: e.p[0] + sw / 2 + 0.2, z0: Math.min(edge, edge + e.n[1] * len), z1: Math.max(edge, edge + e.n[1] * len) });
  }
  const occupancy = unionRects(occ);
  const site = bbox(occupancy);
  // 다각형 점유: 몸채(겹침 불가)와 처마(겹침 허용)를 나눈다
  const R = OCCUPY_RULES;
  const core: P2[][] = [offsetPolygon(foundation, () => R.coreMargin)];
  for (const p of props) {
    if (p.def.kind === 'paving') continue;
    const [w, d] = propSize(p.def);
    const c = Math.cos(p.rot), sn = Math.sin(p.rot);
    const hw = w / 2 + R.propMargin, hd = d / 2 + R.propMargin;
    core.push(([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as P2[]).map(([x, z]) => [p.x + x * c + z * sn, p.z - x * sn + z * c] as P2));
  }
  if (chimney) core.push(rectP(chimney[0] - 0.5, chimney[1] - 0.5, chimney[0] + 0.5, chimney[1] + 0.5));
  if (spec.steps) {
    const st = occ[occ.length - 1];
    core.push(rectP(st.x0, st.z0, st.x1, st.z1));
  }
  const eave = offsetPolygon(outline, () => ov + R.eaveMargin);

  // 출입 통로: 출입구 앞 점유 경계 밖으로 2.4m
  const e = entrance;
  const reach = e.n[1] > 0.5 ? site.z1 : e.n[1] < -0.5 ? site.z0 : e.n[0] > 0 ? site.x1 : site.x0;
  const cw = 1.3;
  const clearance: Rect[] = [Math.abs(e.n[1]) > 0.5
    ? { x0: e.p[0] - cw, x1: e.p[0] + cw, z0: Math.min(reach, reach + e.n[1] * 2.4), z1: Math.max(reach, reach + e.n[1] * 2.4) }
    : { z0: e.p[1] - cw, z1: e.p[1] + cw, x0: Math.min(reach, reach + e.n[0] * 2.4), x1: Math.max(reach, reach + e.n[0] * 2.4) }];
  // 출입구 바로 앞 기단 밖 ~ 점유 경계 사이에 소품이 있으면 개발 중 경고
  const lane: Rect = Math.abs(e.n[1]) > 0.5
    ? { x0: e.p[0] - 0.7, x1: e.p[0] + 0.7, z0: Math.min(e.p[1], reach), z1: Math.max(e.p[1], reach) }
    : { z0: e.p[1] - 0.7, z1: e.p[1] + 0.7, x0: Math.min(e.p[0], reach), x1: Math.max(e.p[0], reach) };
  for (const p of props) {
    if (p.def.kind !== 'paving' && p.def.kind !== 'woodStairs' && rectsOverlap(p.rect, lane)) { const k = `${def.id}/${variant.id}`, w = `${k}: 소품 ${p.def.kind}이(가) 출입구를 막습니다`; LAYOUT_WARNS.set(k, (LAYOUT_WARNS.get(k) ?? new Set()).add(w)); console.warn(`[layout] ${w}`); }
  }

  /* 11. 방·칸막이·드나드는 곳 */
  const { rooms, entries } = planRooms(def, variant, spec, pillars, cells, masses, facades, maru, plan.shape === 'L' ? sx : 1, pr, entrance.p);
  // 기와집 대청 정면의 트인 칸 = 닫힌 분합문 (누마루·대문간 제외, 들어 올려 둔 모습이면 그냥 트임)
  if (def.openingStyle === 'gentry' && def.visual.walls?.finish !== 'plank' && def.visual.gentryOpenings?.bunhap !== 'lifted') {
    const inR = (c: Rect, q: P2) => q[0] > c.x0 && q[0] < c.x1 && q[1] > c.z0 && q[1] < c.z1;
    for (const en of entries) {
      if (en.interior || en.kind !== 'open' || rooms[en.room]?.use !== 'hall') continue;
      const q: P2 = [en.p[0] - en.n[0] * 0.45, en.p[1] - en.n[1] * 0.45];
      if (numaruCells.some((c) => inR(c, q)) || (gateCell && inR(gateCell, q))) continue;
      en.folding = true;
    }
  }

  const vary = {
    straw: 0.88 + rand() * 0.27,
    rope: 0.82 + rand() * 0.33,
    clay: rand(),
    tint: 0.94 + rand() * 0.1,
  };

  return {
    variant, spec, maruSpec, masses, outline, pillars, facades, cells, foundation, foundationRects,
    maru, doors: resolveDoors(facades), maruHeight, props, occupancy, core, eave, clearPoly: rectP(clearance[0].x0, clearance[0].z0, clearance[0].x1, clearance[0].z1), clearance, site, entrance, chimney, center, vary,
    rooms, entries,
    numaru: numaruCells.length ? { cells: numaruCells, height: (nuSpec!.height) * ks } : undefined,
    gate: gateCell && { x0: gateCell.x0, x1: gateCell.x1, z0: gateCell.z0, z1: gateCell.z1 },
  };
}

/**
 * 방과 칸막이 (변형 데이터 rooms·partitions — 없으면 bayUses로 같은 용도 이웃 칸을 한 방으로 묶는다).
 * 칸막이 벽은 partitions에 적은 방 사이에만 선다 (없으면 용도가 다른 이웃 방 사이만, data/rooms PARTITION).
 * 한 방 안의 칸 사이에는 벽이 없다 (안쪽 칸막이 선엔 원래 기둥이 없다). 바깥 문에서 닿지 않는 방은 이웃 칸막이에 문을 낸다.
 */
function planRooms(def: BuildingDef, variant: VariantDef, spec: ResolvedSpec, pillars: P2[], cells: (Rect & { open: boolean })[], masses: Mass[], facades: Facade[], maru: MaruZone[], sx: number, pr: number, front: P2) {
  const main = masses[0];
  const nMain = main.lines.length - 1;
  const wings = masses.slice(1);
  const wingN = (w: Mass) => w.lines.length - 1 - (main.spanLines.length - 1);
  const nWing = wings.reduce((a, w) => a + wingN(w), 0);
  // 칸 → 묶음 번호 (몸채 정면 칸 / 날개채 칸 — ㄷ자는 왼쪽 날개 다음 오른쪽 날개)
  const groupOf = (c: Rect): number => {
    const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
    let off = nMain;
    for (const wing of wings) {
      if (cz > main.rect.z1 - 1e-4 && cx > wing.rect.x0 && cx < wing.rect.x1) {
        const ls = wing.lines.slice(main.spanLines.length - 1);
        for (let k = 0; k + 1 < ls.length; k++) if (cz > ls[k] && cz < ls[k + 1]) return off + k;
      }
      off += wingN(wing);
    }
    for (let k = 0; k < nMain; k++) if (cx > main.lines[k] && cx < main.lines[k + 1]) return k;
    return 0;
  };
  // 데이터 칸 번호 → 실제 묶음 (ㄴ자: 몸채 칸을 뒤집는다)
  const flip = (k: number) => (sx < 0 && k < nMain ? nMain - 1 - k : k);
  let plans: RoomPlan[];
  let partPlans: PartitionPlan[] | null = null;
  if (variant.rooms?.length) {
    plans = variant.rooms.map((r) => ({ use: r.use, bays: r.bays.map(flip) }));
    partPlans = variant.partitions ?? [];
  } else {
    const uses: RoomUse[] = variant.bayUses && variant.bayUses.length >= nMain + nWing
      ? [...variant.bayUses] : defaultBayUses(def, variant, nMain, nWing);
    // 같은 용도의 이웃 칸은 한 방 (몸채 → 날개채 차례로)
    plans = [];
    for (let k = 0; k < nMain + nWing; k++) {
      const g = flip(k), u = uses[k] ?? 'room';
      const last = plans[plans.length - 1];
      const prev = k > 0 ? flip(k - 1) : -1;
      if (last && last.use === u && last.bays.includes(prev)) last.bays.push(g);
      else plans.push({ use: u, bays: [g] });
    }
  }
  const rooms: Room[] = [];
  const roomOfGroup = new Map<number, number>();
  plans.forEach((pl, i) => {
    const cs = cells.filter((c) => pl.bays.includes(groupOf(c)));
    if (!cs.length) return;
    let use = pl.use;
    // 트인 칸·대청 칸은 대청·마루
    const inHall = cs.some((c) => (c.open && variant.gateBay === undefined) || maru.some((z) => z.kind === 'daecheong' && (c.x0 + c.x1) / 2 > z.rect.x0 && (c.x0 + c.x1) / 2 < z.rect.x1 && (c.z0 + c.z1) / 2 > z.rect.z0 && (c.z0 + c.z1) / 2 < z.rect.z1));
    if (inHall) use = 'hall';
    const r = bbox(cs);
    rooms[i] = { use, rect: { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 }, cells: cs };
    for (const g of pl.bays) roomOfGroup.set(g, i);
  });
  // 데이터에 없는 칸은 이웃 방에 붙이지 않고 그 칸 하나로 (경고)
  for (const c of cells) {
    const g = groupOf(c);
    if (roomOfGroup.has(g)) continue;
    console.warn(`[layout] ${def.id}/${variant.id}: 칸 ${g}이 rooms에 없어 따로 방으로 둔다`);
    const i = rooms.length;
    const cs = cells.filter((q) => groupOf(q) === g);
    const r = bbox(cs);
    rooms[i] = { use: 'room', rect: { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 }, cells: cs };
    roomOfGroup.set(g, i);
  }
  const roomOfCell = (c: Rect) => roomOfGroup.get(groupOf(c)) ?? -1;
  const roomAt = (x: number, z: number) => rooms.findIndex((r) => r && r.cells.some((c) => x > c.x0 - 1e-4 && x < c.x1 + 1e-4 && z > c.z0 - 1e-4 && z < c.z1 + 1e-4));

  // 두 방 사이 변 (칸 변 단위)
  type Seg = { r1: number; r2: number; a: P2; b: P2; n: P2 };
  const segs: Seg[] = [];
  for (const c1 of cells) for (const c2 of cells) {
    const r1 = roomOfCell(c1), r2 = roomOfCell(c2);
    if (r1 < 0 || r2 < 0 || r1 >= r2) continue;
    if (near(c1.x1, c2.x0) || near(c2.x1, c1.x0)) {
      const x = near(c1.x1, c2.x0) ? c1.x1 : c1.x0;
      const z0 = Math.max(c1.z0, c2.z0), z1 = Math.min(c1.z1, c2.z1);
      if (z1 - z0 > 0.1) segs.push({ r1, r2, a: [x, z1], b: [x, z0], n: [(c2.x0 + c2.x1) / 2 > x ? 1 : -1, 0] });
    } else if (near(c1.z1, c2.z0) || near(c2.z1, c1.z0)) {
      const z = near(c1.z1, c2.z0) ? c1.z1 : c1.z0;
      const x0 = Math.max(c1.x0, c2.x0), x1 = Math.min(c1.x1, c2.x1);
      if (x1 - x0 > 0.1) segs.push({ r1, r2, a: [x0, z], b: [x1, z], n: [0, (c2.z0 + c2.z1) / 2 > z ? 1 : -1] });
    }
  }
  const onLine = (f: Facade, a: P2, b: P2) => {
    const vert = near(a[0], b[0]);
    if (vert ? !(near(f.a[0], f.b[0]) && near(f.a[0], a[0])) : !(near(f.a[1], f.b[1]) && near(f.a[1], a[1]))) return false;
    const [p0, p1] = vert ? [Math.min(a[1], b[1]), Math.max(a[1], b[1])] : [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [q0, q1] = vert ? [Math.min(f.a[1], f.b[1]), Math.max(f.a[1], f.b[1])] : [Math.min(f.a[0], f.b[0]), Math.max(f.a[0], f.b[0])];
    return Math.min(p1, q1) - Math.max(p0, q0) > 0.05;
  };
  // 같은 두 방 사이 같은 선의 변을 하나로
  const parts: { r1: number; r2: number; a: P2; b: P2; n: P2 }[] = [];
  for (const sg of segs) {
    if (facades.some((f) => f.interior && onLine(f, sg.a, sg.b))) continue;
    const vert = near(sg.a[0], sg.b[0]);
    const same = parts.find((p) => p.r1 === sg.r1 && p.r2 === sg.r2 && (vert ? near(p.a[0], sg.a[0]) && near(p.a[0], p.b[0]) : near(p.a[1], sg.a[1]) && near(p.a[1], p.b[1])));
    if (same) {
      if (vert) { same.a = [same.a[0], Math.max(same.a[1], sg.a[1])]; same.b = [same.b[0], Math.min(same.b[1], sg.b[1])]; }
      else { same.a = [Math.min(same.a[0], sg.a[0]), same.a[1]]; same.b = [Math.max(same.b[0], sg.b[0]), same.b[1]]; }
    } else parts.push({ ...sg });
  }
  const kindOf = (r1: number, r2: number): PartitionKind | 'none' => {
    if (partPlans) {
      const pp = partPlans.find((q) => (q.between[0] === r1 && q.between[1] === r2) || (q.between[0] === r2 && q.between[1] === r1));
      return pp ? pp.kind : 'none';
    }
    const u1 = rooms[r1].use, u2 = rooms[r2].use;
    return PARTITION[[u1, u2].sort().join('|')] ?? 'wall';
  };
  const pFacades: Facade[] = [];
  for (const p of parts) {
    const kind = kindOf(p.r1, p.r2);
    if (kind === 'none') continue;
    const u1 = rooms[p.r1].use, u2 = rooms[p.r2].use;
    // 부엌·대청 쪽을 n으로 (아궁이·문짝이 그쪽)
    const toward2 = u2 === 'kitchen' || u2 === 'hall' || !(u1 === 'kitchen' || u1 === 'hall');
    const n: P2 = toward2 ? p.n : [-p.n[0], -p.n[1]];
    const len = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
    let a = p.a, b = p.b;
    let cuts = [0, len];
    let kinds: BayKind[] = [kind === 'kitchen' ? 'wall' : kind];
    const bayW = KITCHEN_DOOR_BAY * spec.scale;
    if (kind === 'kitchen' && len > bayW + 1.2) {
      // 부엌 벽: 정면(출입구) 쪽 끝에 작은 샛문, 나머지는 아궁이가 붙는 벽
      if (Math.hypot(b[0] - front[0], b[1] - front[1]) < Math.hypot(a[0] - front[0], a[1] - front[1])) [a, b] = [b, a];
      cuts = [0, bayW, len];
      kinds = ['door', 'wall'];
    } else if (kind === 'kitchen') kinds = ['door'];
    pFacades.push({ name: `part${p.r1}_${p.r2}`, a, b, n, cuts, kinds, interior: true });
  }
  // 바깥에서 닿지 않는 방은 이웃 칸막이 첫 칸에 문
  const passable = (k: BayKind) => k !== 'wall' && k !== 'window';
  const linkOf = (f: Facade, i = 0): [number, number] | null => {
    const m = (f.cuts[i] + f.cuts[i + 1]) / 2, t = dir(f.a, f.b);
    const p: P2 = [f.a[0] + t[0] * m, f.a[1] + t[1] * m];
    const r1 = roomAt(p[0] - f.n[0] * 0.3, p[1] - f.n[1] * 0.3), r2 = roomAt(p[0] + f.n[0] * 0.3, p[1] + f.n[1] * 0.3);
    return r1 >= 0 && r2 >= 0 ? [r1, r2] : null;
  };
  for (let guard = 0; guard < 8; guard++) {
    const reach = new Set<number>();
    for (const f of facades) if (!f.interior) f.kinds.forEach((k, i) => {
      if (!passable(k)) return;
      const m = (f.cuts[i] + f.cuts[i + 1]) / 2, t = dir(f.a, f.b);
      const r = roomAt(f.a[0] + t[0] * m - f.n[0] * 0.3, f.a[1] + t[1] * m - f.n[1] * 0.3);
      if (r >= 0) reach.add(r);
    });
    const inner = [...facades.filter((f) => f.interior), ...pFacades];
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of inner) f.kinds.forEach((k, i) => {
        if (!passable(k)) return;
        const l = linkOf(f, i);
        if (!l) return;
        if (reach.has(l[0]) !== reach.has(l[1])) { reach.add(l[0]); reach.add(l[1]); grew = true; }
      });
    }
    const lost = rooms.findIndex((r, i) => r && !reach.has(i));
    if (lost < 0 || !reach.size) break;
    const f = pFacades.find((q) => { const l = linkOf(q); return l && (l[0] === lost || l[1] === lost) && (reach.has(l[0]) || reach.has(l[1])); });
    if (!f) break;
    console.warn(`[layout] ${def.id}/${variant.id}: 방 ${lost}에 드나들 곳이 없어 칸막이 ${f.name}에 문을 낸다`);
    f.kinds[0] = 'door';
  }
  facades.push(...pFacades);

  // 칸 경계마다 기둥이 있어야 벽이 맞물린다: 칸 모서리 자리면 안기둥을 세우고, 칸 중간(샛문 옆)이면 문설주
  for (const f of facades) {
    const t = dir(f.a, f.b);
    f.posts = f.cuts.map((u) => {
      const p: P2 = [f.a[0] + t[0] * u, f.a[1] + t[1] * u];
      const at = (q: P2) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01;
      if (pillars.some(at)) return 'pillar';
      const c = cells.flatMap((c): P2[] => [[c.x0, c.z0], [c.x1, c.z0], [c.x0, c.z1], [c.x1, c.z1]]).find(at);
      if (!c) return 'stud';
      pillars.push(c);
      return 'pillar';
    });
  }

  // 드나드는 곳: 바깥 면의 문·트인 칸 + 칸막이 문
  const entries: Entry[] = [];
  const zoneAt = (q: P2) => maru.find((z) => z.kind !== 'daecheong' && q[0] > z.rect.x0 - 0.02 && q[0] < z.rect.x1 + 0.02 && q[1] > z.rect.z0 - 0.02 && q[1] < z.rect.z1 + 0.02);
  for (const f of facades) {
    const t = dir(f.a, f.b);
    f.kinds.forEach((k, i) => {
      if (!passable(k)) return;
      const m = (f.cuts[i] + f.cuts[i + 1]) / 2;
      const p: P2 = [f.a[0] + t[0] * m, f.a[1] + t[1] * m];
      const bw = f.cuts[i + 1] - f.cuts[i];
      const width = k === 'door' ? doorGap(spec, f, i) : bw - pr * 2;
      const at = (d: number): P2 => [p[0] + f.n[0] * d, p[1] + f.n[1] * d];
      const room = roomAt(...at(-0.3));
      if (room < 0) return;
      if (f.interior) {
        const room2 = roomAt(...at(0.3));
        entries.push({ facade: f.name, bay: i, p, n: f.n, width, out: at(ENTRY.inDist * 0.7), inn: at(-ENTRY.inDist * 0.7), room, room2: room2 >= 0 ? room2 : undefined, hinged: k === 'door', interior: true });
        return;
      }
      const z = zoneAt(at(0.4));
      const outD = z ? Math.min(ENTRY.outDist, (z.n && Math.abs(z.n[0]) > 0.5 ? z.rect.x1 - z.rect.x0 : z.rect.z1 - z.rect.z0) * 0.5 + pr + 0.06) : ENTRY.outDist + 0.4;
      entries.push({ facade: f.name, bay: i, p, n: f.n, width, out: at(outD), inn: at(-ENTRY.inDist), step: z?.step, room, hinged: k === 'door', interior: false, kind: k });
    });
  }
  return { rooms, entries };
}

function defaultKind(name: string, k: number, bays: number): BayKind {
  switch (name) {
    case 'front': return k === Math.floor(bays / 2) ? 'door' : 'window';
    case 'wingInner': return k === 0 ? 'door' : 'window';
    case 'wingFront': return 'window';
    case 'outer': return k % 2 === 1 ? 'window' : 'wall';
    default: return 'wall';
  }
}

/** 사각형 합집합의 경계 선분들 (선택 표시용) */
export function boundarySegments(rects: Rect[]): [P2, P2][] {
  const xs = [...new Set(rects.flatMap((c) => [c.x0, c.x1]).map((v) => +v.toFixed(4)))].sort((a, b) => a - b);
  const zs = [...new Set(rects.flatMap((c) => [c.z0, c.z1]).map((v) => +v.toFixed(4)))].sort((a, b) => a - b);
  const cov = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= zs.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
    return rects.some((c) => cx > c.x0 && cx < c.x1 && cz > c.z0 && cz < c.z1);
  };
  const out: [P2, P2][] = [];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    if (!cov(i, j)) continue;
    if (!cov(i, j - 1)) out.push([[xs[i], zs[j]], [xs[i + 1], zs[j]]]);
    if (!cov(i, j + 1)) out.push([[xs[i], zs[j + 1]], [xs[i + 1], zs[j + 1]]]);
    if (!cov(i - 1, j)) out.push([[xs[i], zs[j]], [xs[i], zs[j + 1]]]);
    if (!cov(i + 1, j)) out.push([[xs[i + 1], zs[j]], [xs[i + 1], zs[j + 1]]]);
  }
  return out;
}

/** 건물 로컬 → 월드 (rot: 라디안, 시계 반대 = +) */
export function localToWorld(x: number, z: number, bx: number, bz: number, rot: number): P2 {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [bx + x * c + z * s, bz - x * s + z * c];
}

/** 로컬 사각형 → 월드 외접 사각형 (돌린 네 귀퉁이를 감싼다) */
export function rectToWorld(r: Rect, bx: number, bz: number, rot: number): Rect {
  const ps = [localToWorld(r.x0, r.z0, bx, bz, rot), localToWorld(r.x1, r.z0, bx, bz, rot), localToWorld(r.x1, r.z1, bx, bz, rot), localToWorld(r.x0, r.z1, bx, bz, rot)];
  return { x0: Math.min(...ps.map((p) => p[0])), x1: Math.max(...ps.map((p) => p[0])), z0: Math.min(...ps.map((p) => p[1])), z1: Math.max(...ps.map((p) => p[1])) };
}

/** 로컬 다각형 → 월드 */
export function polyToWorld(p: readonly P2[], bx: number, bz: number, rot: number): P2[] {
  return p.map(([x, z]) => localToWorld(x, z, bx, bz, rot));
}

const rectP = (x0: number, z0: number, x1: number, z1: number): P2[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/**
 * 검증: 모든 건물·변형을 여러 시드로 만들어 보고, 앞에 마루가 없는 문을 찾는다.
 * (마루 없는 건물은 건너뛴다) 결과를 돌려주고 개발 콘솔에 경고를 띄운다.
 */
export function validateDoorMaru(defs: BuildingDef[], seeds = [1, 2, 3, 4, 5, 6, 7, 8, 42, 4242]): string[] {
  const issues: string[] = [];
  for (const def of defs) {
    for (const v of variantsOf(def)) {
      for (const seed of seeds) {
        const L = getLayout(def, v.id, seed);
        if (L.maruSpec.type === 'none' || def.doorStep) continue;
        for (const d of L.doors) {
          if (d.interior) continue;
          if (!doorCovered(d, L.maru)) issues.push(`${def.id}/${v.id} (seed ${seed}): ${d.facade} ${d.bay}번 칸 문 앞에 마루 없음`);
        }
      }
    }
  }
  if (issues.length) console.warn(`[문 앞 마루 검사] ${issues.length}건\n` + issues.join('\n'));
  else console.info('[문 앞 마루 검사] 모든 건물·변형 통과');
  return issues;
}
