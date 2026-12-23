import { MINE } from '../mine';
import { ORES } from '../ores';
import type { BuildingDef } from './types';

/**
 * 광산: 광맥 위 산비탈을 깎아 마당을 내고, 깎인 바위벽에 갱구를 판다. 작업막·광석 더미·선별대.
 * 건물 하나 — 변형(구리·철·금)은 지을 때 발밑 광맥 종류로 저절로 정해지고, 광석 색과 나오는 자원만 다르다.
 * 모양·배치 수치는 data/mine, 광석 종류별 값은 data/ores, 평면은 entities/MineGeom, 생성기는 render/hanok/mine.
 * 지형 깎기는 systems/MineSystem (단계에 맞춰 몇 번에 나눠), 채광 흐름은 systems/GatherSystem.ore.
 */
const plan = { shape: 'rect' as const, front: 1, side: 1 };
const def: BuildingDef = {
  id: 'mine',
  name: '광산',
  description: '광맥 위 산비탈에 짓는다. 비탈을 깎아 마당을 내고 바위벽에 갱구를 판다. 광부가 갱도에 들어가 광석을 캐 바지게로 져 나온다. 광맥이 다하면 멈춘다.',
  footprint: [1, 1],
  structure: 'mine',
  variants: [
    { id: 'copper', name: '구리 광산', weight: 1, plan },
    { id: 'iron', name: '철 광산', weight: 1, plan },
    { id: 'gold', name: '금 광산', weight: 1, plan },
  ],
  // 전부 무거운 건설 (data/stages). 재료: 목재(갱목·작업막), 석재(선별대·축대), 볏짚(작업막 지붕)
  stages: [
    { id: 'mine_mark',   work: 6,  materials: {} },
    { id: 'mine_cut',    work: 48, materials: {} },
    { id: 'mine_dig',    work: 36, materials: {} },
    { id: 'mine_timber', work: 14, materials: { wood: 8 } },
    { id: 'mine_hut',    work: 16, materials: { wood: 5, straw: 5, stone: 4 } },
  ],
  role: {
    type: 'gather', node: 'ore', output: ORES.copper.resource,
    maxWorkers: MINE.maxWorkers, workTime: ORES.copper.mineTime, carry: ORES.copper.carry, nodeLimit: MINE.maxWorkers,
    buffer: {
      resource: ORES.copper.resource, capacity: MINE.capacity.copper,
      byVariant: {
        copper: { resource: ORES.copper.resource, capacity: MINE.capacity.copper },
        iron: { resource: ORES.iron.resource, capacity: MINE.capacity.iron },
        gold: { resource: ORES.gold.resource, capacity: MINE.capacity.gold },
      },
    },
  },
  // 한옥 생성기 값은 쓰지 않지만 공통 계산(기단 여유·작업 둘레)을 위해 둔다: 기단 없음
  visual: { roof: 'choga', foundation: { height: 0, margin: 0.2, material: 'stone' }, pillarRadius: 0.1, steps: false, chimney: false },
  maru: { type: 'none' },
  buildable: true,
  allowedPlots: ['work'],
  publicSpace: true,
  labor: 'mining',
};

export default def;
