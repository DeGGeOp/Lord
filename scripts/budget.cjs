// 횟수 예산 시험: 그리기 호출·삼각형·길찾기 칸·다시 만든 부지·새 셰이더가 src/data/perfBudget.ts의 한도 안인가.
// 사용: node scripts/budget.cjs [--url 주소] [--part draw|path|plots|shaders] [--scene mid|late]  (없으면 모두, 나란히)
const { serve, openGame, arg } = require('./lib/browser.cjs');
const open = async (url, draw) => { const g = await openGame(url, { region: 'honam', q: '&perf=scene', draw, view: [640, 360] }); await g.p.waitForFunction(() => window.perf); return g; };
const build = (p, scene) => p.evaluate((s) => { game.running = false; perf.build(s); game.speed = 0; }, scene);

const PARTS = {
  /** 멈춘 화면을 손으로 한 장씩: 그림자 장과 쉬는 장이 번갈아 나온다 */
  async draw(url, scene, ok) {
    const g = await open(url, true), { p } = g; await build(p, scene);
    const r = await p.evaluate(async (scene) => {
      const R = renderer, real = R.render, frame = (dt) => { for (const f of game.frameUpdaters) f.frame(dt, 0); }, out = [];
      game.advance(3);
      const count = () => { const l = []; for (let i = 0; i < 4; i++) { frame(0.016); l.push([R.info.render.calls, R.info.render.triangles]); } return l.sort((a, b) => a[0] - b[0]); };
      for (const [d, max] of Object.entries(perfBudget.draw[scene])) {
        cam.setView({ distance: +d }, false);
        // 먼 모양·조용한 집 묶기는 틈틈이 하므로 다 될 때까지 그리지 않고 넘긴다
        R.render = () => {}; for (let i = 0; i < 90; i++) { frame(0.1); if (i % 10 === 0) await new Promise((r) => setTimeout(r)); } R.render = real;
        const l = count(); out.push({ d, max, rest: l[0][0], calls: l[3][0], tris: l[3][1] });
      }
      let siege = null;
      if (scene === 'late') {
        // 공성 장비와 성을 숨긴 것과의 차이
        cam.setView({ distance: 160 }, false); for (let i = 0; i < 30; i++) frame(0.1); const all = count()[3][0], hide = [siegeView.group, fortView.group], par = hide.map((o) => o.parent);
        hide.forEach((o) => o.removeFromParent()); const none = count()[3][0]; hide.forEach((o, i) => par[i].add(o)); siege = all - none;
      }
      return { out, siege, max: perfBudget.siegeCalls };
    }, scene);
    const man = (n) => `${Math.round(n / 1e4)}만`;
    for (const o of r.out) ok(o.calls <= o.max.calls && o.rest <= o.max.rest && o.tris <= o.max.tris, `${scene} ${o.d}m 호출 ${o.calls}/${o.max.calls} · 그림자 쉬는 장 ${o.rest}/${o.max.rest} · 삼각형 ${man(o.tris)}/${man(o.max.tris)}`);
    if (r.siege !== null) ok(r.siege > 0 && r.siege <= r.max, `공성 장비·성 호출 ${r.siege}/${r.max}`);
    return g;
  },
  async path(url, scene, ok) {
    const g = await open(url, false), { p } = g; await build(p, scene);
    const r = await p.evaluate((scene) => { const T = [], s = pathfinder.stats; for (let i = 0; i < 900; i++) { const c = s.cells; game.advance(0.1); T.push(s.cells - c); } return { max: Math.max(...T), at: T.indexOf(Math.max(...T)), avg: Math.round(T.reduce((a, b) => a + b, 0) / T.length), top: [...T].sort((a, b) => b - a).slice(0, 6), lim: { max: perfBudget.pathCells.max, avg: perfBudget.pathCells.avg[scene] } }; }, scene);
    ok(r.max <= r.lim.max && r.avg <= r.lim.avg && r.avg > 0, `${scene} 한 틱 길찾기 칸: 가장 많은 틱 ${r.max}/${r.lim.max} · 평균 ${r.avg}/${r.lim.avg} (900틱, 위에서 ${r.top.join(' ')})`);
    return g;
  },
  async plots(url, scene, ok) {
    const g = await open(url, false), { p } = g; await build(p, scene);
    const r = await p.evaluate(() => {
      const lim = perfBudget.plots, n = state.plots.length, worst = { line: 0, fill: 0 }; plotView.setOverlay(true);
      for (const q of state.plots.slice(0, 20)) { game.bus.emit('plots:changed', { id: q.id }); worst.line = Math.max(worst.line, plotView.rebuilt.line); worst.fill = Math.max(worst.fill, plotView.rebuilt.fill); }
      return { n, worst, lim };
    });
    ok(r.n > 50 && r.worst.line > 0 && r.worst.line <= r.lim.line && r.worst.fill > 0 && r.worst.fill <= r.lim.fill, `부지 ${r.n}곳 중 하나가 바뀔 때 다시 만든 부지: 테두리 ${r.worst.line}/${r.lim.line} · 바닥 표시 ${r.worst.fill}/${r.lim.fill}`);
    return g;
  },
  /** 시작한 뒤 장면·전투·확대를 거치며 새 셰이더가 생기는가 (게임 도중의 멈칫) */
  async shaders(url, scene, ok) {
    const g = await open(url, true), { p } = g;
    const r = await p.evaluate(async () => {
      const seen = new Set(renderer.info.programs.map((q) => q.cacheKey)), first = seen.size, fresh = [];
      game.running = false;
      const draw = (tag) => { for (let i = 0; i < 4; i++) for (const f of game.frameUpdaters) f.frame(0.05, 0); for (const q of renderer.info.programs) if (!seen.has(q.cacheKey)) { seen.add(q.cacheKey); fresh.push(`${tag}: ${q.name || q.type}`); } };
      draw('시작');
      for (const s of ['mid', 'late']) { perf.build(s); game.advance(2); draw(s); }
      game.advance(20); draw('싸움');
      for (const a of ['sg:scene', 'sg:fire']) { dev.onWar(a); game.advance(12); draw(a); }
      for (const d of [20, 300]) { cam.setView({ distance: d }, false); game.advance(1); draw(`${d}m`); }
      return { first, fresh, lim: perfBudget.shaders };
    });
    ok(r.first > 10 && r.fresh.length <= r.lim, `시작한 뒤 새 셰이더 ${r.fresh.length}/${r.lim} (시작할 때 ${r.first}개) ${r.fresh.slice(0, 6).join(' / ')}`);
    return g;
  },
};

(async () => {
  const S = await serve(4195), only = arg('--part', null), sc = arg('--scene', null); let bad = 0;
  const jobs = [['draw', 'mid'], ['draw', 'late'], ['path', 'mid'], ['path', 'late'], ['plots', 'mid'], ['shaders', '']].filter(([k, s]) => (!only || k === only) && (!sc || !s || s === sc));
  if (!jobs.length) { console.error('그런 부분이 없음'); process.exit(2); }
  const run = async ([k, s]) => {
    const t = Date.now(), log = []; let g;
    const ok = (c, m) => { if (!c) bad++; log.push(`  ${c ? '통과' : '실패'} · ${m}`); };
    try { g = await PARTS[k](S.url, s, ok); ok(!g.errors.length, `페이지 오류 ${g.errors.length} ${g.errors.slice(0, 2).join(' / ')}`); } catch (e) { ok(false, `예외: ${e.message.slice(0, 400)}`); } finally { await g?.close().catch(() => {}); }
    console.log(`[예산 ${k} ${s}] ${Math.round((Date.now() - t) / 1000)}초\n${log.join('\n')}`);
  };
  const lane = async () => { for (let j; (j = jobs.shift());) await run(j); };
  await Promise.all([lane(), lane(), lane()]);
  S.stop(); console.log(bad ? `\n횟수 예산 실패 ${bad}` : '\n횟수 예산 모두 통과'); process.exit(bad ? 1 : 0);
})();
