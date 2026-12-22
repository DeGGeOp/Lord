import type { BuildingDef } from './types';

/**
 * 식량 창고: 쌀·생선·고기 같은 식량만 보관한다 (accepts: food — 나중에 늘어나는 식량도 분류가 food면 자동으로).
 * 곡식을 비·불·습기·쥐에서 지키는 단단하고 묵직한 기와 맞배집.
 * 바닥을 땅에서 띄우고(동바리 + 쥐막이 돌판), 두꺼운 세로 널빤지 판벽, 칸마다 위쪽 살창,
 * 정면 가운데 두꺼운 널문과 큰 자물쇠, 문 앞 디딤돌과 짧은 나무 계단 (마루 대신 — doorStep).
 * 안: 쌀가마니 더미 · 생선 걸대 · 고기 걸대 (저장량에 따라 늘고 준다). 사람이 다가오면 문이 열려 안이 보인다.
 * 식량 창고가 없으면 관아가 식량을 임시로 맡는다. 자재 창고는 식량을 받지 않는다.
 */
const RAISE = 0.85;

const def: BuildingDef = {
  id: 'granary',
  name: '식량 창고',
  description: '쌀·생선·고기 같은 식량만 보관하는 기와 창고. 바닥을 띄우고 쥐막이를 끼워 습기와 쥐를 막는다. 가구는 가까운 식량 창고에서 식량을 가져간다.',
  footprint: [3, 2],
  stages: [
    { id: 'site',       work: 10, materials: {} },
    { id: 'foundation', work: 20, materials: { stone: 8 } },
    // 주춧돌 + 동바리 주춧돌
    { id: 'plinth',     work: 10, materials: { stone: 6 } },
    // 기둥 + 동바리 + 쥐막이
    { id: 'pillars',    work: 22, materials: { wood: 10 } },
    { id: 'frame',      work: 24, materials: { wood: 8 } },
    { id: 'rafters',    work: 15, materials: { wood: 6 } },
    // 멍에·바닥널·판벽·널문
    { id: 'walls',      work: 26, materials: { wood: 14 } },
    // 개판·보토(흙) → 기와 (시작 기와 10장으로 지을 수 있다)
    { id: 'roof',       work: 28, materials: { clay: 6, tile: 10 } },
  ],
  role: {
    type: 'storage', capacity: 240, accepts: ['food'],
    caps: { rice: 120, fish: 60, meat: 60 },
    haulers: 1, haulCarry: 4,
  },
  // 마루 대신 문 앞 나무 계단
  maru: { type: 'none' },
  doorStep: true,
  sizeScale: 1.1,
  visual: {
    roof: 'matbae',
    bay: [2.3, 1.65],
    pillarHeight: 2.35 + RAISE,
    pillarRadius: 0.15,
    foundation: { height: 0.4, margin: 0.4, material: 'stone' },
    raisedFloor: { height: RAISE, guards: true },
    steps: false,
    chimney: false,
    walls: {
      finish: 'plank',
      front: ['vent', 'door', 'vent'],
      back: ['vent', 'vent', 'vent'],
      left: ['wall', 'wall'],
      right: ['wall', 'wall'],
    },
  },
  props: [
    // 문 앞 디딤돌 + 나무 계단 (바닥 높이까지)
    { kind: 'woodStairs', from: 'front', x: 0, z: 0.25, stage: 'walls', order: 70000, params: { w: 1.0, h: RAISE + 0.62 } },
    // ── 안 (띄운 바닥 위) ── 왼쪽 칸: 쌀가마니, 가운데 칸 뒤: 생선 걸대, 오른쪽 칸: 고기 걸대
    { kind: 'sackPile', x: -2.35, z: -0.75, onFloor: true, stock: 'rice' },
    { kind: 'sackPile', x: -2.35, z: 0.75, onFloor: true, stock: 'rice' },
    { kind: 'sackPile', x: -0.55, z: -1.05, rot: 90, onFloor: true, stock: 'rice', stockFill: 'after' },
    { kind: 'fishRack', x: 0.6, z: -1.2, onFloor: true, stock: 'fish', params: { len: 1.5, n: 7 } },
    { kind: 'fishRack', x: 2.35, z: 1.0, onFloor: true, stock: 'fish', stockFill: 'after', params: { len: 1.6, n: 7 } },
    { kind: 'meatRack', x: 2.35, z: -0.85, onFloor: true, stock: 'meat', params: { len: 1.6, n: 6 } },
    { kind: 'meatRack', x: 2.35, z: 0.1, onFloor: true, stock: 'meat', stockFill: 'after', params: { len: 1.6, n: 6 } },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'haul',
};

export default def;
