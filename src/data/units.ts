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
  /** 들고 다니는 무기 (render 도구) */
  weapon: 'dangpa';
}

export const UNITS: Record<string, UnitDef> = {
  podol: { id: 'podol', name: '포졸', look: 'podol', icon: '포', attack: 6, defense: 4, morale: 60, hp: 100, speed: 1, reach: 2.6, squadMax: 20, weapon: 'dangpa' },
};

export const unitDef = (id: string) => UNITS[id] ?? UNITS.podol;
