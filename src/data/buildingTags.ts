import type { BuildingDef } from './buildings/types';

/**
 * 건설 메뉴 분류. 건물 정의의 tags 중 이 목록에 있는 첫 태그로 분류한다 (없으면 역할로 정한다).
 * 새 분류는 여기에 한 줄 더하고, 건물 정의 tags에 그 id를 적으면 메뉴에 묶인다.
 */
export interface TagDef { id: string; name: string; order: number }

export const BUILDING_TAGS: TagDef[] = [
  { id: 'housing', name: '살림집', order: 0 },
  { id: 'production', name: '생산', order: 1 },
  { id: 'storage', name: '저장', order: 2 },
  { id: 'public', name: '마을 시설', order: 3 },
  { id: 'education', name: '교육', order: 4 },
  { id: 'military', name: '군사', order: 5 },
];

/** 역할로 정하는 기본 분류 (tags가 없을 때) */
const ROLE_TAG: Record<string, string> = {
  housing: 'housing', hq: 'public', production: 'production', gather: 'production', storage: 'storage', well: 'public', ferry: 'public', military: 'military',
};

export function menuTag(def: BuildingDef): TagDef {
  const id = def.tags?.find((t) => BUILDING_TAGS.some((d) => d.id === t)) ?? ROLE_TAG[def.role.type] ?? 'public';
  return BUILDING_TAGS.find((d) => d.id === id) ?? BUILDING_TAGS[3];
}

export const hasTag = (def: BuildingDef, tag: string) => !!def.tags?.includes(tag);
