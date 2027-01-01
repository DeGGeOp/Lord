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

/** 주소에 ?perf=1만 붙였을 때 세우는 판 (지도 1/50 · 호남) */
export const PERF_BOOT = { open: 50, region: 'honam', seed: 4242 };
/** 재는 배속 · [지금 마을 재기]의 길이(초) · 세는 한계(ms) */
export const PERF_RUN = { speeds: [1, 4, 8], hereSec: 10, slow: 33, jam: 100 };
/** 끊김 기록: 이보다 긴 장(ms)을 · 최근 몇 개 · 이보다 짧은 조각은 빼고 · 한 장에 적는 조각 수 */
export const FRAME_LOG = { over: 50, keep: 30, part: 1, top: 6 };
/** 끊김 기록에 적는 셈의 이름 */
export const SYSTEM_NAMES: Record<string, string> = {
  forest: '숲', pits: '채석장', colliders: '충돌체', movement: '걷기', construction: '공사', mines: '광산', debugCrew: '가상 인부', labor: '일꾼 배정',
  buildCrew: '공사 일꾼', gather: '채집', haul: '나르기', farm: '농사', cart: '소달구지', villager: '주민', walls: '담장', households: '가구', water: '물 긷기', food: '식사',
  collision: '부딪힘', ecology: '짐승', school: '서당', research: '발전표', military: '군사', combat: '전투', fort: '성벽', siege: '공성', wallTop: '성벽 위',
  earthworks: '흙일', bridges: '다리', bridgeWear: '다리 낡음', bridgeWar: '다리 전쟁', bridgeTraffic: '다리 통행', strand: '외딴 사람', ferry: '나루', swidden: '화전', alarm: '경보',
  bandits: '도적', waegu: '왜구', flood: '큰물', addons: '부속 건물', classes: '신분', land: '땅', upkeep: '수리', advice: '조언', exam: '잡과', office: '관직', tick: '틱 알림',
};
