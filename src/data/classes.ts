/**
 * 신분. 규칙은 아래 CLASS_RULES (systems/ClassSystem).
 * 가구의 class 값이 이 id 중 하나. 지금 있는 일반 백성 가구는 'unassigned'(아직 정해지지 않음), 양반가 부지에 이주한 가구만 'gentry'.
 * 묶음(groups): 양반·중인·상민 = 양인. 징집·수강 자격(data/military·buildings attendance)이 신분이나 묶음을 쓴다.
 */
export type ClassId = 'gentry' | 'jungin' | 'sangmin' | 'cheonmin' | 'unassigned';

export interface ClassDef { id: ClassId; name: string; desc: string }

export const CLASSES: ClassDef[] = [
  { id: 'gentry', name: '양반', desc: '글을 읽고 벼슬길에 나가는 신분' },
  { id: 'jungin', name: '중인', desc: '의술·통역·셈 같은 기술을 맡는 신분' },
  { id: 'sangmin', name: '상민', desc: '농사·장사·수공을 하는 백성' },
  { id: 'cheonmin', name: '천민', desc: '노비와 천한 일을 하는 사람' },
  { id: 'unassigned', name: '백성', desc: '신분이 정해지지 않은 백성 (예전 세이브 — 불러오면 천민)' },
];

/** 신분 묶음 */
export const CLASS_GROUPS: Record<string, ClassId[]> = {
  /** 양인: 양반·중인·상민 */
  yangin: ['gentry', 'jungin', 'sangmin'],
};

export const className = (id: string | undefined) => CLASSES.find((c) => c.id === (id ?? 'unassigned'))?.name ?? '백성';

/** 저장된 값 → 신분 (없거나 모르면 unassigned) */
export function classOf(v: unknown): ClassId {
  return CLASSES.some((c) => c.id === v) ? (v as ClassId) : 'unassigned';
}

/** 조건의 class 칸이 이 신분과 맞는가 (신분 id 또는 묶음 id) */
export function classMatch(rule: string | string[] | undefined, cls: ClassId): boolean {
  if (!rule) return true;
  if (Array.isArray(rule)) return rule.some((r) => classMatch(r, cls));
  if (rule === cls) return true;
  return CLASS_GROUPS[rule]?.includes(cls) ?? false;
}

// ─────────────────────────────────────────────────────────────
// 신분 규칙 (systems/ClassSystem). 가구 단위 — 가구 구성원 모두 같은 신분.
// 일반 백성 가구는 천민으로 시작하고, 조건을 갖추면 상민으로 오른다.
// ─────────────────────────────────────────────────────────────

/** 부지 안에 있어야 하는 부속 건물 조건 — any 중 하나라도 완공되어 있으면 만족 (data/plotAddons id) */
export interface AddonNeed { id: string; label: string; any: string[] }

export interface ClassRise {
  /** 판정을 켜는가 (중인은 이번에 자리만) */
  enabled: boolean;
  /** 이 신분에서 오른다 */
  from: ClassId[];
  /** 자작지 최소 넓이 (㎡, 논·밭 합) */
  minLand: number;
  /** 부지 안 부속 건물 */
  addons: AddonNeed[];
  /** (중인 초안) 전문직 종사 날수 · 사랑방 딸린 별채 */
  professionDays?: number;
  professions?: string[];
  needsSarang?: boolean;
  /** 조건을 모두 만족한 채 이 날수가 지나면 오른다 */
  promoteDays: number;
  /** 조건을 잃은 뒤 회복을 기다려 주는 날수 (지나면 from[0]으로 내려간다) */
  graceDays: number;
}

/** 신분별 효과 (수정자로도 바꿀 수 있다 — class.<id>.<항목>) */
export interface ClassEffect {
  /** 자작지를 가질 수 있는가 (없으면 나눠 주기 목록에서 경고만 — 받으면 상민 조건에 쓰인다) */
  ownsLand: boolean;
  /** 만족도: 모자람을 느끼는 정도 (1 = 그대로, 낮을수록 기준이 낮아 덜 서운해한다) */
  expectation: number;
  /** 만족도 더하기 */
  satisfaction: number;
  /** 출산율 배율 */
  birth: number;
  /** 수확 세율 (자작지 수확 중 나라 몫 — 수정자 tax.harvest) */
  tax: number;
  /** 표식 색 (가구 패널·오버레이) */
  color: number;
}

export const CLASS_RULES = {
  /** 판정 간격 (날) */
  checkDays: 1,
  /** 새 가구(태어남·이주)의 신분: 양반가 부지면 양반, 아니면 이것 */
  commonerStart: 'cheonmin' as ClassId,
  /** 예전 세이브의 unassigned → 이 신분 */
  legacyUnassigned: 'cheonmin' as ClassId,
  rise: {
    sangmin: {
      enabled: true,
      from: ['cheonmin', 'unassigned'],
      minLand: 200,
      addons: [
        // 헛간도 곳간 대신 인정 (끄려면 any에서 'heotgan'을 뺀다)
        { id: 'store', label: '곳간 또는 헛간', any: ['gotgan', 'gotgan_giwa', 'heotgan'] },
        { id: 'jang', label: '장독대', any: ['jangdokdae'] },
      ],
      promoteDays: 3,
      graceDays: 10,
    },
    // 중인은 땅·부속 건물로 오르지 않는다 — 잡과 합격(또는 규칙 '수료 즉시')으로만 (systems/ExamSystem · data/education)
    } as Partial<Record<ClassId, ClassRise>>,
  effects: {
    gentry:     { ownsLand: true,  expectation: 1.1, satisfaction: 0,    birth: 1,    tax: 0.1, color: 0x8a5cc0 },
    jungin:     { ownsLand: true,  expectation: 1.1, satisfaction: 0.1,  birth: 1.05, tax: 0.1, color: 0x3f7fb0 },
    sangmin:    { ownsLand: true,  expectation: 1,   satisfaction: 0.05, birth: 1.1,  tax: 0.1, color: 0x4f9a52 },
    cheonmin:   { ownsLand: false, expectation: 0.8, satisfaction: 0,    birth: 1,    tax: 0,   color: 0x8c7a62 },
    unassigned: { ownsLand: false, expectation: 0.8, satisfaction: 0,    birth: 1,    tax: 0,   color: 0x8c7a62 },
  } as Record<ClassId, ClassEffect>,
  /** 대물림 신분: 이 신분 가구에서 분가한 가구는 같은 신분 (태어난 아이는 원래 같은 가구라 그대로) */
  hereditary: ['gentry', 'jungin'] as ClassId[],
  /** 중인: 관직 효율 배율 (관직 효과 × 이것 — 수정자 class.jungin.officePower) · 강등 없음 */
  jungin: {
    officePower: 1.2,
    /** 유지 조건 자리 (지금은 없음 — 비어 있으면 내려가지 않는다) */
    keep: [] as string[],
    /** 다른 길 (이름·설명만 — 아직 판정 없음) */
    paths: [
      { id: 'seoeol', name: '서얼', desc: '양반 아버지와 첩 사이에서 난 자식 — 양반이 되지 못하고 중인에 가깝게 산다', ready: false },
      { id: 'napsok', name: '납속', desc: '나라에 곡식을 바치고 공명첩을 받아 신분을 올린다 (발전표 납속책)', ready: false },
    ],
  },
  /** 자작지를 회수당한 가구: 만족도 −amount, days 동안 (서서히 돌아온다) */
  revoke: { amount: 0.3, days: 12 },
};

export const classEffect = (id: ClassId | undefined) => CLASS_RULES.effects[id ?? 'unassigned'] ?? CLASS_RULES.effects.unassigned;
