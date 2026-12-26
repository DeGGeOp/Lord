// 오래 돌리기: 자동 놀이꾼이 새 게임에서 N년(1년 = 120일)을 화면 없이 산다. 멈춤 · 막힘 · 메모리 · 장부를 본다.
// 사용: npm run test:soak -- [--years 20] [--region gyeonggi] [--seed 4242] [--threats 1] [--url 주소]
// 20년은 컴퓨터에 따라 한두 시간 걸린다. 짧게 보려면 --years 1.
const { serve, openGame, arg } = require('./lib/browser.cjs');
(async () => {
  const years = Number(arg('--years', 20)), sv = await serve(), t0 = Date.now(), fails = [];
  const g = await openGame(sv.url, { region: arg('--region', 'gyeonggi'), seed: Number(arg('--seed', 4242)) });
  await g.p.evaluate((o) => village.start(o), { threats: arg('--threats', '1') !== '0' });
  const mem = async () => { await g.p.evaluate(() => window.gc?.()); return g.p.evaluate(() => performance.memory.usedJSHeapSize / 1e6); };
  const rows = [], step = Number(arg('--step', 10)); let slow = 0;
  for (let d = step; d <= years * 120 + 1e-6; d += step) {
    const t = Date.now(), s = await Promise.race([
      g.p.evaluate(async (n) => { await village.step(n); return village.status(); }, step),
      new Promise((r) => setTimeout(() => r(null), step * 60000)),
    ]);
    if (!s) { fails.push(`${d}일째에서 멈춤 (${step}일에 ${step}분 넘게 걸림)`); break; }
    const ms = (Date.now() - t) / step; slow = Math.max(slow, ms);
    rows.push({ ...s, mb: await mem(), ms });
    console.log(`${(d / 120).toFixed(2)}년 ${d}일 | 사람 ${s.people} 집 ${s.houses} 공사 ${s.building} | 만족 ${s.mood} 굶주림 ${s.hunger} 최고령 ${s.oldest} | ${Object.entries(s.res).map(([k, v]) => `${k}${v}`).join(' ')} | 장부 ${s.ledger} | ${rows.at(-1).mb.toFixed(0)}MB ${ms.toFixed(0)}ms/일`);
    if (s.people === 0) { fails.push(`${d}일째에 마을이 비었다`); break; }
  }
  const last = rows.at(-1), half = rows[Math.floor(rows.length / 2)];
  if (last) {
    if (last.ledger) fails.push(`자원 장부 어긋남 ${last.ledger}`);
    if (last.inside) fails.push(`건물에 끼인 사람 ${last.inside}`);
    // 사람·건물이 늘면 조금은 는다. 절반 지점보다 절반 넘게 늘면 새는 것으로 본다
    if (rows.length > 5 && last.mb > half.mb * 1.5) fails.push(`메모리 ${half.mb.toFixed(0)} → ${last.mb.toFixed(0)}MB`);
  }
  if (g.errors.length) fails.push(`페이지 오류 ${g.errors.length}: ${g.errors[0]}`);
  await g.close(); sv.stop();
  console.log(`${fails.length ? '실패: ' + fails.join(' · ') : '통과'} · ${((Date.now() - t0) / 60000).toFixed(1)}분 · 가장 느린 하루 ${slow.toFixed(0)}ms`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('실패', e.message.slice(0, 500)); process.exit(1); });
