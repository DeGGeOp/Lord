import { Registry } from '../core/Registry';
import type { AppearanceDef, Sex } from '../data/appearance/types';
import { POPULATION } from '../data/population';
import type { UnitStateData } from '../entities/Unit';

/** 새 사람의 성별·나이·외형 시드 (이주 = 일꾼 나이, 출생 = 0살, child = 처음 들인 아이) */
export function newPerson(kind: 'migrant' | 'birth' | 'child', rand: () => number = Math.random): { sex: Sex; age: number; seed: number } {
  const P = POPULATION;
  const range = kind === 'migrant' ? P.migrantAge : kind === 'child' ? P.childAge : [P.newbornAge, P.newbornAge];
  return {
    sex: rand() < P.maleRatio ? 'm' : 'f',
    age: range[0] + rand() * (range[1] - range[0]),
    seed: (rand() * 1e9) | 0,
  };
}

/** 성별·나이가 없던 예전 일꾼 데이터 → 기본값 */
export function personDefaults(u: UnitStateData) {
  u.sex ??= u.id % 3 === 0 ? 'f' : 'm';
  u.age ??= u.role === 'child' ? 8 : 30;
  u.seed ??= u.id * 977;
}

export const isChild = (u: UnitStateData) => (u.age ?? 30) < POPULATION.adultAge;

/** 나이·성별에 맞는 외형 — 어린이가 자라면 성인 외형으로 바뀐다 */
export function lookOf(u: UnitStateData): AppearanceDef {
  const L = POPULATION.looks;
  // 병사 (포졸 등): 병종 외형 파일 (data/appearance/<병종>.ts) — 없으면 일반 외형
  if (u.unitType) { const a = Registry.appearanceMaybe(u.unitType); if (a) return a; }
  return Registry.appearance(isChild(u) ? L.child[u.sex ?? 'm'] : L.adult[u.sex ?? 'm']);
}
