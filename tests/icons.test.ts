import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Registry } from '../src/core/Registry';
import { RESOURCES } from '../src/data/resources';
import { hasIcon, ICONS, SEASON_ART } from '../src/ui/icons';

describe('그림', () => {
  it('자원마다 그림이 있다', () => { expect(RESOURCES.filter((r) => !hasIcon(r.id)).map((r) => r.id)).toEqual([]); expect(SEASON_ART).toHaveLength(4); });
  it('건물마다 카드 그림이 있다 (없으면 npm run cards)', () => { expect(Registry.buildings().filter((d) => !existsSync(join(__dirname, '../src/ui/cards', `${d.id}.webp`))).map((d) => d.id)).toEqual([]); });
  it('밖에서 가져온 그림이나 글자가 없다', () => { for (const s of [...Object.values(ICONS), ...SEASON_ART]) expect(/<image|<text|href|NaN|undefined/.test(s)).toBe(false); });
});
