// 메모리 늘어남 검사: 마을 장면을 게임 속 며칠 돌리며 쓰레기를 치운 뒤의 메모리와 형상 수를 잰다
// node scripts/leak.cjs --url http://localhost:4173/Lord/ [--scene mid] [--days 10] [--part 1]
const { openGame } = require('./lib/browser.cjs');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
(async () => {
  const scene = arg('--scene', 'mid'), days = +arg('--days', 10), part = +arg('--part', 1);
  const g = await openGame(arg('--url', 'http://localhost:4173/Lord/'), { region: 'honam', draw: true, q: '&perf=scene' });
  await g.p.waitForFunction(() => window.perf);
  await g.p.evaluate((s) => { perf.build(s); game.running = false; }, scene);
  const c = await g.p.context().newCDPSession(g.p), rows = [];
  for (let d = 0; d <= days; d += part) {
    const t = Date.now();
    if (d) await g.p.evaluate((n) => { for (let i = 0; i < n * 24; i++) { simStep(1 / 24); for (const f of game.frameUpdaters) f.frame(1 / 60, 0); } renderer.render(rig.scene, buildingsView.camera); }, part);
    await c.send('HeapProfiler.collectGarbage');
    const h = await c.send('Runtime.getHeapUsage'), m = (h.usedSize + (h.backingStorageSize ?? 0)) / 1e6;   // 객체 + 숫자 배열
   
    const r = await g.p.evaluate(() => [renderer.info.memory.geometries, renderer.info.memory.textures, document.getElementsByTagName('*').length, state.units.length, state.nodes?.length ?? 0]);
    rows.push([d, m, ...r]); console.log(`${d}일 · 메모리 ${m.toFixed(1)}MB · 형상 ${r[0]} · 무늬 ${r[1]} · 화면 요소 ${r[2]} · 사람 ${r[3]} (${((Date.now() - t) / 1000).toFixed(0)}초)`);
  }
  // 앞 3분의 1을 빼고 하루에 얼마나 느는지 (곧은 줄 맞춤)
  const q = rows.slice(Math.ceil(rows.length / 3)), mx = q.reduce((a, r) => a + r[0], 0) / q.length, my = q.reduce((a, r) => a + r[1], 0) / q.length;
  const k = q.reduce((a, r) => a + (r[0] - mx) * (r[1] - my), 0) / q.reduce((a, r) => a + (r[0] - mx) ** 2, 0);
  console.log(`하루에 ${k.toFixed(2)}MB씩 늘었다 (두 시간 놀이 = 열흘이면 ${(k * 10).toFixed(1)}MB)`);
  await g.close();
  if (k * 10 > 60) { console.log('실패: 메모리가 계속 는다'); process.exit(1); }
})();
