import type { BuildingDef } from './types';

/**
 * 채석장 = 석재 헛간(본체) + 채석 터(소품).
 * 헛간은 캔 돌을 잠깐 쌓아 두는 곳 (role.buffer) — 창고와 다르다.
 * 낮고 묵직한 돌 헛간: 굵고 짧은 기둥, 낮은 처마, 허리 높이까지 막돌 벽, 트인 정면.
 */
const def: BuildingDef = {
  id: 'quarry',
  name: '채석장',
  hanja: '採石場',
  description: '바위를 깨 석재를 캔다. 캔 돌은 헛간에 잠깐 쌓아 두었다가 창고로 날라 간다.',
  footprint: [3, 1],
  stages: [
    { id: 'site',       work: 6,  materials: {} },
    { id: 'foundation', work: 14, materials: { stone: 8 } },
    { id: 'plinth',     work: 6,  materials: { stone: 4 } },
    { id: 'pillars',    work: 12, materials: { wood: 5 } },
    { id: 'frame',      work: 12, materials: { wood: 5 } },
    { id: 'rafters',    work: 8,  materials: { wood: 3 } },
    // 돌벽(막돌 쌓기)이 흙벽보다 먼저 — 석재가 많이 든다
    { id: 'walls',      work: 18, materials: { stone: 10, clay: 3, straw: 1 } },
    { id: 'roof',       work: 12, materials: { straw: 9 } },
  ],
  role: {
    type: 'production', output: 'stone', rate: 0.8, workers: 2,
    buffer: { resource: 'stone', capacity: 12 },
  },
  visual: {
    roof: 'choga',
    bay: [2.2, 2.6],
    pillarHeight: 1.75,
    pillarRadius: 0.17,
    pitch: 0.56,
    curve: 0.7,
    overhang: 0.75,
    thatch: 1.5,
    foundation: { height: 0.4, margin: 0.45, material: 'stone' },
    // 정면은 트여 있어 쌓인 돌이 보인다. 문짝 없음
    walls: { front: ['open', 'open', 'open'], back: ['wall', 'wall', 'wall'], left: ['wall'], right: ['wall'] },
    wallBase: { height: 1.05, course: 0.21 },
    chimney: false,
  },
  // 트인 헛간: 마루도, 출입문도 없다 (문 앞 마루 규칙 대상 아님)
  maru: { type: 'none' },
  placement: {
    near: { kind: 'rock', radius: 10 },
    orSlope: 0.32,
    message: '바위 근처(또는 산비탈)에 지어야 합니다',
    yardSlope: 0.95,
    faceNearest: true,
  },
  props: [
    // ── 헛간 안: 흙바닥 위 받침목, 그 위 석재 (저장량에 따라 늘고 준다) ──
    { kind: 'sleepers', x: 0, z: 0, onFloor: true, stage: 'walls', order: 60000, params: { w: 5.8, d: 1.9, n: 5 } },
    { kind: 'stoneStack', x: -1.5, z: -0.05, onFloor: true, stock: 'stone', params: { big: 8, mid: 10, small: 12, base: 0.16 } },
    { kind: 'stoneStack', x: 1.5, z: -0.05, onFloor: true, stock: 'stone', params: { big: 8, mid: 10, small: 12, base: 0.16 } },
    // ── 채석 터 (헛간 오른쪽) ── 채석 면·바위는 터 닦기 때부터
    { kind: 'cliff', from: 'right', x: 3.4, z: -1.3, stage: 'site', yard: true, params: { w: 5.5, d: 3.0, h: 3.6, tiers: 3 } },
    { kind: 'wedgedBoulder', from: 'right', x: 5.8, z: 1.9, stage: 'site', yard: true },
    { kind: 'rubble', from: 'right', x: 1.6, z: 0.6, yard: true, params: { w: 3.6, d: 2.2, n: 26 } },
    // 지주와 연장은 완공 때 하나씩
    { kind: 'derrick', from: 'right', x: 2.6, z: 1.6, yard: true },
    { kind: 'toolStone', from: 'right', x: 0.8, z: 2.6, yard: true },
    { kind: 'jige', from: 'left', x: -0.7, z: -0.6 },
    { kind: 'stretcher', from: 'left', x: -1.4, z: 0.5, rot: 90 },
  ],
  buildable: true,
};

export default def;
