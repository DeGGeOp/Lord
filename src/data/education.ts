import type { ClassId } from './classes';

/**
 * 교육·잡과 규칙 (systems/SchoolSystem · systems/ExamSystem). 서당 일과·학식 수치는 data/school.ts.
 *
 * 학업(u.study)은 '서당에 앉아 공부한 날' 단위다. 서당은 하루의 약 40%(SCHOOL.from~to) 동안 앉아 있으므로
 * 1년(120일) 개근 ≈ 48 (오가는 길·농번기 결석을 빼면 40쯤 — 수료 80 ≈ 2년). 훈장이 자리에 없으면 절반만 오르고, 수정자 school.study를 거친다 (서당 확충 +15%).
 */
export const EDUCATION = {
  /** 정원이 찼을 때 먼저 받는 신분 (앞일수록 먼저). 같은 신분 안에서는 먼저 등록한 아이가 남는다 */
  priority: ['gentry', 'jungin', 'sangmin'] as ClassId[],
  /** 훈장이 자리에 없을 때 학업 배율 */
  noTeacher: 0.5,

  /** 수업료: 계절마다 학생 한 명당 가구 곳간에서 (신분별 — 없으면 무료). 낸 곡식은 훈장 가구 곳간으로 */
  tuition: {
    resource: 'rice' as const,
    perSeason: { sangmin: 3 } as Partial<Record<ClassId, number>>,
  },

  /** 농번기 결석: 이 계절(0 봄 모내기 · 2 가을 수확)에 그 신분 아이가 하루 단위로 이 확률로 집 농사를 돕는다 */
  absence: {
    seasons: [0, 2],
    chance: { sangmin: 0.3 } as Partial<Record<ClassId, number>>,
    /** 농사 자격(data/labor farming)이 있는 아이만 */
    needsFarming: true,
  },

  /** 서당 수료 학업 (약 2년 개근) */
  graduate: 80,
};

/** 중인 승급 방식 (게임 규칙 — 세이브에 저장) */
export type JunginRule = 'exam' | 'graduate';
export const JUNGIN_RULES: Record<JunginRule, { name: string; desc: string }> = {
  exam: { name: '잡과', desc: '서당을 마친 성인 남자가 잡과에 붙으면 그 가구가 중인으로' },
  graduate: { name: '수료 즉시', desc: '서당을 마친 사람이 성인이 되면 바로 그 가구가 중인으로 (잡과 없이)' },
};

/**
 * 잡과 (기술직 과거): 관아에서 해마다 가을에 한 번. 성인 남자 · 상민 이상(양반은 응시하지 않음) · 서당 수료(또는 생도 학업 기준).
 * 합격 확률 = base + (학업 − 수료 기준) × perStudy (min~max), 수정자 exam.pass 배율 (천자문·실학).
 */
export const EXAM = {
  /** 열리는 날: 해마다 이 계절(2 = 가을)의 이 날 (0부터) */
  season: 2,
  day: 10,
  /** 몇 날 전에 알림 */
  noticeDays: 3,
  /** 응시하는 시각 (하루 비율): 이때 관아로 가서 마당에 줄지어 앉는다 */
  from: 0.35,
  to: 0.55,
  /** 응시 신분 */
  classes: ['sangmin', 'jungin'] as ClassId[],
  /** 성인 남자만 */
  sex: 'm' as const,
  /** 생도(관직 견습)가 서당 수료 대신 쓸 수 있는 학업 기준 */
  apprenticeStudy: 60,
  /** 합격 확률 */
  base: 0.5,
  perStudy: 0.01,
  min: 0.1,
  max: 0.9,
  /** 관아 마당 응시 자리: 줄 간격 (m) · 한 줄 사람 수 · 관아 정면에서 떨어진 거리 */
  seatGap: 1.3,
  perRow: 5,
  front: 5.5,
};
