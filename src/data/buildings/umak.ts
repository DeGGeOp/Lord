import type { BuildingDef } from './types';
import { START_CONDITIONS } from '../startConditions';

/**
 * 움막: 새 게임 시작 때 관아 마당 옆에 가구마다 하나씩 서는 작은 짚 거처 (data/startConditions hut).
 * 짓지 못하고(buildable false), 아이가 생기지 않으며 만족도가 조금 낮다.
 * 민가 부지에 초가집이 다 지어지면 움막 가구가 차례로 옮겨 가고 빈 움막은 없어진다.
 */
const def: BuildingDef = {
  id: 'umak',
  name: '움막',
  description: '마을이 서기 전 가구가 잠시 머무는 작은 짚 움막. 초가집이 생기면 옮겨 간다.',
  footprint: [1, 1],
  stages: [
    { id: 'site',       work: 2, materials: {} },
    { id: 'foundation', work: 2, materials: {} },
    { id: 'plinth',     work: 1, materials: {} },
    { id: 'pillars',    work: 2, materials: {} },
    { id: 'frame',      work: 2, materials: {} },
    { id: 'rafters',    work: 2, materials: {} },
    { id: 'walls',      work: 2, materials: {} },
    { id: 'roof',       work: 2, materials: {} },
  ],
  role: { type: 'housing', capacity: START_CONDITIONS.kids + 2 },
  visual: {
    roof: 'choga',
    bay: [2.6, 2.4],
    pillarHeight: 1.55,
    pitch: 0.85,
    overhang: 0.55,
    thatch: 1.6,
    curve: 0.8,
    foundation: { height: 0.12, margin: 0.3, material: 'earth' },
    walls: { front: ['door'], back: ['wall'], left: ['wall'], right: ['wall'] },
    chimney: false,
  },
  maru: { type: 'none' },
  props: [
    { kind: 'basket', from: 'left', x: -0.4, z: 0.5 },
  ],
  buildable: false,
  allowedPlots: ['camp'],
};

export default def;
