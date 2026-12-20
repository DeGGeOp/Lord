import type { BuildingDef } from './types';

/**
 * 흙채취장: 흙벽 초가 헛간 + 채취 구역(원). 일꾼이 구역 안 땅을 삽으로 파서 흙을 져 와 헛간 흙 더미에 붓는다.
 * 벌목장(높은 기둥·쪽마루·장작더미)·채석장(돌벽·석재 더미·지주)과 한눈에 다르게: 기둥이 낮고 칸이 넓은 납작한 헛간,
 * 거적 덮은 둥근 흙 더미, 체·반죽 웅덩이·삽과 가래.
 * 짓는 자재는 나무·짚이 대부분 (흙을 캐러 짓는 곳이라 흙은 거의 안 든다).
 */
const def: BuildingDef = {
  id: 'clay_pit',
  name: '흙채취장',
  hanja: '取土場',
  description: '일꾼이 채취 구역 안 땅을 삽으로 파서 흙을 져 온다 (남자는 바지게, 여자는 삼태기). 판 자리는 얕게 꺼지고 흙빛이 드러난다. 캔 흙은 헛간 흙 더미에 잠깐 쌓아 두었다가 창고로 날라 간다.',
  footprint: [2, 1],
  stages: [
    { id: 'site',       work: 5,  materials: {} },
    { id: 'foundation', work: 6,  materials: {} },
    { id: 'plinth',     work: 4,  materials: { stone: 2 } },
    { id: 'pillars',    work: 10, materials: { wood: 4 } },
    { id: 'frame',      work: 10, materials: { wood: 4 } },
    { id: 'rafters',    work: 7,  materials: { wood: 3 } },
    // 흙벽: 외(나무)를 엮고 짚을 섞은 흙을 바른다 — 흙은 조금만
    { id: 'walls',      work: 10, materials: { wood: 2, straw: 2, clay: 1 } },
    { id: 'roof',       work: 10, materials: { straw: 8 } },
  ],
  role: {
    type: 'gather', node: 'soil', output: 'clay',
    maxWorkers: 5, workTime: 6, carry: 4, nodeLimit: 1,
    workArea: { defaultRadius: 16 },
    buffer: { resource: 'clay', capacity: 16 },
  },
  visual: {
    roof: 'choga',
    // 칸이 넓고 기둥이 낮은 납작한 헛간
    bay: [3.1, 2.7],
    pillarHeight: 1.6,
    pillarRadius: 0.13,
    pitch: 0.5,
    curve: 0.9,
    overhang: 0.95,
    thatch: 1.35,
    foundation: { height: 0.14, margin: 0.45, material: 'earth' },
    // 정면은 트여 흙 더미가 보인다. 뒤·양옆은 흙벽
    walls: { front: ['open', 'open'], back: ['wall', 'wall'], left: ['wall'], right: ['wall'] },
    chimney: false,
    palette: { clay: 0xa9794a },
  },
  maru: { type: 'none' },
  props: [
    // ── 헛간 안: 흙 더미 (저장량에 따라 늘고 준다). 왼쪽은 거적을 덮는다 ──
    { kind: 'clayMound', x: -1.45, z: -0.1, onFloor: true, stock: 'clay', params: { r: 1.05, n: 9, cover: 1 } },
    { kind: 'clayMound', x: 1.5, z: -0.15, onFloor: true, stock: 'clay', params: { r: 0.9, n: 7, cover: 0 } },
    // ── 앞마당: 체, 반죽 웅덩이 (가운데 앞은 드나드는 길이라 비운다) ──
    { kind: 'sieve', from: 'front', x: -3.5, z: 1.2, rot: 12 },
    { kind: 'mixPit', from: 'front', x: 2.5, z: 1.5, params: { r: 0.85 } },
    // ── 옆: 벽에 기댄 삽과 가래, 삼태기 ──
    { kind: 'shovels', from: 'right', x: 0.32, z: -0.4, rot: -90 },
    { kind: 'baskets', from: 'left', x: 0.6, z: 0.3, rot: 90 },
    { kind: 'clayMound', from: 'left', x: 1.0, z: -0.9, stock: 'clay', params: { r: 0.7, n: 5, cover: 1 } },
  ],
  buildable: true,
  allowedPlots: ['work'],
  labor: 'dig',
};

export default def;
