import type { ClassId } from './classes';

/**
 * 관직 (systems/OfficeSystem) — 노동 자리와 따로 있는 '자리'. 한 사람은 관직 하나만.
 * - building: 이 자리가 있는 건물 (완공된 그 건물마다 slots개 — 수정자 office.<id>.slots 로 늘린다)
 * - classes: 자격 신분 (가구 신분). 잡직(향리·의원·역관·산원)은 중인만 — 양반·상민·천민은 못 한다
 * - exam: 잡과 합격자만 (생도는 아님)
 * - work: 낮에 그 건물 대청에 앉아 일하는 시간 (하루 비율) · 동작
 * - effects: 자리마다 더해지는 효과 (사람 하나 = 1 × 중인 관직 효율 × 수정자 office.<id>.power)
 *     taxLeak: 세금 새는 몫 줄이기 (비율, 이 값 × 사람) — 세금이 이만큼 덜 샌다
 *     taxSpeed: 세금이 창고로 가는 빠르기 배율 더하기
 *     immigration: 이주 가구 배율 더하기 (호적 정리)
 *     store: 관아 임시 창고 용량 더하기 (단위)
 *     records: 가구 패널에 자세한 호적 (있으면 켠다)
 *     study: (생도) 하루 학업 — 서당보다 느리다
 * - ready: false면 '준비 중' (자리 없음 · 이름과 설명만)
 */
export interface OfficeEffects {
  taxLeak?: number;
  taxSpeed?: number;
  immigration?: number;
  store?: number;
  records?: boolean;
  study?: number;
}
export interface OfficeDef {
  id: string;
  name: string;
  desc: string;
  building: string;
  slots: number;
  classes: ClassId[];
  exam?: boolean;
  sex?: 'm' | 'f';
  work: { from: number; to: number; actions: string[] };
  effects: OfficeEffects;
  ready: boolean;
}

export const OFFICES: OfficeDef[] = [
  {
    id: 'hyangri', name: '향리', desc: '고을의 세금·호적·창고 장부를 맡는 아전 (중인)', building: 'gwana', slots: 2,
    classes: ['jungin'], exam: false, sex: 'm', work: { from: 0.33, to: 0.68, actions: ['write', 'read', 'write', 'look'] },
    effects: { taxLeak: 0.04, taxSpeed: 0.15, immigration: 0.1, store: 40, records: true }, ready: true,
  },
  {
    id: 'saengdo', name: '생도', desc: '관아에서 일을 배우며 공부하는 견습 — 학업이 쌓이면 잡과를 볼 수 있다', building: 'gwana', slots: 2,
    classes: ['jungin', 'sangmin'], sex: 'm', work: { from: 0.35, to: 0.62, actions: ['read', 'write', 'read'] },
    effects: { study: 0.5 }, ready: true,
  },
  { id: 'uiwon', name: '의원', desc: '약을 짓고 병을 고친다 (중인 잡직)', building: 'gwana', slots: 1, classes: ['jungin'], exam: true, sex: 'm', work: { from: 0.33, to: 0.68, actions: ['read'] }, effects: {}, ready: false },
  { id: 'yeokgwan', name: '역관', desc: '이웃 나라 말을 옮긴다 (중인 잡직)', building: 'gwana', slots: 1, classes: ['jungin'], exam: true, sex: 'm', work: { from: 0.33, to: 0.68, actions: ['read'] }, effects: {}, ready: false },
  { id: 'sanwon', name: '산원', desc: '셈과 측량을 맡는다 (중인 잡직)', building: 'gwana', slots: 1, classes: ['jungin'], exam: true, sex: 'm', work: { from: 0.33, to: 0.68, actions: ['write'] }, effects: {}, ready: false },
];

export const officeDef = (id: string | undefined) => OFFICES.find((o) => o.id === id);

/** 세금이 새는 기본 몫 (향리가 없을 때) — 자작지 세금이 관아 창고로 가는 동안 이만큼 사라진다 */
export const TAX_LEAK = { base: 0.12, min: 0 };

/**
 * 정해진 이주 (systems/OfficeSystem): 게임 시작(또는 이 패치 전 세이브를 불러온 때)에서 afterDays 지나 한 번.
 * - near: 이 건물 곁 움막 (없으면 시작 움막 자리 근처)
 * - cls: 가구 신분 · kids: 아이 수 · office: 남편을 이 관직에 자동으로
 */
export interface ImmigrationDef {
  id: string;
  name: string;
  afterDays: number;
  near: string;
  cls: ClassId;
  kids: number;
  office?: string;
  notice: string;
}
export const IMMIGRATION: ImmigrationDef[] = [
  { id: 'hyangri_family', name: '향리 가문', afterDays: 3, near: 'gwana', cls: 'jungin', kids: 1, office: 'hyangri', notice: '관아 일을 볼 향리 가문이 마을에 왔습니다' },
];
