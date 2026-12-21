import type { BuildingDef } from './types';

/**
 * 사냥막: 숲가에 짓는 작은 초가 움막 + 고기 말리는 덕·가죽 틀·활 걸이.
 * 사냥꾼(성인 남자, 최대 5명)이 사냥 구역(원) 가까운 짐승 서식 구역으로 가서 짐승을 찾아 몸을 낮춰 다가가 활을 쏜다.
 * 맞히면 그 자리에서 손질해 고기를 바지게에 지고 와 덕에 걸어 둔다 (data/hunting HUNT).
 * 평소 숲에는 짐승이 보이지 않는다 — 사냥꾼이 쫓는 한 마리만 보인다.
 */
const def: BuildingDef = {
  id: 'hunting_lodge',
  name: '사냥막',
  description: '사냥꾼이 가까운 짐승 서식 구역으로 가서 짐승을 찾아 활로 잡는다. 맞히면 손질해 고기를 지고 오고, 빗나가면 짐승이 달아나 다시 찾는다. 잡을 때만 그 구역 짐승 수가 준다 (짐승·물고기 오버레이로 확인).',
  footprint: [2, 1],
  stages: [
    { id: 'site',       work: 5,  materials: {} },
    { id: 'foundation', work: 6,  materials: { stone: 2 } },
    { id: 'plinth',     work: 4,  materials: { stone: 2 } },
    { id: 'pillars',    work: 10, materials: { wood: 4 } },
    { id: 'frame',      work: 10, materials: { wood: 4 } },
    { id: 'rafters',    work: 7,  materials: { wood: 3 } },
    { id: 'walls',      work: 8,  materials: { wood: 1, clay: 2, straw: 1 } },
    { id: 'roof',       work: 10, materials: { straw: 7 } },
  ],
  role: {
    type: 'gather', node: 'game', output: 'meat',
    maxWorkers: 5, workTime: 6, carry: 6, nodeLimit: 1,
    // 사냥 구역: 이 원과 겹치는 짐승 서식 구역에서 사냥한다 (없으면 가장 가까운 구역)
    workArea: { defaultRadius: 45 },
    // 가죽은 부산물: 손질할 때 같이 생겨 사냥막 가죽 틀에 쌓아 둔다 (쓰임은 나중에)
    buffer: { resource: 'meat', capacity: 30, byproduct: { resource: 'hide', capacity: 12 } },
  },
  visual: {
    roof: 'choga',
    bay: [2.4, 2.5],
    pillarHeight: 1.95,
    pillarRadius: 0.12,
    pitch: 0.62,
    curve: 1.1,
    overhang: 0.9,
    thatch: 1.25,
    foundation: { height: 0.18, margin: 0.45, material: 'earth' },
    // 왼쪽 칸은 문, 오른쪽 칸은 트여 덕이 보인다
    walls: { front: ['door', 'open'], back: ['wall', 'wall'], left: ['wall'], right: ['window'] },
    chimney: false,
  },
  maru: { type: 'none' },
  props: [
    // 트인 칸 안: 고기 말리는 덕 (저장량에 따라 늘고 준다)
    { kind: 'meatRack', x: 1.2, z: -0.75, onFloor: true, stock: 'meat', params: { len: 1.5, n: 4 } },
    // 앞마당 오른쪽: 큰 덕 / 왼쪽: 가죽 틀
    { kind: 'meatRack', from: 'front', x: 3.4, z: 1.3, rot: 15, stock: 'meat', params: { len: 1.9, n: 6 } },
    { kind: 'hideFrame', from: 'front', x: -2.7, z: 1.25, rot: -20, stock: 'hide' },
    { kind: 'hideFrame', from: 'back', x: 1.1, z: 0.9, rot: 180, stock: 'hide', params: { rank: 1 } },
    // 옆벽: 활 걸이 · 손질 대
    { kind: 'bowRack', from: 'left', x: 0.2, z: 0.2, rot: 90 },
    { kind: 'choppingBlock', from: 'right', x: 0.8, z: 0.4 },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'hunt',
};

export default def;
