/**
 * 병종 능력치. 새 병종 = 여기 한 덩이 + data/appearance/<병종>.ts 외형 파일 하나.
 * 값은 모두 수정자 unit.<능력치> · unit.<병종>.<능력치>를 거친다 (systems/MilitarySystem.stat).
 */
export interface UnitDef {
  id: string;
  name: string;
  /** 외형 id (data/appearance) */
  look: string;
  /** 부대 깃발 아이콘 글자 */
  icon: string;
  attack: number;
  defense: number;
  /** 사기 (0~이 값) */
  morale: number;
  hp: number;
  /** 걷는 속도 배율 (일반 걸음 = 1) */
  speed: number;
  /** 무기 길이 = 닿는 거리 (m) */
  reach: number;
  /** 부대 최대 인원 */
  squadMax: number;
  /** 들고 다니는 무기 (data/weapons id) — 여럿이면 사람마다 시드로 고른다 */
  weapons: string[];
}

export const UNITS: Record<string, UnitDef> = {
  /** 도적: 몽둥이 · 약하고 사기가 낮다 (data/ai/bandits) */
  dojeok: { id: 'dojeok', name: '도적', look: 'dojeok', icon: '도', attack: 5, defense: 2, morale: 40, hp: 80, speed: 1.05, reach: 1.6, squadMax: 20, weapons: ['club', 'club', 'nat'] },
  podol: { id: 'podol', name: '포졸', look: 'podol', icon: '포', attack: 6, defense: 4, morale: 60, hp: 100, speed: 1, reach: 2.6, squadMax: 20, weapons: ['dangpa'] },
  /** 왜구: 바다로 와서 노략질하는 무리 — 긴 칼(왜검)과 창 */
  waegu: { id: 'waegu', name: '왜구', look: 'waegu', icon: '왜', attack: 7, defense: 3, morale: 55, hp: 95, speed: 1.05, reach: 2.0, squadMax: 20, weapons: ['waegeom', 'waegeom', 'chang'] },
  /** 왜구 활잡이: 멀리서 쏜다 (닿는 거리 = 활 사거리) */
  waeguGung: { id: 'waeguGung', name: '왜구 활잡이', look: 'waegu', icon: '궁', attack: 5, defense: 2, morale: 45, hp: 80, speed: 1.05, reach: 14, squadMax: 12, weapons: ['yumi'] },
};

export const unitDef = (id: string) => UNITS[id] ?? UNITS.podol;

/** 이 사람의 무기 (병종 무기 가운데 시드로) */
export const weaponIdOf = (unitType: string, seed: number) => {
  const w = unitDef(unitType).weapons;
  return w[Math.abs(Math.floor(seed)) % w.length];
};
