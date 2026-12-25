// 팔도 AI만 N년 셈 (헤드리스): 해마다 세력별 지역·인구·병사·기술, 전쟁·전투 수, 하루 셈 시간.
// 사용: (vite preview를 띄운 뒤) node scripts/campaign-test.cjs [해=10] [--url http://localhost:4173/Lord/]
// 기준: 하루 셈이 평균 5ms 아래 (한 프레임 2ms 예산은 시간마다 나눠 돌려서 지킨다), 페이지 오류 없음.
const { chromium } = require('playwright');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const years = Number(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 10);
const URL = arg('--url', 'http://localhost:4173/Lord/');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${URL}?region=honam`);
  for (let i = 0; i < 400; i++) { const r = await p.evaluate(() => !!(window.state && window.campaignTest) && !document.querySelector('.loading:not(.gone)')).catch(() => false); if (r) break; await p.waitForTimeout(500); }
  await p.evaluate(() => { game.speed = 0; });
  const out = await p.evaluate((years) => {
    const r = campaignTest(years);
    return {
      ms: r.ms, perDay: r.msPerDay, fallen: r.fallen,
      rows: r.rows.map((y) => `${y.year}년 ${y.ms}ms 전쟁${y.wars} 전투${y.battles} | ` + y.factions.map((f) => `${f.id}:${f.regions}곳/${f.pop}명/병${f.garrison}/기술${f.tech}`).join(' ')),
    };
  }, years);
  console.log(out.rows.join('\n'));
  console.log(`합계 ${(out.ms / 1000).toFixed(1)}초 · 하루 ${out.perDay.toFixed(2)}ms · 무너진 세력: ${out.fallen.join('·') || '없음'}`);
  const bad = out.perDay > 5 || errors.length;
  if (errors.length) console.log('페이지 오류', errors.slice(0, 5));
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
