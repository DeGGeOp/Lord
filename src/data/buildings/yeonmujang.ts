import type { BuildingDef } from './types';

/**
 * 연무장: 관아 산하 훈련 시설. 넓은 다진 흙 연병장(yard 구조 — entities/YardGeom) + 부속 건물 셋.
 * - 관아에서 nearBuilding.maxDist 안에만, 관아 하나에 perParent개까지. 공공 부지 (없으면 자동), 길 연결 필수.
 * - 터 닦기: 연병장을 고르게 다진다 (systems/MineSystem.applyYard). 다 다지면 부속 건물을 지휘청 → 무기고 → 대기소 차례로 짓는다
 *   (각각 한옥 9단계 — systems/AnnexSystem). 셋 다 되면 낮은 돌담과 솟을대문 (부지 담장 lowstone).
 * - 소품: 짚 허수아비 줄 · 창 걸이 · 지휘청 앞 깃대 둘(세력 색 깃발) · 북 · 과녁.
 * 마당 좌표: 원점 = 가운데, +z = 대문 쪽, 크기 = yardSize.
 */
const def: BuildingDef = {
  id: 'yeonmujang',
  name: '연무장',
  description: '관아에 딸린 군사 훈련장. 다진 흙 연병장에서 장정이 당파를 들고 찌르기와 행진을 익혀 포졸이 된다. 지휘청·무기고·대기소를 차례로 짓고 마지막에 돌담과 솟을대문을 두른다.',
  footprint: [1, 1],
  structure: 'yard',
  yardSize: [40, 30],
  tags: ['military'],
  stages: [
    // 연병장 다지기 (말뚝·새끼줄 → 깎고 메워 고르게) — 품이 많이 든다
    { id: 'site', work: 90, materials: { stone: 10 } },
  ],
  role: { type: 'military', trains: 'podol' },
  visual: { roof: 'matbae', foundation: { height: 0, margin: 0, material: 'earth' }, steps: false, chimney: false },
  maru: { type: 'none' },
  props: [
    // 지휘청 앞 큰 깃대 둘 (세력 색 깃발)
    { kind: 'flagPole', x: -4.5, z: -5.2, params: { h: 8 } },
    { kind: 'flagPole', x: 4.5, z: -5.2, rot: 180, params: { h: 8 } },
    { kind: 'drum', x: 7.6, z: -5.4, rot: 20 },
    // 짚 허수아비 한 줄
    { kind: 'scarecrow', x: -12, z: 6.5 },
    { kind: 'scarecrow', x: -9.5, z: 6.5 },
    { kind: 'scarecrow', x: -7, z: 6.5 },
    { kind: 'scarecrow', x: -4.5, z: 6.5 },
    { kind: 'scarecrow', x: -2, z: 6.5 },
    // 창 걸이
    { kind: 'spearRack', x: -17.6, z: 0.5, rot: 90, params: { len: 2.4, n: 5 } },
    { kind: 'spearRack', x: -17.6, z: 4, rot: 90, params: { len: 2.4, n: 5 } },
    // 활쏘기 과녁
    { kind: 'archeryTarget', x: 13, z: 12.2, rot: 180 },
    { kind: 'archeryTarget', x: 16.5, z: 12.2, rot: 180 },
  ],
  annexes: [
    { defId: 'yeonmu_hall', x: 0, z: -10.2, rot: 0 },
    { defId: 'yeonmu_armory', x: -14.5, z: -9.5, rot: 90 },
    { defId: 'yeonmu_barracks', x: 15.6, z: -2.5, rot: -90 },
  ],
  training: { unit: 'podol', maxTrainees: 20 },
  nearBuilding: { defId: 'gwana', maxDist: 160, perParent: 1, label: '관아' },
  allowedPlots: ['public'],
  autoPlot: 'public',
  plotWall: { type: 'lowstone', afterAnnexes: true },
  plotYard: { front: 1, side: 0.5, back: 0.5 },
  roadMandatory: true,
  buildable: true,
};

export default def;
