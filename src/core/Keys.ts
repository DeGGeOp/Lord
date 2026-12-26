import { KEYS, type KeyDef, type KeyId } from '../data/keys';
import { settings } from './Settings';

const DEFS = new Map<string, KeyDef>(KEYS.map((k) => [k.id, k]));
const codeOf = (id: KeyId) => settings.keys[id] ?? DEFS.get(id)!.code;

/** 이 글쇠가 그 일을 하는 글쇠인가 (Ctrl까지 맞아야 한다) */
export function isKey(e: KeyboardEvent, id: KeyId): boolean {
  const d = DEFS.get(id)!;
  return (e.ctrlKey || e.metaKey) === !!d.ctrl && (e.code === codeOf(id) || !!d.alt?.includes(e.code));
}
/** 눌려 있는 글쇠 모음에 그 일이 있는가 (카메라) */
export function held(down: ReadonlySet<string>, id: KeyId): boolean {
  return down.has(codeOf(id)) || !!DEFS.get(id)!.alt?.some((c) => down.has(c));
}
const NAMES: Record<string, string> = {
  Space: '스페이스', Escape: 'Esc', Enter: 'Enter', Backspace: '지우기', Tab: 'Tab', PageUp: 'PgUp', PageDown: 'PgDn',
};
/** 화면에 보일 글쇠 이름 */
export function keyName(id: KeyId): string {
  const c = codeOf(id);
  return (DEFS.get(id)!.ctrl ? 'Ctrl+' : '') + (NAMES[c] ?? c.replace(/^(Key|Digit)/, ''));
}
/** 갈래별 목록 (조작법 창·설정) */
export function keyGroups(): { name: string; keys: KeyDef[] }[] {
  const m = new Map<string, KeyDef[]>();
  for (const k of KEYS) { const l = m.get(k.group) ?? []; l.push(k); m.set(k.group, l); }
  return [...m].map(([name, keys]) => ({ name, keys }));
}
