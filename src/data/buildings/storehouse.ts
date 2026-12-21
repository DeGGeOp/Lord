import type { BuildingDef } from './types';

const def: BuildingDef = {
  id: 'storehouse',
  name: '창고',
  description: '자원을 쌓아 두는 곳. 일꾼들이 이곳을 거점으로 물자를 나른다.',
  footprint: [3, 2],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 25, materials: { stone: 10 } },
    { id: 'plinth',     work: 8,  materials: { stone: 6 } },
    { id: 'pillars',    work: 20, materials: { wood: 8 } },
    { id: 'frame',      work: 25, materials: { wood: 10 } },
    { id: 'rafters',    work: 15, materials: { wood: 6 } },
    { id: 'walls',      work: 25, materials: { clay: 10, straw: 3 } },
    { id: 'roof',       work: 30, materials: { clay: 6, tile: 24 } },
  ],
  // 운반 일꾼 2명: 채석장 같은 임시 저장 건물에서 창고로 나른다
  // 용량: 전체 200 + 자원별 상한(caps) — 넘치면 운반 일꾼이 더 가져오지 않는다
  role: { type: 'storage', capacity: 200, caps: { wood: 80, stone: 80, clay: 60, straw: 60, rice: 80, tile: 60, meat: 60, fish: 60, coin: 500 }, haulers: 2, haulCarry: 4, vehicles: { ox_cart: 1 } },
  maru: { type: 'toet' },
  // 기와집은 데이터 수치에 1.1배 (메쉬 확대 아님)
  sizeScale: 1.1,
  visual: {
    roof: 'matbae',
    pillarHeight: 2.6,
    foundation: { height: 0.55, margin: 0.7, material: 'stone' },
    lift: 0,
    curve: 0.2,
    walls: {
      finish: 'clay',
      front: ['wall', 'door', 'wall'],
      back: ['wall', 'wall', 'wall'],
    },
  },
  // 창고 마당: 자원별 더미 (저장량에 따라 커지고 작아진다 — 비면 받침만)
  props: [
    { kind: 'logCrib', from: 'left', x: -1.35, z: -1.2, params: { len: 2.0, layers: 6 }, stock: 'wood' },
    { kind: 'stoneStack', from: 'left', x: -1.0, z: 1.6, rot: 90, stock: 'stone', params: { big: 6, mid: 8, small: 10 } },
    { kind: 'strawStack', from: 'right', x: 1.25, z: -1.2, params: { r: 0.85, layers: 5 }, stock: 'straw' },
    { kind: 'clayMound', from: 'right', x: 1.3, z: 1.3, params: { r: 0.95, n: 9, cover: 1 }, stock: 'clay' },
    { kind: 'tileStack', from: 'back', x: -1.3, z: -0.75, params: { len: 1.8, rows: 4 }, stock: 'tile' },
    { kind: 'sackPile', from: 'back', x: 1.4, z: -0.8, stock: 'rice' },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'haul',
};

export default def;
