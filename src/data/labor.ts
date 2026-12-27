import type { Sex } from './appearance/types';

/**
 * 노동 자격. 누가 어떤 일을 할 수 있는지는 모두 여기서 정한다 (코드에 성별·나이 조건을 쓰지 않는다).
 *
 * 판정: 사람의 (나이대, 성별)이 who 중 하나와 맞으면 기본 효율 1, 아니면 0.
 *  그 값을 세력·정책 수정자 `labor.<종류>.<나이대>.<성별>` 에 통과시킨다 (FactionController.apply, '*' 와일드카드 가능).
 *  결과가 minEfficiency보다 크면 그 일을 할 수 있고, 값은 일하는 속도 배율이 된다.
 *  예) 부녀자 농사 효율 +10%  → { key: 'labor.farming.adult.f', op: 'mul', value: 1.1 }
 *      아이 노동 금지         → { key: 'labor.*.child.*', op: 'mul', value: 0 }
 *      여자도 벌목·채석        → { key: 'labor.heavy.adult.f', op: 'add', value: 1 }
 */
export type LaborKind = 'heavy' | 'farming' | 'light_craft' | 'build_heavy' | 'build_light' | 'haul' | 'fetch_water' | 'dig' | 'hunt' | 'fish' | 'mining' | 'row';
export type AgeGroup = 'child' | 'adult';

/** 자격 조건 한 줄: 빈 칸은 '아무나' */
export interface LaborRule { age?: AgeGroup; sex?: Sex }

export interface LaborKindDef {
  name: string;
  /** 디버그 아이콘 (백성 갤러리 머리 위) */
  icon: string;
  who: LaborRule[];
  /** 맡길 사람이 없을 때 패널에 띄우는 까닭 */
  short: string;
}

/** 건설 노동 규칙 (설정 → 게임 규칙, 세이브에 저장) */
export type BuildLaborRule = 'staged' | 'menOnly' | 'all';

export const LABOR = {
  kinds: {
    heavy:       { name: '힘쓰는 일',    icon: '힘', who: [{ age: 'adult', sex: 'm' }], short: '일할 수 있는 성인 남자가 부족합니다' },
    farming:     { name: '농사',        icon: '농', who: [{ age: 'adult' }, { age: 'child', sex: 'm' }], short: '농사지을 사람(성인·남자아이)이 부족합니다' },
    light_craft: { name: '가벼운 수공',   icon: '공', who: [{}], short: '일손이 부족합니다' },
    build_heavy: { name: '무거운 건설',   icon: '건', who: [{ age: 'adult', sex: 'm' }], short: '이 단계를 할 성인 남자가 없습니다' },
    build_light: { name: '가벼운 건설',   icon: '일', who: [{ age: 'adult' }], short: '이 단계를 할 성인이 없습니다' },
    // 흙 파기: 성인 남녀 (힘쓰는 일보다 가볍다 — 남자는 바지게, 여자는 삼태기)
    dig:         { name: '흙 파기',     icon: '파', who: [{ age: 'adult' }], short: '흙을 팔 성인이 없습니다' },
    // 사냥: 성인 남자 (활을 쏘고 짐승을 지고 온다)
    hunt:        { name: '사냥',        icon: '냥', who: [{ age: 'adult', sex: 'm' }], short: '사냥할 성인 남자가 없습니다' },
    fish:        { name: '낚시',        icon: '낚', who: [{ age: 'adult', sex: 'm' }, { age: 'adult', sex: 'f' }], short: '낚시할 성인이 없습니다' },
    // 채광: 성인 남자 (곡괭이로 갱도 벽을 깨고 바지게로 광석을 져 나온다)
    mining:      { name: '채광',        icon: '광', who: [{ age: 'adult', sex: 'm' }], short: '광석을 캘 성인 남자가 없습니다' },
    // 노 젓기: 성인 남자 (나루의 사공 — 밤에도 손님이 부르면 건넨다)
    row:         { name: '노 젓기',     icon: '노', who: [{ age: 'adult', sex: 'm' }], short: '사공을 할 성인 남자가 없습니다' },
    haul:        { name: '나르기',      icon: '운', who: [{ age: 'adult' }], short: '일할 수 있는 성인이 부족합니다' },
    // 물 긷기: who 순서가 곧 우선순위 (성인 여자 → 아이 → 성인 남자). 일하러 배정된 사람은 쉬는 동안만 (systems/WaterSystem)
    fetch_water: { name: '물 긷기',     icon: '물', who: [{ age: 'adult', sex: 'f' }, { age: 'child' }, { age: 'adult', sex: 'm' }], short: '물 길을 사람이 없습니다' },
  } as Record<LaborKind, LaborKindDef>,
  /** 이 값을 넘어야 그 일을 할 수 있다 (수정자 결과) */
  minEfficiency: 1e-3,
  /** 자동 배정: 한 가구에서 동시에 일터로 내보낼 수 있는 최대 비율 (가구원 수 × 비율, 내림, 최소 1) */
  perHouseholdMax: 0.7,
  /** 가구 상한 때문에 못 채울 때 */
  shortHousehold: '가구마다 내보낼 수 있는 일손을 다 내보냈습니다',
  /** 자동 배정·해제를 확인하는 간격 (초) */
  assignInterval: 0.5,
  /** 일터(건물·부지 가운데)에서 이 거리 안에 들면 '도착' (머리 아이콘이 다 찬다) */
  arriveDist: 14,

  /** 건설 현장 */
  build: {
    /** 새 현장의 기본 투입 인원 */
    defaultCrew: 3,
    maxCrew: 10,
    /** 현장 인원 후보: 이 종류 중 하나라도 할 수 있으면 (자격이 안 되는 단계에서는 나른다) */
    assignKinds: ['haul', 'build_light', 'build_heavy'] as LaborKind[],
    /** 자동 배정 때 지금 단계를 할 수 있는 사람을 먼저 */
    preferStage: true,
    /** 일꾼 1명의 초당 노동량 (× 자격 효율) */
    workRate: 1,
    /** 운반 1번에 나르는 자재량 */
    carryAmt: 2.5,
    /** 모두 단계 일을 할 수 있어 운반 일꾼이 없을 때, 자재가 모자라면 자재를 나르는 비율 */
    selfHaul: 0.35,
    /** 일꾼이 가끔 직접 자재를 가지러 가는 확률 (새 자리를 고를 때마다, 나르는 사람이 없으면 3배) */
    workerFetch: 0.12,
    /** 자재 자동 공급(개발자 도구)일 때 자재를 받는 곳: 현장 입구 앞 이 거리 (m) */
    supplyDist: 9,
    /** 규칙별 단계 노동 (staged = 단계 데이터 data/stages의 labor를 따른다) */
    rules: {
      staged:  { name: '단계별 구분', desc: '기단·기둥·뼈대·서까래는 성인 남자, 터 닦기·벽·지붕은 성인 남녀' },
      menOnly: { name: '성인 남자만', desc: '모든 단계를 성인 남자만 한다 (여자는 자재를 나른다)', stage: 'build_heavy' as LaborKind },
      all:     { name: '성인 남녀 모두', desc: '모든 단계를 성인 남녀가 함께 한다', stage: 'build_light' as LaborKind },
    } as Record<BuildLaborRule, { name: string; desc: string; stage?: LaborKind }>,
    defaultRule: 'staged' as BuildLaborRule,
  },

  /** 논·밭 */
  farm: {
    /** 일꾼 1명당 넓이 (㎡) — 최대 인원 = 넓이 / 이 값 (최소 1) */
    areaPer: 80,
    maxWorkers: 8,
    /** 한 자리에서 괭이질하는 시간 범위 (초) */
    workTime: [4, 9] as [number, number],
    /** 가끔 허리 펴고 쉬는 확률·시간 */
    restChance: 0.2,
    restTime: [2, 4] as [number, number],
  },


  /** 개척 가구: 가구가 하나도 없을 때, 짓고 있는 집이 선 민가 부지에 들어와 천막살이를 하며 집을 짓는다 */
  founders: {
    members: [
      { sex: 'm', age: [26, 34], role: 'head' },
      { sex: 'f', age: [23, 30], role: 'wife' },
      { sex: 'm', age: [18, 24] },
      { sex: 'f', age: [17, 22] },
      { sex: 'm', age: [9, 12], child: true },
      { sex: 'f', age: [6, 10], child: true },
    ] as { sex: Sex; age: [number, number]; role?: 'head' | 'wife'; child?: boolean }[],
  },
};

/** 건설 규칙 값 읽기 (예전 세이브·모르는 값 → 기본) */
export function buildRuleOf(v: unknown): BuildLaborRule {
  return v === 'staged' || v === 'menOnly' || v === 'all' ? v : LABOR.build.defaultRule;
}
