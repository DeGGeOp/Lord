// 통합 시험 (화면 없이 게임 규칙만 돌린다): 한 마을 · 같은 시드 같은 결과 · 팔도 10년 · 공성
// 사용: node scripts/sim.cjs [--url <이미 띄운 주소>] [--part village|same|campaign|siege]
const { spawn } = require('child_process');
const { serve, openGame, arg } = require('./lib/browser.cjs');
const PARTS = {
  // 마을 하나를 처음부터: 막히거나 장부가 어긋나거나 사람이 끼이지 않는다
  async village(url, ok) {
    const g = await openGame(url), days = Number(arg('--days', 14));
    const s = await g.p.evaluate(async (days) => { village.start({ threats: false }); await village.step(days); return { ...village.status(), log: village.log, cal: campaignCalibrate() }; }, days);
    console.log('   ', JSON.stringify({ ...s, log: undefined, cal: undefined }));
    // 같은 마을을 사람 단위로 센 하루 생산과 간추린 셈의 하루 생산
    for (const r of s.cal.rows) console.log(`    ${r.res}: 사람 단위 ${r.real} · 간추림 ${r.abstract}`);
    ok(s.cal.rows.length > 0 && s.cal.rows.every((x) => Number.isFinite(x.real) && Number.isFinite(x.abstract)), '사람 단위 셈과 간추린 셈을 나란히 냄');
    ok(s.houses >= 2, `${days}일 안에 초가집 ${s.houses}채`);
    ok(s.people >= 15, `사람이 줄지 않음 (${s.people}명)`);
    ok(s.ledger === 0, `자원 장부 어긋남 ${s.ledger}`);
    ok(s.inside === 0, `건물에 끼인 사람 ${s.inside}`);
    if (s.houses < 2) console.log(s.log.join('\n'));
    return g;
  },
  async same(url, ok) {
    const run = async () => { const g = await openGame(url), h = await g.p.evaluate(async () => { village.start(); await village.step(2.5); return village.hash(); }); await g.close(); return [h, g.errors]; };
    const [a, b] = await Promise.all([run(), run()]);
    ok(a[0] === b[0], `같은 시드·같은 입력 → 같은 결과 (${a[0]} · ${b[0]})`);
    return { errors: [...a[1], ...b[1]], close() {} };
  },
  async campaign(url, ok) {
    const g = await openGame(url);
    const r = await g.p.evaluate(() => { const r = campaignTest(10), q = campaignTest(3, 77), q2 = campaignTest(3, 77); const f = (x) => JSON.stringify(x.rows.map((y) => y.factions)); return { ms: r.msPerDay, last: r.rows.at(-1), fallen: r.fallen, same: f(q) === f(q2) }; });
    ok(r.ms < 20, `팔도 하루 셈 ${r.ms.toFixed(2)}ms (20 아래 — 다른 시험과 나란히 돌 때의 넉넉한 한도)`);
    const live = r.last.factions.filter((f) => f.regions > 0);
    ok(live.every((f) => f.pop > 40 && Number.isFinite(f.food) && f.tech > 0), `10년 뒤 살아 있는 세력 ${live.length} 모두 자람 (무너짐: ${r.fallen.join('·') || '없음'})`);
    ok(r.same, '같은 시드의 팔도는 같은 결과');
    return g;
  },
  // 세 성을 저마다 친다: 끝이 나고 뚫림이 없다
  async siege(url, ok) {
    const g = await openGame(url, { region: 'honam' });
    const r = await g.p.evaluate(async () => {
      state.time = Math.floor(state.time) + 0.3; state.threats = { bandits: false, waegu: false };
      const T = siegeTest(), kinds = { mokchaek: ['bije'], toseong: ['bije', 'unje'], seokseong: ['unje', 'dangcha'] };
      const c = T.map((t) => siegeAttack(t, kinds[t.type])), strong = () => state.units.filter((u) => u.role === 'warrior' && !u.fallen).length, n0 = strong();
      let sec = 0; for (; sec < 400; sec += 10) { game.advance(10); await new Promise((r) => setTimeout(r, 0)); if (c.every((id) => !siege.camp(id))) break; }
      return { towns: T.length, camps: c.filter((x) => x != null).length, n0, n1: strong(), clip: clipLog.length, sec, open: c.filter((id) => siege.camp(id)).length, bad: state.units.filter((u) => !Number.isFinite(u.x + u.z)).length };
    });
    console.log('   ', JSON.stringify(r));
    ok(r.towns === 3 && r.camps === 3, '목책·토성·석축 읍성에 저마다 진을 침');
    ok(r.n1 < r.n0, `싸움이 벌어짐 (${r.n0} → ${r.n1}명)`);
    ok(r.clip === 0 && r.bad === 0, `무기가 성벽을 뚫은 자리 ${r.clip} · 이상한 자리 ${r.bad}`);
    return g;
  },
};
(async () => {
  const part = arg('--part', null);
  if (!part) {
    const sv = await serve(), t = Date.now(); let bad = 0;
    // 한 번에 셋씩 (컴퓨터가 버겁지 않게)
    const list = Object.keys(PARTS), one = async () => { while (list.length) { const k = list.shift(); await new Promise((done) => { const c = spawn(process.execPath, [__filename, '--url', sv.url, '--part', k]); let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); c.on('close', (e) => { process.stdout.write(o); if (e) bad++; done(); }); }); } };
    await Promise.all([one(), one(), one()]);
    sv.stop(); console.log(`통합 시험 ${bad ? `실패 ${bad}` : '모두 통과'} · ${Math.round((Date.now() - t) / 1000)}초`); process.exit(bad ? 1 : 0);
  }
  const fails = [], ok = (c, m) => { console.log(`${c ? '  통과' : '  실패'} · ${m}`); if (!c) fails.push(m); }, t = Date.now();
  console.log(`[${part}]`);
  const g = await PARTS[part](arg('--url'), ok);
  ok(g.errors.length === 0, `페이지 오류 ${g.errors.length} ${g.errors.slice(0, 2).join(' / ')}`);
  await g.close(); console.log(`  ${Math.round((Date.now() - t) / 1000)}초`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('  실패 ·', e.message.slice(0, 600)); process.exit(1); });
