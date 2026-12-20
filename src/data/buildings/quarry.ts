import type { BuildingDef } from './types';

/**
 * 채석장 = 석재 저장 헛간 + 채석 구덩이(data/quarryPit, 한 쌍으로 짓는다).
 * 일꾼이 구덩이 벽을 깨서 져 와 헛간에 잠깐 쌓아 둔다 (role.buffer) — 창고와 다르다. 맵의 바위는 캐지 않는다.
 * 낮고 묵직한 돌 헛간: 굵고 짧은 기둥, 낮은 처마, 허리 높이까지 막돌 벽, 트인 정면.
 */
const def: BuildingDef = {
  id: 'quarry',
  name: '채석장',
  hanja: '採石場',
  description: '채석 구덩이와 한 쌍. 일꾼이 계단으로 구덩이에 내려가 곡괭이로 벽을 깨고, 돌을 바지게에 담아 져 온다. 캔 돌은 헛간에 잠깐 쌓아 두었다가 창고로 날라 간다.',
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
  // 채집 거점: 배정된 일꾼이 채집 구역 안의 바위로 걸어가 캐서 지게로 지고 와 헛간에 쌓는다
  role: {
    type: 'gather', node: 'rock', output: 'stone',
    maxWorkers: 5, workTime: 7, carry: 4, nodeLimit: 2,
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
  props: [
    // ── 헛간 안: 흙바닥 위 받침목, 그 위 석재 (저장량에 따라 늘고 준다, 비면 받침목만) ──
    { kind: 'sleepers', x: 0, z: 0, onFloor: true, stage: 'walls', order: 60000, params: { w: 5.8, d: 1.9, n: 5 } },
    { kind: 'stoneStack', x: -1.5, z: -0.05, onFloor: true, stock: 'stone', params: { big: 8, mid: 10, small: 12, base: 0.16 } },
    { kind: 'stoneStack', x: 1.5, z: -0.05, onFloor: true, stock: 'stone', params: { big: 8, mid: 10, small: 12, base: 0.16 } },
    // ── 앞마당·옆: 연장과 운반 도구 (완공 때 하나씩) ── 가운데 칸 앞은 드나드는 길이라 비운다
    { kind: 'toolStone', from: 'front', x: -2.3, z: 0.9 },
    { kind: 'splitStone', from: 'front', x: 2.2, z: 1.0, rot: 20 },
    { kind: 'stretcher', from: 'front', x: -2.6, z: 2.3, rot: 8 },
    // 오른쪽 옆: 지게 여러 개를 벽에 기대 세우고, 그 앞에 돌 드는 삼각 지주
    { kind: 'jige', from: 'right', x: 0.55, z: -0.75, rot: -90 },
    { kind: 'jige', from: 'right', x: 0.55, z: 0.05, rot: -90 },
    { kind: 'jige', from: 'right', x: 0.6, z: 0.85, rot: -84 },
    { kind: 'derrick', from: 'right', x: 2.3, z: 0.9, params: { h: 3.6, r: 1.1 } },
    { kind: 'splitStone', from: 'right', x: 2.4, z: 2.5, rot: -30 },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'heavy',
};

export default def;
