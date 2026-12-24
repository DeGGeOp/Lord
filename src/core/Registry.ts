import type { BuildingDef } from '../data/buildings/types';
import type { AppearanceDef } from '../data/appearance/types';

/**
 * 데이터 레지스트리. data/ 폴더의 정의 파일을 빌드 시점에 자동으로 모은다.
 * → 새 건물은 data/buildings/에 파일 하나만 추가하면 된다.
 */
const buildingModules = import.meta.glob<{ default: BuildingDef | BuildingDef[] }>(
  '../data/buildings/*.ts',
  { eager: true },
);

const buildings = new Map<string, BuildingDef>();
for (const [path, mod] of Object.entries(buildingModules)) {
  if (path.endsWith('/types.ts') || !mod.default) continue;
  // 파일 하나에 여러 건물 (부지 부속 건물 data/buildings/addons)
  for (const def of Array.isArray(mod.default) ? mod.default : [mod.default]) {
    if (buildings.has(def.id)) console.warn(`[Registry] 건물 id 중복: ${def.id} (${path})`);
    buildings.set(def.id, def);
  }
}

const appearanceModules = import.meta.glob<{ default: AppearanceDef[] }>(
  '../data/appearance/*.ts',
  { eager: true },
);
const appearances = new Map<string, AppearanceDef>();
for (const [path, mod] of Object.entries(appearanceModules)) {
  if (path.endsWith('/types.ts') || !mod.default) continue;
  for (const a of mod.default) {
    if (appearances.has(a.id)) console.warn(`[Registry] 외형 id 중복: ${a.id} (${path})`);
    appearances.set(a.id, a);
  }
}

export const Registry = {
  appearance(id: string): AppearanceDef {
    const a = appearances.get(id);
    if (!a) throw new Error(`알 수 없는 외형: ${id}`);
    return a;
  },
  appearanceMaybe(id: string): AppearanceDef | undefined {
    return appearances.get(id);
  },
  appearances(): AppearanceDef[] {
    return [...appearances.values()];
  },
  building(id: string): BuildingDef {
    const d = buildings.get(id);
    if (!d) throw new Error(`알 수 없는 건물: ${id}`);
    return d;
  },
  buildings(): BuildingDef[] {
    return [...buildings.values()];
  },
};
