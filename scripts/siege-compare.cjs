// 자동 전투(팔도) 대 실제 지도 공성 비교: 같은 성벽·무기·사람 수로 둘 다 치르고 승패·손실을 나란히 찍는다.
// 사용: (vite preview를 띄운 뒤) node scripts/siege-compare.cjs <성벽> <번 수> <무기+무기@수비:공격> ... [--url http://localhost:4173/Lord/]
// 예: node scripts/siege-compare.cjs toseong 3 bije+bije@8:20 unje+dangcha@8:16   ('-' = 무기 없음)
const { chromium } = require('playwright');
const argv = process.argv.slice(2), ui = argv.indexOf('--url'), url = ui >= 0 ? argv.splice(ui, 2)[1] : 'http://localhost:4173/Lord/';
const [type, trials, ...cases] = argv;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 480, height: 320 } }), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${url}?region=honam`);
  for (let i = 0; i < 400; i++) { if (await p.evaluate(() => !!(window.state && window.siegeMath) && !document.querySelector('.loading:not(.gone)')).catch(() => false)) break; await p.waitForTimeout(250); }
  await p.evaluate((type) => {
    game.speed = 0; state.time = Math.floor(state.time) + 0.3;
    window.T = siegeTest([type], 'honam')[0]; window.L = forts.line(T.line); window.W0 = siegeMath.wallToAbstract('honam', L);
    window.step = (sec) => { for (let t = 0; t < sec; t += 0.1) for (const s of game.systems) s.update(0.1); };
  }, type);
  for (const cs of cases) {
    const [ks, gm] = cs.split('@'), [guard, men] = gm.split(':').map(Number), list = ks === '-' ? [] : ks.split('+');
    const auto = await p.evaluate(([list, guard, men]) => {
      const M = siegeMath, eng = {}; for (const k of list) eng[k] = (eng[k] ?? 0) + 1;
      const rs = { owner: null, garrison: guard, hallHp: 1, unrest: 0, wall: W0 }, a = { faction: null, units: { podol: men }, hp: 1, morale: 1, mul: 1 }, as = { engines: eng, fill: 1, men };
      let win = 0, la = 0, ld = 0; const N = 200;
      for (let i = 0; i < N; i++) { const r = M.autoResolve(null, a, M.defSide(rs, as), i * 7919 + 13, M.SIEGE_WAR.battle); if (r.winner === 'a') win++; la += r.aLoss; ld += r.bLoss; }
      return { win: Math.round((win / N) * 100), la: la / N / men, ld: ld / N / guard, odds: M.odds(null, a, rs, as) };
    }, [list, guard, men]);
    let win = 0, la = 0, ld = 0, time = 0;
    for (let i = 0; i < +trials; i++) {
      await p.evaluate(([list, guard, men]) => {
        state.units = state.units.filter((u) => u.role !== 'warrior'); state.squads.length = 0; state.siege.camps.length = 0; state.siege.engines.length = 0; siege.roofs.clear(); T.def.length = 0;
        for (const s of L.segs) { s.hp = s.burn = s.charred = undefined; } for (const g of L.gates) { g.hp = g.forced = g.burn = g.charred = undefined; g.open = true; }
        L.stones = 60; if (L.moat) L.moat.fill = L.moat.fill.map(() => 1); forts.touch(L);
        for (const q of state.buildings) if (q.faction === 'honam') combat.setHp(q, 1);
        state.time = Math.floor(state.time) + 0.3; window.C = siegeAttack(T, list, { guard, men, def: 'honam' });
      }, [list, guard, men]);
      let t = 0, r, out = 0;
      for (; t < 420; t += 15) {
        await p.evaluate(() => step(15));
        r = await p.evaluate(() => {
          const alive = (f) => state.units.filter((u) => u.role === 'warrior' && !u.fallen && u.faction === f), sq = (f) => state.squads.filter((s) => s.faction === f && s.members.length && !s.rout).length;
          return { a: alive('enemy').length, d: alive('honam').length, ra: sq('enemy'), rd: sq('honam'), camp: !!siege.camp(C), in: alive('enemy').filter((u) => forts.inside(L, u.x, u.z)).length };
        });
        // 성문이 부서지면 진이 풀리고 곧 들어간다 → 두 번 잇달아 진도 없고 성안에도 없어야 물러난 것
        out = !r.camp && !r.in ? out + 1 : 0;
        if (!r.ra || !r.rd || !r.a || !r.d || out >= 2) break;
      }
      const w = !r.rd || !r.d ? 1 : 0;
      win += w; la += 1 - r.a / men; ld += w ? 1 : 1 - r.d / guard; time += t;
    }
    const n = +trials, pc = (v) => `${Math.round(v * 100)}%`;
    console.log(`| ${type} | ${ks} | ${guard} 대 ${men} | ${win}/${n} | ${auto.win}% (${auto.odds.toFixed(2)}) | ${pc(la / n)} · ${pc(ld / n)} | ${pc(auto.la)} · ${pc(auto.ld)} | ${Math.round(time / n)}초 |`);
  }
  if (errors.length) console.log('오류', errors.slice(0, 3));
  await b.close();
})();
