// 한자 검사: src/ 아래 파일에 한자(CJK 통합 한자·확장 A·호환 한자)가 있으면 파일:줄과 함께 경고한다.
// 게임 화면에는 한글만 쓴다. 빌드는 멈추지 않는다 (경고 수만 알린다).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const EXT = /\.(ts|tsx|js|mjs|css|html|json)$/;
const hits = [];
function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (EXT.test(f)) readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (HAN.test(l)) hits.push(`${p}:${i + 1}: ${l.trim().slice(0, 100)}`); });
  }
}
walk('src');
for (const f of ['index.html']) readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (HAN.test(l)) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 100)}`); });
if (hits.length) {
  console.warn(`\x1b[33m[한자 검사] 경고 ${hits.length}건 — 화면 글자는 한글로\x1b[0m`);
  for (const h of hits) console.warn('  ' + h);
} else console.log('[한자 검사] 경고 0');
