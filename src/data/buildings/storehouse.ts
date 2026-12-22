import type { BuildingDef } from './types';

/**
 * 자재 창고 (예전 '창고' — id 그대로, 세이브 호환).
 * 벽 없이 굵은 기둥 위에 초가지붕만 얹은 넓은 헛간. 앞과 양옆은 트여 있고 뒤에만 낮은 흙벽.
 * 정면 칸마다 자재 하나 (role.bays): 원목 · 돌 · 흙 · 볏단 · 기와. 칸 사이에 낮은 널 칸막이.
 * 칸 더미는 저장량(자원별 상한 대비)에 따라 늘고 준다. 칸이 차면(약 70%) 칸 앞마당에 넘쳐 쌓인다 (stockFill 'after').
 * 식량은 받지 않는다 (accepts: material — 식량은 식량 창고, 없으면 관아).
 */
const BAYS = ['wood', 'stone', 'clay', 'straw', 'tile'] as const;
/** 정면 칸 너비 (m) — 칸 가운데 x = (i - 2) * BAY_W */
const BAY_W = 1.9;
const bx = (i: number) => (i - 2) * BAY_W;

const def: BuildingDef = {
  id: 'storehouse',
  name: '자재 창고',
  description: '목재·석재·흙·볏짚·기와 같은 건축 자재를 칸마다 나눠 쌓아 두는 트인 헛간. 식량은 받지 않는다. 운반 일꾼이 이곳을 거점으로 자재를 나른다.',
  footprint: [5, 2],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 18, materials: { stone: 6 } },
    { id: 'plinth',     work: 10, materials: { stone: 6 } },
    // 굵은 기둥 18개
    { id: 'pillars',    work: 22, materials: { wood: 12 } },
    { id: 'frame',      work: 24, materials: { wood: 10 } },
    { id: 'rafters',    work: 15, materials: { wood: 6 } },
    // 뒤쪽 낮은 흙벽 + 칸막이 널
    { id: 'walls',      work: 16, materials: { clay: 6, straw: 2, wood: 4 } },
    { id: 'roof',       work: 26, materials: { straw: 18 } },
  ],
  // 운반 일꾼 2명: 생산 건물 임시 저장소에서 이 창고로 자재를 나른다
  // 용량: 전체 300 + 자원별 상한(caps) — 넘치면 운반 일꾼이 더 가져오지 않는다
  role: {
    type: 'storage', capacity: 300, accepts: ['material'], bays: [...BAYS],
    caps: { wood: 90, stone: 80, clay: 60, straw: 60, tile: 60, hide: 40, coin: 500 },
    haulers: 2, haulCarry: 4, vehicles: { ox_cart: 1 },
  },
  // 트인 헛간: 문이 없어 마루도 없다 (문 앞 마루 규칙 대상 아님 — 출입구는 트인 정면 전체)
  maru: { type: 'none' },
  visual: {
    roof: 'choga',
    bay: [BAY_W, 2.2],
    pillarHeight: 2.6,
    pillarRadius: 0.17,
    pitch: 0.56,
    overhang: 0.9,
    thatch: 1.4,
    // 다진 흙바닥
    foundation: { height: 0.3, margin: 0.45, material: 'earth' },
    walls: {
      front: ['open', 'open', 'open', 'open', 'open'],
      back: ['low', 'low', 'low', 'low', 'low'],
      left: ['open', 'open'],
      right: ['open', 'open'],
    },
    lowWall: 1.1,
    stalls: { height: 0.75, front: 0.35 },
    chimney: false,
  },
  props: [
    // ── 칸 안 (흙바닥 위) — 왼쪽부터 원목 · 돌 · 흙 · 볏단 · 기와 ──
    // 원목: 받침목 위 덕 두 개 (엇갈려 쌓기)
    { kind: 'sleepers', x: bx(0), z: -0.05, onFloor: true, stage: 'walls', order: 60000, params: { w: 1.5, d: 3.7, n: 4 } },
    { kind: 'logCrib', x: bx(0), z: -0.95, onFloor: true, stock: 'wood', params: { len: 1.4, layers: 7 } },
    { kind: 'logCrib', x: bx(0), z: 0.85, onFloor: true, stock: 'wood', params: { len: 1.4, layers: 7 } },
    // 돌: 크기별 세 무더기를 앞뒤로
    { kind: 'stoneStack', x: bx(1), z: -0.05, rot: 90, onFloor: true, stock: 'stone', params: { big: 8, mid: 10, small: 14 } },
    // 흙: 거적 덮은 더미 둘
    { kind: 'clayMound', x: bx(2), z: -0.9, onFloor: true, stock: 'clay', params: { r: 0.78, n: 9, cover: 1 } },
    { kind: 'clayMound', x: bx(2), z: 0.75, onFloor: true, stock: 'clay', params: { r: 0.78, n: 9, cover: 1 } },
    // 볏단: 받침목 위에 세워 쌓기
    { kind: 'sleepers', x: bx(3), z: -0.05, onFloor: true, stage: 'walls', order: 60001, params: { w: 1.5, d: 3.7, n: 4 } },
    { kind: 'strawSheaves', x: bx(3), z: -0.05, onFloor: true, stock: 'straw', params: { w: 1.45, d: 3.45, layers: 2 } },
    // 기와: 세워 겹친 줄 두 묶음
    { kind: 'tileStack', x: bx(4), z: -0.85, onFloor: true, stock: 'tile', params: { len: 1.5, rows: 4 } },
    { kind: 'tileStack', x: bx(4), z: 0.75, onFloor: true, stock: 'tile', params: { len: 1.5, rows: 4 } },
    // ── 칸이 차면 앞마당으로 넘친다 (칸 앞 가장자리는 일꾼이 내려놓는 자리라 조금 띄운다) ──
    // 가운데(흙) 칸 앞은 드나드는 길이라 흙은 왼쪽 옆으로 넘친다
    { kind: 'logPile', from: 'front', x: bx(0), z: 1.75, rot: 90, stock: 'wood', stockFill: 'after', params: { len: 2.0, n: 9 } },
    { kind: 'rockPile', from: 'front', x: bx(1) - 0.2, z: 1.75, stock: 'stone', stockFill: 'after', params: { r: 0.72, n: 12 } },
    { kind: 'clayMound', from: 'left', x: -1.1, z: 0.2, stock: 'clay', stockFill: 'after', params: { r: 0.72, n: 4, cover: 0 } },
    { kind: 'strawStack', from: 'front', x: bx(3) + 0.2, z: 1.75, stock: 'straw', stockFill: 'after', params: { r: 0.72, layers: 4 } },
    { kind: 'tileStack', from: 'front', x: bx(4), z: 1.6, stock: 'tile', stockFill: 'after', params: { len: 1.3, rows: 3 } },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'haul',
};

export default def;
