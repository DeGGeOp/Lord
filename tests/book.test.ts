import { describe, expect, it } from 'vitest';
import { Registry } from '../src/core/Registry';
import { BOOK_TABS, bookEntries, findEntries } from '../src/data/book';
import { LABOR } from '../src/data/labor';
import { RESOURCES } from '../src/data/resources';
import { hasIcon } from '../src/ui/icons';

const list = bookEntries(Registry.buildings()), names = (q: string) => findEntries(list, q).map((e) => e.name);
describe('사전', () => {
  it('건물·자원·일이 빠짐없이 들어 있고 id가 겹치지 않는다', () => {
    const ids = new Set(list.map((e) => e.id));
    expect(ids.size).toBe(list.length);
    expect(Registry.buildings().filter((d) => d.role.type !== 'den' && !ids.has(`building:${d.id}`)).map((d) => d.id)).toEqual([]);
    expect(RESOURCES.filter((r) => !ids.has(`resource:${r.id}`))).toEqual([]);
    expect(Object.keys(LABOR.kinds).filter((k) => !ids.has(`job:${k}`))).toEqual([]);
    expect(BOOK_TABS.filter((t) => !list.some((e) => e.tab === t.id))).toEqual([]);
  });
  it('링크는 있는 항목으로, 그림은 있는 그림으로', () => {
    const ids = new Set(list.map((e) => e.id));
    expect(list.flatMap((e) => (e.links ?? []).flatMap((l) => l.ids)).filter((x) => !ids.has(x))).toEqual([]);
    expect(list.filter((e) => !hasIcon(e.icon)).map((e) => e.id)).toEqual([]);
  });
  it('글에 빈 값이 없다', () => { expect(list.filter((e) => /undefined|NaN|null/.test(JSON.stringify([e.text, e.rows, e.keys ?? []]))).map((e) => e.id)).toEqual([]); });
  it('찾기: 이름 먼저, 치는 도중의 글자도 맞는다', () => {
    expect(names('채석장')[0]).toBe('채석장'); expect(names('채ㅅ')[0]).toBe('채석장'); expect(names('채서')[0]).toBe('채석장'); expect(names('볏짚')[0]).toBe('볏짚'); expect(names('없는말')).toEqual([]); expect(names(' ')).toEqual([]);
  });
});
