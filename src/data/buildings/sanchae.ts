import type { BuildingDef } from './types';

/**
 * 도적 산채: 지도 가장자리 숲속의 거친 초가 움집 (systems/BanditSystem이 세운다 — 짓지 못함).
 * 약탈품은 건물 창고가 아니라 도적 세력 상태(state.bandits)에 쌓인다 → 우리 운반 일꾼이 건드리지 않는다.
 * 부수면(전투 내구도 0) 습격이 멈추고 약탈품 일부가 돌아온다 (data/ai/bandits den).
 */
const def: BuildingDef = {
  id: 'sanchae',
  name: '도적 산채',
  description: '숲속에 숨은 도적의 소굴. 빼앗은 것을 쌓아 두고 마을을 노린다. 부수면 습격이 한동안 멈추고 빼앗긴 것 일부를 되찾는다.',
  footprint: [2, 1],
  stages: [
    { id: 'site',       work: 1, materials: {} },
    { id: 'foundation', work: 1, materials: {} },
    { id: 'plinth',     work: 1, materials: {} },
    { id: 'pillars',    work: 1, materials: {} },
    { id: 'frame',      work: 1, materials: {} },
    { id: 'rafters',    work: 1, materials: {} },
    { id: 'walls',      work: 1, materials: {} },
    { id: 'roof',       work: 1, materials: {} },
  ],
  role: { type: 'den' },
  visual: {
    roof: 'choga',
    bay: [2.8, 2.8],
    pillarHeight: 1.9,
    pitch: 0.8,
    overhang: 0.6,
    thatch: 1.4,
    curve: 0.6,
    foundation: { height: 0.12, margin: 0.4, material: 'earth' },
    // 앞이 반쯤 트인 거친 움집
    walls: { front: ['door', 'open'], back: ['wall', 'wall'], left: ['wall'], right: ['wall'] },
    chimney: false,
  },
  maru: { type: 'none' },
  props: [
    // 빼앗아 쌓은 포대 · 궤짝 · 장작 · 창 걸이 · 깃대
    { kind: 'sackPile', from: 'right', x: 1.2, z: 0.6 },
    { kind: 'chest', from: 'front', x: 3.1, z: 1.1, rot: 20, params: { w: 0.9, d: 0.55, h: 0.55 } },
    { kind: 'woodpile', from: 'left', x: 0, z: -0.3, params: { len: 2.4, h: 0.8, depth: 0.45 } },
    { kind: 'choppingBlock', from: 'front', x: -2.2, z: 1.4 },
    { kind: 'spearRack', from: 'front', x: -0.55, z: 1.9 },
    { kind: 'flagPole', from: 'front', x: -3.4, z: 2.2 },
  ],
  buildable: false,
  // 숲속 소굴 — 길이 필요 없다
  requiresRoad: false,
};

export default def;
