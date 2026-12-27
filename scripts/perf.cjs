// 성능 재기. 사용: node scripts/perf.cjs [--url 주소] [--scene early|mid|late|far|bridge] [--profile] [--sec 8]
// 화면 카드가 없는 곳에서는 그리기 시간이 실제와 다르다. 셈·화면 준비·그리기 호출·삼각형을 본다. 진짜 FPS는 게임 주소에 ?perf=1을 붙여 잰다.
const { serve, openGame, arg } = require('./lib/browser.cjs');
(async () => {
  const S = await serve(4197);
  try {
    const only = arg('--scene', null), sec = +arg('--sec', '8');
    await Promise.all((only ? [only] : ['early', 'mid', 'late', 'far', 'bridge']).map(async (id) => {
      const g = await openGame(S.url, { den: +arg('--den', '50'), region: arg('--region', 'honam'), draw: true, q: '&perf=scene', view: [960, 540] });
      try {
        await g.p.waitForFunction(() => window.perf);
        console.log(await g.p.evaluate((id) => { const t = performance.now(), r = perf.build(id); game.speed = 1; return `${r} (${Math.round(performance.now() - t)}ms)`; }, id));
        await g.p.waitForTimeout(4000);
        let c; if (process.argv.includes('--profile')) { c = await g.p.context().newCDPSession(g.p); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 }); await c.send('Profiler.start'); }
        console.log(JSON.stringify(await g.p.evaluate(([id, sec]) => perf.measure(id, sec), [id, sec])));
        if (c) {
          // 셈의 체계마다·화면 갱신의 조각마다 (안에 든 것까지 합쳐), 그리고 혼자 쓴 시간
          const { profile } = await c.send('Profiler.stop'), by = {}, self = {}, inc = {}, up = {};
          for (const n of profile.nodes) { by[n.id] = n; for (const k of n.children ?? []) up[k] = n.id; }
          const nm = (n) => { const f = n.callFrame; return `${f.functionName || '(익명)'} ${f.url.split('/').pop().replace(/-.*/, '')}:${f.lineNumber}`; };
          profile.samples.forEach((s, i) => {
            const ms = profile.timeDeltas[i] / 1000, k = nm(by[s]); self[k] = (self[k] ?? 0) + ms;
            for (let n = s, prev = null; n; prev = n, n = up[n]) { const F = by[n].callFrame.functionName; if (prev && (F === 'stepOnce' || F === 'frame' && /^loop|Game/.test(by[up[n]]?.callFrame.functionName ?? ''))) { const q = `${F} > ${nm(by[prev])}`; inc[q] = (inc[q] ?? 0) + ms; } }
          });
          const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `  ${Math.round(v)}ms ${k}`).join('\n');
          console.log(`안에 든 것까지\n${top(inc, 26)}\n혼자\n${top(self, 22)}`);
        }
        if (arg('--shot', null)) await g.p.screenshot({ path: arg('--shot') });
        if (g.errors.length) console.log('오류', g.errors.slice(0, 5));
      } finally { await g.close(); }
    }));
  } finally { S.stop(); }
})().catch((e) => { console.error(e); process.exit(1); });
