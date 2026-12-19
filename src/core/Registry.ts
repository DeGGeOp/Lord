import type { BuildingDef } from '../data/buildings/types';

/**
 * 데이터 레지스트리. data/ 폴더의 정의 파일을 빌드 시점에 자동으로 모은다.
 * → 새 건물은 data/buildings/에 파일 하나만 추가하면 된다.
 */
const buildingModules = import.meta.glob<{ default: BuildingDef }>(
  '../data/buildings/*.ts',
  { eager: true },
);

const buildings = new Map<string, BuildingDef>();
for (const [path, mod] of Object.entries(buildingModules)) {
  if (path.endsWith('/types.ts') || !mod.default) continue;
  const def = mod.default;
  if (buildings.has(def.id)) console.warn(`[Registry] 건물 id 중복: ${def.id} (${path})`);
  buildings.set(def.id, def);
}

export const Registry = {
  building(id: string): BuildingDef {
    const d = buildings.get(id);
    if (!d) throw new Error(`알 수 없는 건물: ${id}`);
    return d;
  },
  buildings(): BuildingDef[] {
    return [...buildings.values()];
  },
};
