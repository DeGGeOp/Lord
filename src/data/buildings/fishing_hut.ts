import type { BuildingDef } from './types';

/**
 * 낚시터: 강가의 낮은 어부 집 (정면 2칸·측면 1칸, 툇마루) + 집 앞에서 강으로 뻗은 널빤지 부두와 매어 둔 나룻배.
 * 낚시꾼(성인 남녀, 최대 4명)이 부두 끝·부두 옆·기슭 두 자리에서 찌낚시를 한다 (data/fishing FISH).
 * 부두는 건물 모양이 아니라 entities/DockGeom이 자리에서 계산하고 render/DockRenderer가 공정에 맞춰 그린다
 * (말뚝 → 가로대 → 널빤지 → 나룻배).
 */
const def: BuildingDef = {
  id: 'fishing_hut',
  name: '낚시터',
  description: '강가에 짓는 어부 집과 나무 부두. 낚시꾼이 부두와 기슭에서 찌를 던지고 기다리다 찌가 들어가면 낚아 올린다. 다래끼가 차면 집 광주리에 붓는다. 잡을 때마다 낚시 구간의 물고기 수가 준다 (물고기 오버레이로 확인).',
  footprint: [2, 1],
  stages: [
    { id: 'site',       work: 5,  materials: {} },
    { id: 'foundation', work: 6,  materials: { stone: 2 } },
    { id: 'plinth',     work: 4,  materials: { stone: 2 } },
    // 부두 말뚝 · 가로대 · 널빤지도 이 단계들에 같이 선다
    { id: 'pillars',    work: 12, materials: { wood: 6 } },
    { id: 'frame',      work: 11, materials: { wood: 5 } },
    { id: 'rafters',    work: 7,  materials: { wood: 3 } },
    { id: 'walls',      work: 8,  materials: { wood: 1, clay: 2, straw: 1 } },
    { id: 'roof',       work: 12, materials: { straw: 6, wood: 3 } },
  ],
  role: {
    type: 'gather', node: 'fish', output: 'fish',
    maxWorkers: 4, workTime: 6, carry: 6, nodeLimit: 1,
    buffer: { resource: 'fish', capacity: 30 },
  },
  visual: {
    roof: 'choga',
    bay: [2.3, 2.3],
    pillarHeight: 1.85,
    pillarRadius: 0.11,
    pitch: 0.6,
    curve: 1.15,
    overhang: 0.95,
    thatch: 1.3,
    foundation: { height: 0.22, margin: 0.4, material: 'earth' },
    walls: { front: ['door', 'window'], back: ['wall', 'wall'], left: ['wall'], right: ['wall'] },
    chimney: true,
  },
  maru: { type: 'toet' },
  props: [
    // 앞마당 왼쪽: 생선 덕장 (저장량에 따라 매달린 생선이 늘고 준다) · 통발 두 개
    { kind: 'fishRack', from: 'front', x: -3.4, z: 1.5, rot: -10, stock: 'fish', params: { len: 2.2, n: 9 } },
    { kind: 'fishTrap', from: 'front', x: 3.2, z: 2.4, rot: 70 },
    { kind: 'fishTrap', from: 'front', x: 3.7, z: 1.7, rot: 20 },
    // 오른쪽 처마 밑: 작은 덕장 · 큰 광주리 / 왼쪽 벽: 그물 · 기대 세운 낚싯대
    { kind: 'fishRack', from: 'right', x: -0.3, z: 0.55, stock: 'fish', params: { len: 1.6, n: 6 } },
    { kind: 'basket', from: 'right', x: 0.9, z: 0.6 },
    { kind: 'netHang', from: 'left', x: -0.3, z: 0.12, rot: 90 },
    { kind: 'rodLean', from: 'left', x: 0.75, z: 0.2, rot: 90 },
  ],
  buildable: true,
  allowedPlots: ['work'],
  riverside: true,
  labor: 'fish',
};

export default def;
