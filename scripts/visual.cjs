// 모양 시험: 무결성 검사 표(건물·사람·지형) + 기준 그림과 비교
// 사용: node scripts/visual.cjs [--url 주소] [--part buildings|people|land|sheets] [--update] [--out 폴더]
//   --update: 지금 모습을 새 기준(tests/shots)으로 (의도한 변경일 때만) · 다른 곳은 --out(기본 임시 폴더)에 빨갛게 표시한 그림을 남긴다
const fs = require('fs'), os = require('os'), path = require('path');
const { serve, openGame, arg, ROOT } = require('./lib/browser.cjs');
const BASE = path.join(ROOT, 'tests', 'shots'), OUT = arg('--out', path.join(os.tmpdir(), 'sangryang-shots')), UPDATE = process.argv.includes('--update'), FULL = process.argv.includes('--full');
const show = (t) => {
  const keys = Object.keys(t.rows[0] ?? {}), num = keys.filter((k) => typeof t.rows[0][k] === 'number');
  const sum = Object.fromEntries(num.map((k) => [k, t.rows.reduce((a, r) => a + r[k], 0)]));
  console.log(`\n[${t.name}] ${t.rows.length}줄 · 어긋남 ${t.total}\n    합계 ${num.map((k) => `${k} ${sum[k]}`).join(' · ')}`);
  for (const r of t.rows) { const bad = num.filter((k) => r[k] && !/프레임|표본/.test(k)); if (bad.length || FULL) console.log(`    ${keys.filter((k) => !num.includes(k)).map((k) => r[k]).join(' ')}: ${(FULL ? num : bad).map((k) => `${k} ${r[k]}`).join(' · ')}`); }
  if (t.total) for (const w of t.where.slice(0, Number(arg('--where', 25)))) console.log(`      - ${w}`);
};
// 칸마다 견준다: 8×8 묶음의 평균 색이 12 넘게 다른 묶음이 1.5%를 넘으면 달라진 칸
const compare = async (page, a, b, s) => page.evaluate(async ([a, b, s]) => {
  const load = (u) => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = u; }), A = await load(a), B = await load(b);
  if (A.width !== B.width || A.height !== B.height) return { size: true, bad: [], url: b };
  const px = (i) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); return { c, x, d: x.getImageData(0, 0, i.width, i.height).data }; };
  const P = px(A), Q = px(B), bad = [];
  Q.x.strokeStyle = 'red'; Q.x.lineWidth = 3;
  s.labels.forEach((l, k) => {
    const X = (k % s.cols) * s.w, Y = Math.floor(k / s.cols) * (s.h + 14); let n = 0, m = 0;
    for (let v = 0; v + 8 <= s.h; v += 8) for (let u = 0; u + 8 <= s.w; u += 8) {
      const t = [0, 0, 0]; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) for (let c = 0; c < 3; c++) { const i = ((Y + v + y) * A.width + X + u + x) * 4 + c; t[c] += P.d[i] - Q.d[i]; }
      n++; if (Math.max(...t.map(Math.abs)) / 64 > 12) m++;
    }
    if (m / n > 0.015) { bad.push(`${l} ${((m / n) * 100).toFixed(1)}%`); Q.x.strokeRect(X + 2, Y + 2, s.w - 4, s.h - 4); }
  });
  return { bad, url: Q.c.toDataURL('image/png') };
}, [a, b, s]);

const PARTS = {
  async buildings(url, ok) { const g = await openGame(url); const t = await g.p.evaluate(() => integrity.buildings()); show(t); ok(t.total === 0, `건물 ${t.rows.length}종 모양 어긋남 ${t.total}`); return g; },
  async people(url, ok) { const g = await openGame(url, { region: 'honam' }); const t = await g.p.evaluate(() => integrity.people()); show(t); ok(t.total === 0, `사람·병사 ${t.rows.length}종 모양 어긋남 ${t.total}`); return g; },
  // 마을을 열흘 키우고(점프·순간이동도 함께 본다) 성 세 곳을 세운 뒤
  async land(url, ok) {
    const g = await openGame(url, { region: 'honam' });
    const r = await g.p.evaluate(async () => {
      village.start({ threats: false }); await village.step(10);
      for (let i = 0; i < 90; i++) people.frame(1 / 30, cam.camera);   // 화면 쪽 몸을 셈의 자리로 맞춘다
      people.jumpCheck = true; people.jumps = 0; const at = new Map(); let warp = 0; const why = [];
      // 게임 속 40초를 화면 걸음으로: 몸이 한 프레임에 너무 옮겨 가면 순간이동
      for (let i = 0; i < 1200; i++) {
        if (i % 3 === 0) game.advance(0.1); people.frame(1 / 30, cam.camera);
        for (const u of state.units) { const b = people.bodyOf(u.id); if (!b) continue; const o = at.get(u.id), d = o ? Math.hypot(b.x - o[0], b.z - o[1]) : 0; if (d > 0.5) { warp++; if (why.length < 10) why.push(`#${u.id} ${u.role}/${u.state} ${d.toFixed(1)}m`); } at.set(u.id, [b.x, b.z]); }
      }
      people.jumpCheck = false; const jumps = people.jumps, before = await integrity.land();
      siegeTest(); game.advance(1); const t = await integrity.land();
      return { t, before: before.total, jumps, warp, why, n: state.buildings.length };
    });
    show(r.t); console.log(`    건물 ${r.n} · 높이 점프 ${r.jumps} · 순간이동 ${r.warp} ${r.why.join(', ')}`);
    ok(r.t.total === 0, `지형과 맞닿은 곳 어긋남 ${r.t.total}`); ok(r.jumps === 0 && r.warp === 0, `점프 ${r.jumps} · 순간이동 ${r.warp}`);
    return g;
  },
  async sheets(url, ok) {
    const g = await openGame(url, { draw: true }), list = await g.p.evaluate(() => { game.running = false; return integrity.sheets(); });
    fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(BASE, { recursive: true });
    const save = (f, u) => fs.writeFileSync(f, Buffer.from(u.split(',')[1], 'base64'));
    for (const s of list) {
      const f = path.join(BASE, `${s.name}.png`);
      if (UPDATE) { save(f, s.url); console.log(`    기준 그림 새로 씀: tests/shots/${s.name}.png (${s.labels.length}칸)`); continue; }
      if (!fs.existsSync(f)) { ok(false, `${s.name}: 기준 그림이 없음 (--update로 만든다)`); continue; }
      const r = await compare(g.p, `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`, s.url, s);
      if (r.size || r.bad.length) save(path.join(OUT, `${s.name}.png`), r.url);
      ok(!r.size && !r.bad.length, `${s.name} ${s.labels.length}칸 비교: ${r.size ? '칸 수가 달라짐 (건물·외형을 더했으면 --update)' : r.bad.length ? `달라진 칸 ${r.bad.length} (${r.bad.slice(0, 6).join(', ')}) → ${OUT}/${s.name}.png` : '같음'}`);
    }
    return g;
  },
};
(async () => {
  const srv = await serve(), part = arg('--part', null); let fail = 0;
  try {
    await Promise.all(Object.entries(PARTS).filter(([k]) => !part || part.split(',').includes(k)).map(async ([k, f]) => {
      const t = Date.now(), log = []; const ok = (v, m) => { log.push(`  ${v ? '통과' : '실패'} · ${m}`); if (!v) fail++; };
      try { const g = await f(srv.url, ok); if (g.errors.length) ok(false, `페이지 오류 ${g.errors[0]}`); await g.close(); } catch (e) { ok(false, `${k}: ${e.message.slice(0, 400)}`); }
      console.log(`${k} (${((Date.now() - t) / 1000).toFixed(0)}초)\n${log.join('\n')}`);
    }));
  } finally { srv.stop(); }
  console.log(fail ? `\n모양 시험 실패 ${fail}` : '\n모양 시험 모두 통과'); process.exit(fail ? 1 : 0);
})();
