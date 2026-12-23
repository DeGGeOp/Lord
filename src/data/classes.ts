/**
 * 신분 (구조만 — 누가 어떤 신분인지 정하는 규칙은 아직 없다).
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
  { id: 'unassigned', name: '백성', desc: '신분이 아직 정해지지 않은 백성 (신분 구분은 나중에)' },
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
export function classMatch(rule: string | undefined, cls: ClassId): boolean {
  if (!rule) return true;
  if (rule === cls) return true;
  return CLASS_GROUPS[rule]?.includes(cls) ?? false;
}
