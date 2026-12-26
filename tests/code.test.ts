import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixJosa } from '../src/core/josa';
import { KEYS, type KeyDef } from '../src/data/keys';

const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
const files = (d: string) => walk(d).map((f) => [f, readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')] as const);

describe('코드 규칙', () => {
  it('게임 규칙(systems·campaign·entities)은 Three.js와 화면 코드를 모른다', () => {
    const bad = [...files('src/systems'), ...files('src/campaign'), ...files('src/entities')].filter(([, s]) => /from ['"](three|\.\.\/(render|ui)\/)/.test(s)).map(([f]) => f);
    expect(bad).toEqual([]);
  });
  it('게임 규칙은 게임 난수만 쓴다', () => {
    const bad = [...files('src/systems'), ...files('src/campaign')].filter(([, s]) => s.includes('Math.random')).map(([f]) => f);
    expect(bad).toEqual([]);
  });
  it('조사를 받침에 맞게 고른다', () => {
    expect(fixJosa('<b>초가집</b>이(가) 돌을(를) 쌀(으)로 기와와(과) 관아은(는)')).toBe('<b>초가집</b>이 돌을 쌀로 기와와 관아는');
  });
  it('단축키가 겹치지 않고, 글쇠 이름은 표(data/keys)에만 있다', () => {
    const all = (KEYS as readonly KeyDef[]).flatMap((k) => [k.code, ...(k.alt ?? [])].map((c) => (k.ctrl ? 'Ctrl+' : '') + c));
    expect(all.filter((c, i) => all.indexOf(c) !== i)).toEqual([]);
    const bad = [...files('src/ui'), ...files('src/render')].filter(([, s]) => /\.code [!=]==/.test(s)).map(([f]) => f);
    expect(bad).toEqual([]);
  });
});
