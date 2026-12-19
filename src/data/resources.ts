/** 자원 정의. 새 자원은 여기에 한 줄 추가하면 HUD·저장 등에 자동 반영된다. */
export interface ResourceDef {
  id: string;
  name: string;
  /** 일꾼이 한 번에 나르는 양 */
  carry: number;
}

export const RESOURCES = [
  { id: 'wood',  name: '목재', carry: 2 },
  { id: 'stone', name: '석재', carry: 2 },
  { id: 'clay',  name: '흙',   carry: 3 },
  { id: 'straw', name: '볏짚', carry: 4 },
  { id: 'rice',  name: '쌀',   carry: 4 },
  { id: 'tile',  name: '기와', carry: 6 },
  { id: 'coin',  name: '엽전', carry: 10 },
] as const satisfies readonly ResourceDef[];

export type ResourceId = (typeof RESOURCES)[number]['id'];
