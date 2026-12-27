/** 성능 시험 장면 (주소에 ?perf=1). 사람·건물 수는 안정화 패치의 목표 장면을 따른다 */
export type PerfSceneId = 'early' | 'mid' | 'late' | 'far' | 'bridge';
export const PERF = {
  scenes: {
    early: { name: '초반', people: 30, buildings: 12, view: 90 },
    mid: { name: '중반', people: 300, buildings: 150, view: 140 },
    late: { name: '후반', people: 800, buildings: 400, view: 160, siege: { att: 200, def: 100 } },
    far: { name: '최대 줌아웃', people: 300, buildings: 150, view: 'max' },
    /** 중반 마을에 다리 수십 개와 나루 몇 곳, 오가는 사람과 수레 */
    bridge: { name: '다리', people: 300, buildings: 150, view: 320, cross: true },
  } as Record<PerfSceneId, { name: string; people: number; buildings: number; view: number | 'max'; cross?: boolean; siege?: { att: number; def: number } }>,
  /** 집 말고 섞어 놓는 일터 */
  works: ['well', 'granary', 'storehouse', 'hunting_lodge', 'lumber_camp', 'clay_pit'],
  /** 놓아 보는 간격과 가장 먼 거리 (m) */
  gap: 6, spread: 420,
  /** 바둑판 길: 줄 간격 · 한 토막 길이 (m) */
  road: { step: 44, piece: 44 },
  warmSec: 4, measureSec: 10,
};
