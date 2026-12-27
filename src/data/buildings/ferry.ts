import { BOATS, type BoatId } from '../ferries';
import type { BuildingDef } from './types';

/**
 * 나루: 사공 움막 하나와 양쪽 선착장, 나룻배 한 척. 자리는 두 물가를 찍어 정한다 (ui/FerryTool, systems/FerrySystem).
 * 선착장과 배는 건물 모양이 아니라 render/FerryRenderer가 공정에 맞춰 그린다 (말뚝 → 멍에 → 널 → 배).
 */
const make = (id: string, name: string, boat: BoatId, wood: number): BuildingDef => ({
  id,
  name,
  description: `사공이 ${BOATS[boat].name}로 강을 건네준다. 한 번에 ${BOATS[boat].seats}명${BOATS[boat].cart ? '이나 달구지 한 대' : ''}를 태운다. 다리를 놓지 못하는 넓고 깊은 강에 짓는다.`,
  footprint: [1, 1],
  stages: [
    { id: 'site',       work: 4,  materials: {} },
    { id: 'foundation', work: 4,  materials: { stone: 1 } },
    { id: 'plinth',     work: 3,  materials: { stone: 1 } },
    // 선착장 말뚝 · 멍에 · 널과 배도 이 단계들에 같이 만든다
    { id: 'pillars',    work: 14, materials: { wood: Math.round(wood * 0.3) } },
    { id: 'frame',      work: 10, materials: { wood: Math.round(wood * 0.2) } },
    { id: 'rafters',    work: 6,  materials: { wood: 2 } },
    { id: 'walls',      work: 5,  materials: { clay: 2, straw: 1 } },
    { id: 'roof',       work: 18, materials: { straw: 4, wood: Math.round(wood * 0.5) } },
  ],
  role: { type: 'ferry', boat, maxWorkers: 2 },
  visual: {
    roof: 'choga',
    bay: [2.6, 2.3],
    pillarHeight: 1.55,
    pitch: 0.8,
    overhang: 0.55,
    thatch: 1.5,
    curve: 0.8,
    foundation: { height: 0.12, margin: 0.3, material: 'earth' },
    walls: { front: ['door'], back: ['wall'], left: ['wall'], right: ['wall'] },
    chimney: false,
  },
  maru: { type: 'none' },
  props: [
    { kind: 'basket', from: 'left', x: -0.4, z: 0.5 },
  ],
  // 건물 목록에서 고르면 양쪽 물가를 찍는 도구가 켜진다
  buildable: true,
  requiresRoad: false,
  publicSpace: true,
  labor: 'row',
});

export default [make('ferry', '나루', 'small', 28), make('ferry_large', '큰 나루', 'large', 58)];
