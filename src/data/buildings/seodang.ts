import type { BuildingDef } from './types';

/**
 * 서당: 양반가 아이들이 글을 배우는 곳. 정면 5칸·측면 2칸 기와 팔작집 (초가집보다 확실히 크다).
 * [훈장방 | 대청 3칸(강학 공간) | 서고]. 대청 정면은 들어열개 분합문을 들어 올려 안이 보인다.
 * 대청 마루에 낮은 서안이 두 줄, 뒤쪽 가운데 훈장 자리와 서안, 뒷벽에 회초리.
 * 공공 부지에 짓는다 (부지 없이 놓으면 앞마당을 넉넉히 둔 공공 부지를 만들고 싸리 울타리를 두른다).
 * 학생·훈장 자격은 attendance·teacher (수정자로 넓힐 수 있다). 정원은 제도 '서당 확충'(수정자 school.capacity)으로 늘어난다.
 */
const def: BuildingDef = {
  id: 'seodang',
  name: '서당',
  description: '양반·중인·상민 집 남자아이들이 훈장에게 글을 배우는 곳. 공부하는 학생 수만큼 학식이 쌓인다.',
  footprint: [5, 2],
  tags: ['education'],
  stages: [
    { id: 'site',       work: 24, materials: {} },
    { id: 'foundation', work: 50, materials: { stone: 26 } },
    { id: 'plinth',     work: 16, materials: { stone: 14 } },
    { id: 'pillars',    work: 38, materials: { wood: 20 } },
    { id: 'frame',      work: 54, materials: { wood: 28 } },
    { id: 'rafters',    work: 32, materials: { wood: 16 } },
    { id: 'walls',      work: 42, materials: { clay: 18, straw: 6, wood: 6 } },
    { id: 'roof',       work: 64, materials: { wood: 4, clay: 12, tile: 46 } },
  ],
  role: { type: 'school' },
  sizeScale: 1.1,
  openingStyle: 'gentry',
  visual: {
    roof: 'paljak',
    eaves: { buyeon: true },
    pillarHeight: 3.0,
    pillarRadius: 0.155,
    // 높은 기단과 가운데 돌계단
    foundation: { height: 0.95, margin: 1.05, material: 'stone' },
    steps: true,
    bayWidths: { front: [2.6, 2.9, 3.0, 2.9, 2.6], side: [2.5, 2.4] },
    openBays: { front: [1, 2, 3], style: 'liftedDoors', signboard: true },
    walls: {
      finish: 'plaster',
      front: ['door', 'lifted', 'lifted', 'lifted', 'door'],
      back: ['window', 'window', 'window', 'window', 'window'],
      left: ['wall', 'window'],
      right: ['wall', 'window'],
    },
    chimney: true,
    lattice: 0.08,
    palette: { wood: 0x6e4a34 },
  },
  variants: [
    {
      id: 'base', name: '서당', weight: 1, seedTint: true,
      plan: { shape: 'rect', front: 5, side: 2 },
      rooms: [{ use: 'room', bays: [0] }, { use: 'hall', bays: [1, 2, 3] }, { use: 'room', bays: [4] }],
      partitions: [{ between: [0, 1], kind: 'tallDoor' }, { between: [1, 2], kind: 'tallDoor' }],
    },
  ],
  // 가운데 세 칸 대청 + 정면 전체 툇마루
  maru: { type: 'daecheong', bays: [1, 2, 3], toet: true },
  props: [
    // 학생 서안 두 줄 (앞줄·뒷줄 넷씩) — 학생은 서안 앞(+Z 쪽)에 앉아 뒤쪽 훈장을 본다 (params.seat = 앉는 쪽)
    ...[-3.0, -1.0, 1.0, 3.0].flatMap((x) => [
      { kind: 'seoan' as const, from: 'center' as const, x, z: -0.55, onMaru: true, params: { seat: 1 } },
      { kind: 'seoan' as const, from: 'center' as const, x, z: 0.75, onMaru: true, params: { seat: 1 } },
    ]),
    // 훈장 자리와 서안 (뒤쪽 가운데, 학생 쪽을 본다)
    { kind: 'seoan', from: 'center', x: 0, z: -1.55, onMaru: true, params: { seat: -1, teacher: 1 } },
    // 뒷벽에 건 회초리
    { kind: 'hoechori', from: 'center', x: 1.3, z: -2.25, onMaru: true },
    // 서고: 책장 (오른쪽 끝 칸)
    { kind: 'bookshelf', from: 'center', x: 6.2, z: -1.85, onMaru: true },
    // 앞마당 한쪽의 나무
    { kind: 'yardTree', from: 'front', x: -6.4, z: 6.2, params: { h: 5.5 } },
  ],
  // 양반·중인·상민 사내아이 (천민 아이·여자아이는 못 다닌다 — 정원이 차면 data/education priority 순)
  attendance: { eligible: [{ class: ['gentry', 'jungin', 'sangmin'], age: 'child', sex: 'm' }], maxStudents: 8, radius: 140 },
  teacher: { eligible: [{ class: 'gentry', age: 'adult', sex: 'm' }] },
  buildable: true,
  allowedPlots: ['public'],
  roadMandatory: true,
  autoPlot: 'public',
  plotWall: { type: 'fence' },
  plotYard: { front: 9, side: 3, back: 1.5 },
};

export default def;
