// 셈(틱) 재기: 화면 없이 체계마다 한 틱에 드는 시간과 길찾기 횟수. 사용: node scripts/tick.cjs [--url 주소] [--scene mid|late] [--ticks 600] [--profile]
const { serve, openGame, arg } = require('./lib/browser.cjs');
(async () => {
  const S = await serve(4196);
  try {
    const g = await openGame(S.url, { den: +arg('--den', '50'), region: arg('--region', 'honam'), q: '&perf=scene' });
    await g.p.waitForFunction(() => window.perf);
    console.log(await g.p.evaluate((id) => { const t = performance.now(), r = perf.build(id); return `${r} (${Math.round(performance.now() - t)}ms)`; }, arg('--scene', 'mid')));
    const one = (ticks, name) => g.p.evaluate(([ticks, name]) => {
      const sys = {}, slow = []; let f = 0, ft = 0; const keep = [], pf = pathfinder.find;
      for (const s of game.systems) { const was = s.update, own = Object.hasOwn(s, 'update'); keep.push([s, was, own]); s.update = function (dt) { const t = performance.now(); was.call(this, dt); sys[s.name] = (sys[s.name] ?? 0) + performance.now() - t; }; }
      pathfinder.find = function (...a) { const c = this.stats.computed, t = performance.now(), r = pf.apply(this, a); if (this.stats.computed > c) { f++; ft += performance.now() - t; } return r; };
      const T = []; for (let i = 0; i < ticks; i++) { const t = performance.now(); game.advance(0.1); T.push(performance.now() - t); }
      delete pathfinder.find; for (const [s, was, own] of keep) if (own) s.update = was; else delete s.update;
      const sum = T.reduce((a, b) => a + b, 0), s = [...T].sort((a, b) => b - a);
      return `${name}: 한 틱 평균 ${(sum / ticks).toFixed(2)}ms · 느린 1% ${s[Math.floor(ticks * 0.01)].toFixed(1)}ms · 가장 느림 ${s[0].toFixed(1)}ms · 길찾기 ${f}번 ${ft.toFixed(0)}ms\n` + Object.entries(sys).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `  ${(v / ticks).toFixed(2)}ms ${k}`).join('\n');
    }, [ticks, name]);
    console.log(await one(100, '처음 100틱'));
    let c; if (process.argv.includes('--profile')) { c = await g.p.context().newCDPSession(g.p); await c.send('Profiler.enable'); await c.send('Profiler.start'); }
    console.log(await one(+arg('--ticks', '600'), '그 뒤'));
    if (c) {
      const { profile } = await c.send('Profiler.stop'), by = {}, self = {}; for (const n of profile.nodes) by[n.id] = n;
      profile.samples.forEach((s, i) => { const f = by[s].callFrame, k = `${f.functionName || '(익명)'} ${f.url.split('/').pop().replace(/-.*/, '')}:${f.lineNumber}`; self[k] = (self[k] ?? 0) + profile.timeDeltas[i] / 1000; });
      // --who 이름: 그 함수를 부른 줄기별 시간
      const who = arg('--who', null), up = {}, W = {};
      if (who) {
        for (const n of profile.nodes) for (const k of n.children ?? []) up[k] = n.id;
        profile.samples.forEach((s, i) => { if (by[s].callFrame.functionName !== who) return; const l = []; for (let n = up[s]; n && l.length < 7; n = up[n]) l.push(by[n].callFrame.functionName); const k = l.join('<'); W[k] = (W[k] ?? 0) + profile.timeDeltas[i] / 1000; });
        console.log(Object.entries(W).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `  ${Math.round(v)}ms ${who}<${k}`).join('\n'));
      }
      console.log(Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => `  ${Math.round(v)}ms ${k}`).join('\n'));
    }
    // 화면 준비: 그리기만 빼고 프레임 갱신을 돌린다 (여섯 프레임마다 한 틱)
    await g.p.evaluate(() => { for (let i = 0; i < 3; i++) for (const f of game.frameUpdaters) f.frame(1 / 60, 0); });   // 처음 한 번 드는 일은 뺀다
    if (process.argv.includes('--profile')) await c.send('Profiler.start');
    console.log(await g.p.evaluate(() => {
      game.speed = 1; const T = []; buildingsView.camera.updateMatrixWorld();
      for (let i = 0; i < 3; i++) for (const f of game.frameUpdaters) f.frame(1 / 60, 0);   // 처음 한 번 드는 일은 뺀다
      for (let i = 0; i < 300; i++) { if (i % 6 === 0) game.advance(0.1); const t = performance.now(); for (const f of game.frameUpdaters) f.frame(1 / 60, 0); T.push(performance.now() - t); }
      const s = [...T].sort((a, b) => b - a); return `화면 준비 (그리기 빼고): 평균 ${(T.reduce((a, b) => a + b, 0) / T.length).toFixed(2)}ms · 느린 5% ${s[15].toFixed(1)}ms · 가장 느림 ${s[0].toFixed(1)}ms`;
    }));
    if (process.argv.includes('--profile')) {
      const { profile } = await c.send('Profiler.stop'), by = {}, inc = {}, self = {}, up = {}; for (const n of profile.nodes) { by[n.id] = n; for (const k of n.children ?? []) up[k] = n.id; }
      const nm = (n) => `${n.callFrame.functionName || '(익명)'} ${n.callFrame.url.split('/').pop().replace(/-.*/, '')}:${n.callFrame.lineNumber}`;
      profile.samples.forEach((s, i) => { const ms = profile.timeDeltas[i] / 1000; self[nm(by[s])] = (self[nm(by[s])] ?? 0) + ms; const l = []; for (let n = s; n; n = up[n]) l.unshift(by[n]); const at = l.findIndex((n) => n.callFrame.functionName === 'frame'); if (at >= 0 && l[at + 1]) { const k = nm(l[at + 1]); inc[k] = (inc[k] ?? 0) + ms; } });
      // --under 줄번호: 그 함수 아래 몇 단계까지 나눠 본다
      const under = arg('--under', null), U = {};
      if (under) profile.samples.forEach((s, i) => { const l = []; for (let n = s; n; n = up[n]) l.unshift(by[n]); const at = l.findIndex((n) => nm(n) === under); if (at < 0) return; for (let d = 1; d < 4; d++) if (l[at + d]) { const k = l.slice(at + 1, at + d + 1).map((n) => n.callFrame.functionName || '(익명)').join('>'); U[k] = (U[k] ?? 0) + profile.timeDeltas[i] / 1000; } });
      const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${(v / 300).toFixed(2)}ms ${k}`).join('\n');
      console.log(`프레임마다 안에 든 것까지\n${top(inc, 16)}\n${under ? `아래: ${under}\n${top(U, 30)}\n` : ''}혼자\n${top(self, 26)}`);
    }
    if (g.errors.length) console.log('오류', g.errors.slice(0, 5));
    await g.close();
  } finally { S.stop(); }
})().catch((e) => { console.error(e); process.exit(1); });
