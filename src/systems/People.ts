import { simRandom } from '../core/simRng';
import { COMBAT } from '../data/combat';
import { Registry } from '../core/Registry';
import type { AppearanceDef, Sex } from '../data/appearance/types';
import { POPULATION } from '../data/population';
import type { UnitStateData } from '../entities/Unit';

/** 새 사람의 성별·나이·외형 시드 (이주 = 일꾼 나이, 출생 = 0살, child = 처음 들인 아이) */
export function newPerson(kind: 'migrant' | 'birth' | 'child', rand: () => number = simRandom): { sex: Sex; age: number; seed: number } {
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
/** 세력 색 외형: 병종 외형의 허리띠·문양·상모를 세력 색으로 (data/combat colors) — id가 달라 색 캐시도 따로 */
const factionLooks = new Map<string, AppearanceDef>();
function factionLook(a: AppearanceDef, faction: string): AppearanceDef {
  const id = `${a.id}@${faction}`;
  let d = factionLooks.get(id);
  if (!d) {
    const c = COMBAT.colors[faction] ?? COMBAT.colors.enemy;
    d = { ...a, id, palette: { ...a.palette, sash: [c], emblem: [c], ribbon: [c], band: [0x2a2a2a] } };
    factionLooks.set(id, d);
  }
  return d;
}

export function lookOf(u: UnitStateData): AppearanceDef {
  const L = POPULATION.looks;
  // 병사 (포졸 등): 병종 외형 파일 (data/appearance/<병종>.ts) — 없으면 일반 외형
  // 세력 문양(emblem)이 있는 외형만 세력 색으로 다시 칠한다 (도적은 제 옷 그대로)
  if (u.unitType) { const a = Registry.appearanceMaybe(u.unitType); if (a) return u.faction && u.faction !== 'player' && a.extras?.includes('emblem') ? factionLook(a, u.faction) : a; }
  return Registry.appearance(isChild(u) ? L.child[u.sex ?? 'm'] : L.adult[u.sex ?? 'm']);
}
