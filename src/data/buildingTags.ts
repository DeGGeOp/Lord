import type { BuildingDef } from './buildings/types';

/**
 * 건설 메뉴 갈래. 건물 정의의 tags 중 이 목록에 있는 첫 태그로 정한다 (없으면 역할로 정한다).
 * 새 갈래는 여기에 한 줄 더하고, 건물 정의 tags에 그 id를 적으면 메뉴에 저절로 들어간다.
 * 부지·성벽처럼 건물이 아닌 것은 data/pickMenu의 항목이 같은 갈래에 들어온다.
 * menu: 어느 둥근 단추의 창인가 · icon: ui/icons의 그림
 */
export interface TagDef { id: string; name: string; menu: 'road' | 'build' | 'map'; icon: string }

export const BUILDING_TAGS: TagDef[] = [
  { id: 'housing', name: '거주', menu: 'build', icon: 'c_housing' },
  { id: 'farming', name: '농사', menu: 'build', icon: 'c_farming' },
  { id: 'production', name: '생산', menu: 'build', icon: 'c_production' },
  { id: 'storage', name: '저장', menu: 'build', icon: 'c_storage' },
  { id: 'public', name: '행정', menu: 'build', icon: 'c_public' },
  { id: 'military', name: '군사', menu: 'build', icon: 'c_military' },
  { id: 'roads', name: '도로', menu: 'road', icon: 'c_roads' },
  { id: 'bridges', name: '다리와 나루', menu: 'road', icon: 'c_bridges' },
  { id: 'korea', name: '팔도 지도', menu: 'map', icon: 'c_korea' },
  { id: 'view', name: '보기', menu: 'map', icon: 'c_view' },
];

/** 역할이나 좁은 태그로 정하는 갈래 */
const ROLE_TAG: Record<string, string> = {
  housing: 'housing', hq: 'public', production: 'production', gather: 'production', storage: 'storage', well: 'public', ferry: 'bridges', military: 'military', education: 'public',
};

export function menuTag(def: BuildingDef): TagDef {
  const tag = (id?: string) => BUILDING_TAGS.find((d) => d.id === id);
  for (const t of def.tags ?? []) { const d = tag(t) ?? tag(ROLE_TAG[t]); if (d) return d; }
  return tag(ROLE_TAG[def.role.type]) ?? tag('public')!;
}

/** 갈래 안에서 먼저 나오는 차례. 여기에 없는 새 건물은 그 뒤에 붙는다 */
export const MENU_ORDER = ['choga_house', 'anchae', 'sarangchae', 'lumber_camp', 'quarry', 'clay_pit', 'hunting_lodge', 'fishing_hut', 'mine', 'storehouse', 'granary', 'well', 'seodang', 'yeonmujang', 'ferry', 'ferry_large'];

export const hasTag = (def: BuildingDef, tag: string) => !!def.tags?.includes(tag);
/** 건설 메뉴에 나오는 건물인가 (부속 건물·장식과 관아는 부지 창이나 시작할 때만) */
export const inMenu = (d: BuildingDef) => d.buildable && !d.annexOf && !hasTag(d, 'addon') && d.role.type !== 'hq';
