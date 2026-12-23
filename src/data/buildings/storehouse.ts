import type { BuildingDef } from './types';

/**
 * 자재 창고 (예전 '창고' — id 그대로, 세이브 호환). 관아가 관리하는 공용 창고라 기와 맞배지붕.
 * 굵은 기둥 위에 낮고 넓게 얹은 트인 헛간: 앞과 양옆은 트여 있고 뒤에만 낮은 흙벽.
 * (같은 기와지붕인 식량 창고는 바닥을 띄운 닫힌 판벽 건물 — 모양으로 구분된다)
 *
 * 안은 포장 구역 셋 (data/resources packaging): 묶음(목재·볏짚·가죽) · 궤짝(석재·기와) · 포대(흙).
 * 같은 구역 안에서는 자원 구분 없이 같은 포장 모양으로 쌓고, 더미 크기는 그 포장을 쓰는 자원들의 저장량 합을 따른다.
 * 구역이 차면 그 앞마당으로 넘쳐 쌓인다 (stockFill 'after'). 식량은 받지 않는다 (accepts: material).
 */
/** 정면 칸 (왼쪽부터) — 칸마다 포장 구역. 운반 일꾼은 자원의 포장 구역 칸 앞에 내려놓고 꺼낸다 */
const BAYS = ['bundle', 'bundle', 'crate', 'crate', 'sack'] as const;
/** 정면 칸 너비 (m) — 칸 가운데 x = (i - 2) * BAY_W */
const BAY_W = 1.9;
const bx = (i: number) => (i - 2) * BAY_W;
/** 포장 번호 (packStack params.pack) */
const PK = { sack: 0, crate: 1, bundle: 2 } as const;

const def: BuildingDef = {
  id: 'storehouse',
  name: '자재 창고',
  description: '관아가 관리하는 공용 자재 창고. 기와를 얹은 트인 헛간에 목재·볏짚·가죽은 묶음, 석재·기와는 궤짝, 흙은 포대에 담아 구역별로 쌓는다. 식량은 받지 않는다.',
  footprint: [5, 2],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 18, materials: { stone: 6 } },
    { id: 'plinth',     work: 10, materials: { stone: 6 } },
    // 굵은 기둥 18개
    { id: 'pillars',    work: 22, materials: { wood: 12 } },
    { id: 'frame',      work: 24, materials: { wood: 10 } },
    { id: 'rafters',    work: 15, materials: { wood: 6 } },
    // 뒤쪽 낮은 흙벽 + 구역 칸막이 널
    { id: 'walls',      work: 16, materials: { clay: 6, straw: 2, wood: 4 } },
    // 기와 맞배: 개판 → 적심 → 보토 → 암키와 → 수키와 → 용마루
    { id: 'roof',       work: 30, materials: { wood: 4, clay: 4, tile: 8 } },
  ],
  // 운반 일꾼 2명: 생산 건물 임시 저장소에서 이 창고로 자재를 나른다
  // 용량: 전체 300 + 자원별 상한(caps) — 넘치면 운반 일꾼이 더 가져오지 않는다
  role: {
    type: 'storage', capacity: 300, accepts: ['material'], bays: [...BAYS],
    caps: { wood: 90, stone: 80, clay: 60, straw: 60, tile: 60, hide: 40, coin: 500, ore_copper: 60, ore_iron: 50, ore_gold: 30 },
    haulers: 2, haulCarry: 4, vehicles: { ox_cart: 1 },
  },
  // 트인 헛간: 문이 없어 마루도 없다 (문 앞 마루 규칙 대상 아님 — 출입구는 트인 정면 전체)
  maru: { type: 'none' },
  visual: {
    roof: 'matbae',
    bay: [BAY_W, 2.2],
    pillarHeight: 2.6,
    pillarRadius: 0.17,
    // 낮고 넓게: 처마는 짧게 (물매는 조사 R1의 단면 범위 — 처마 쪽 0.36·마루 쪽 0.75가 되게)
    pitch: 0.56,
    overhang: 0.95,
    lift: 0.25,
    // 다진 흙바닥
    foundation: { height: 0.3, margin: 0.45, material: 'earth' },
    walls: {
      front: ['open', 'open', 'open', 'open', 'open'],
      back: ['low', 'low', 'low', 'low', 'low'],
      left: ['open', 'open'],
      right: ['open', 'open'],
    },
    lowWall: 1.1,
    // 칸막이는 구역 경계에만 (묶음|궤짝, 궤짝|포대)
    stalls: { height: 0.75, front: 0.35, at: [1, 3] },
    chimney: false,
  },
  props: [
    // ── 구역 안 (흙바닥 위) — 왼쪽부터 묶음(두 칸) · 궤짝(두 칸) · 포대(한 칸) ──
    { kind: 'sleepers', x: (bx(0) + bx(1)) / 2, z: -0.05, onFloor: true, stage: 'walls', order: 60000, params: { w: 3.3, d: 3.6, n: 5 } },
    { kind: 'packStack', x: (bx(0) + bx(1)) / 2, z: -0.15, onFloor: true, stock: 'pack:bundle', params: { pack: PK.bundle, w: 3.3, d: 3.3, layers: 4 } },
    { kind: 'packStack', x: (bx(2) + bx(3)) / 2, z: -0.15, onFloor: true, stock: 'pack:crate', params: { pack: PK.crate, w: 3.3, d: 3.2, layers: 3 } },
    { kind: 'sleepers', x: bx(4), z: -0.05, onFloor: true, stage: 'walls', order: 60001, params: { w: 1.5, d: 3.6, n: 3 } },
    { kind: 'packStack', x: bx(4), z: -0.15, onFloor: true, stock: 'pack:sack', params: { pack: PK.sack, w: 1.45, d: 3.3, layers: 4 } },
    // ── 구역이 차면 그 앞마당으로 넘친다 (칸 앞 가장자리는 일꾼이 내려놓는 자리라 조금 띄운다) ──
    { kind: 'packStack', from: 'front', x: (bx(0) + bx(1)) / 2, z: 1.7, stock: 'pack:bundle', stockFill: 'after', params: { pack: PK.bundle, w: 3.1, d: 1.0, layers: 2 } },
    // 가운데 칸 앞은 드나드는 길이라 궤짝은 오른쪽 칸 앞으로만 넘친다
    { kind: 'packStack', from: 'front', x: bx(3) + 0.15, z: 1.7, stock: 'pack:crate', stockFill: 'after', params: { pack: PK.crate, w: 1.6, d: 0.9, layers: 2 } },
    { kind: 'packStack', from: 'front', x: bx(4), z: 1.75, stock: 'pack:sack', stockFill: 'after', params: { pack: PK.sack, w: 1.45, d: 1.4, layers: 2 } },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'haul',
};

export default def;
