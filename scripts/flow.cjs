/* eslint-disable no-eval -- 상황 함수를 글로 넘겨 화면 안에서 돌린다 */
// 게임 흐름·균형 재기: 막힘 다섯 가지 · 첫 한 해 시간표 · 자원 곡선 10년 · 크기별 전쟁 속도
// 사용: node scripts/flow.cjs --part stuck|first|curve|war [--only 이름,이름] [--region honam] [--days 120] [--seed 4242] [--url 주소]
const { serve, openGame, arg } = require('./lib/browser.cjs');
const sum = (o) => Object.entries(o).map(([k, v]) => `${k}${v}`).join(' ');

/** 막힌 상황 만들기 (브라우저 안에서 돈다). 이름 → [상황, 풀렸나 보기, 기다리는 날] */
const STUCK = {
  목재없음: { days: 20, make: () => {
    for (const b of [...state.buildings]) if (b.defId === 'lumber_camp') construction.remove(b.uid);
    for (const b of state.buildings) for (const s of [b.store, b.buffer]) if (s) { s.wood = 0; s.straw = 0; s.stone = 0; }
    stock.rebase();
  }, ok: () => state.buildings.some((b) => b.defId === 'lumber_camp' && b.status === 'complete') },
  식량고갈: { days: 25, make: () => {
    const F = ['rice', 'fish', 'meat', 'veg', 'egg'];
    for (const b of state.buildings) for (const s of [b.store, b.buffer]) if (s) for (const k of F) s[k] = 0;
    for (const h of state.households) if (h.store) for (const k of F) h.store[k] = 0;
    state.foodGrace = 0; stock.rebase();
  }, ok: () => state.households.length >= 4 && Math.max(...state.households.map((h) => h.hunger ?? 0)) < 1 },
  남자모두포졸: { days: 20, make: () => { for (const u of state.units) if (u.household != null && u.sex === 'm' && (u.age ?? 0) >= 16) { u.unitType = 'podol'; u.soldier = { squad: 0, morale: 80, hp: 50 }; labor.release?.(u); }; }, ok: () => state.households.length >= 5 && Math.max(...state.households.map((h) => h.hunger ?? 0)) < 1 },
  창고가득: { days: 15, make: () => {
    for (const b of state.buildings) if (b.status === 'complete') for (const k of ['wood', 'stone', 'clay', 'straw', 'tile', 'rice', 'fish', 'meat', 'veg']) { const n = stock.space(b, k); if (n > 0 && Number.isFinite(n)) stock.deposit(b, k, n); }
    stock.rebase(); window.__built0 = state.buildings.filter((b) => b.status === 'complete').length;
  }, ok: () => state.buildings.filter((b) => b.status === 'complete').length > window.__built0 },
  자작지모두회수: { days: 20, make: () => {
    const f = state.plots.filter((p) => p.type === 'dryfield' || p.type === 'paddy'), hs = state.households.slice(0, 4), ids = [];
    f.forEach((q, i) => { const h = hs[i % hs.length], c = q.poly.reduce((a, v) => [a[0] + v[0] / q.poly.length, a[1] + v[1] / q.poly.length], [0, 0]); const r = land.give(q, q.poly.map((v) => [c[0] + (v[0] - c[0]) * 0.6, c[1] + (v[1] - c[1]) * 0.6]), h); if (r && r.id) ids.push(r.id); });
    window.__given = ids; for (const id of ids) land.revoke(id);
  }, ok: () => window.__given.length > 0 && state.parcels.length === 0 && state.households.length >= 5 && Math.max(...state.households.map((h) => h.hunger ?? 0)) < 1 },
};

const PARTS = {
  async stuck(url) {
    const only = arg('--only', null), list = Object.entries(STUCK).filter(([k]) => !only || only.split(',').includes(k)); let bad = 0;
    for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(async ([name, S]) => {
      const g = await openGame(url, { region: arg('--region', 'gyeonggi'), seed: +arg('--seed', 4242) });
      const r = await g.p.evaluate(async ([make, ok, days, warm]) => {
        village.start({ threats: false }); await village.step(warm);
        const before = village.status(); (0, eval)(`(${make})`)(); const at = village.status(), OK = (0, eval)(`(${ok})`), rows = [], tips = advice.list().map((q) => q.def.title.replace('{n}', q.n)); let when = null, first = village.log.length;
        for (let d = 1; d <= days; d++) { await village.step(1); if (when === null && OK()) when = d; if (d % 5 === 0) rows.push(village.status()); }
        return { before, at, rows, when, last: OK(), tips: tips, log: village.log.slice(first) };
      }, [S.make.toString(), S.ok.toString(), S.days, +arg('--warm', 6)]);
      const good = r.when !== null && r.last && !g.errors.length; if (!good) bad++;
      console.log(`${good ? '풀림' : '막힘'} · ${name}: ${r.when === null ? '풀리지 않음' : `${r.when}일 만에 풀림`} (사람 ${r.at.people} → ${r.rows.at(-1).people}, 가구 ${r.at.homes} → ${r.rows.at(-1).homes}, 장부 ${r.rows.at(-1).ledger}, 끼임 ${r.rows.at(-1).inside}) ${g.errors[0] ?? ''}\n    조언: ${r.tips.join(' / ') || '없음'}`);
      for (const q of [r.at, ...r.rows]) console.log(`    ${q.day}일 사람 ${q.people} 굶주림 ${q.hunger} 만족 ${q.mood} 공사 ${q.building} | ${sum(q.res)}`);
      if (!good || process.argv.includes('--log')) console.log('    ' + r.log.join(' / '));
      await g.close();
    }));
    return bad;
  },
  // 첫 한 해: 언제 무엇이 서고 언제 첫 싸움이 오는가
  async first(url) {
    const regs = arg('--region', 'gyeonggi,honam,gwanbuk').split(','), days = +arg('--days', 120); let bad = 0;
    const out = await Promise.all(regs.map(async (region) => {
      const g = await openGame(url, { region, seed: +arg('--seed', 4242) });
      const r = await g.p.evaluate(async (days) => {
        const ev = []; const t0 = state.time, D = () => +(state.time - t0).toFixed(1);
        game.bus.on('bandit:den', () => ev.push(`${D()} 산채`)); game.bus.on('bandit:raid', (e) => ev.push(`${D()} 습격 ${e.count}명`));
        const foods = ['rice', 'fish', 'meat', 'veg', 'egg'], keys = ['wood', 'stone', 'clay', 'straw', 'tile', ...foods];
        const add0 = stock.ledger.produce.bind(stock.ledger), sub0 = stock.ledger.consume.bind(stock.ledger); let M = {};
        stock.ledger.produce = (r, a, ...q) => { (M[r] ??= [0, 0])[0] += a; add0(r, a, ...q); }; stock.ledger.consume = (r, a, ...q) => { (M[r] ??= [0, 0])[1] += a; sub0(r, a, ...q); };
        village.start({ threats: true }); const rows = [];
        for (let d = 0; d < days; d += 10) { M = {}; await village.step(10); rows.push({ ...village.status(), flow: Object.fromEntries(keys.map((k) => [k, (M[k] ?? [0, 0]).map((v) => +(v / 10).toFixed(1))])), out: state.units.filter((u) => u.unitType && u.household != null).length }); }
        return { rows, ev, log: village.log };
      }, days);
      await g.close(); return { region, ...r, err: g.errors[0] };
    }));
    for (const r of out) {
      console.log(`\n■ ${r.region} ${r.err ?? ''}`);
      for (const q of r.rows) console.log(`  ${q.day.toFixed(0)}일 사람 ${q.people} 집 ${q.houses} 굶주림 ${q.hunger} 만족 ${q.mood} 병사 ${q.out} 장부 ${q.ledger} | ${sum(q.res)} | 하루 ${Object.entries(q.flow).filter(([, v]) => v[0] || v[1]).map(([k, v]) => `${k}+${v[0]}-${v[1]}`).join(' ')}`);
      console.log('  일: ' + r.log.join(' / ')); console.log('  위협: ' + (r.ev.join(' / ') || '없음'));
      if (r.rows.some((q) => q.hunger >= 5 || q.ledger) || r.rows.at(-1).people < r.rows[0].people) bad++;
    }
    return bad;
  },
  // 지역마다 10년 (간추린 셈): 자원별 하루 생산·재고
  async curve(url) {
    const g = await openGame(url), r = await g.p.evaluate((y) => campaignTest(y, 4242), +arg('--years', 10));
    for (const y of r.rows) console.log(`${y.year}년 전쟁 ${y.wars} 전투 ${y.battles} | ` + y.factions.map((f) => `${f.id}:${f.regions}땅 ${f.pop}명 병${f.garrison} 식${f.food} ${f.res ? sum(f.res) : ''}`).join(' | '));
    await g.close(); return 0;
  },
  async war(url) {
    const dens = arg('--dens', '100,70,50,40').split(',').map(Number), seeds = arg('--seeds', '4242,7,99').split(',').map(Number);
    const g = await openGame(url), out = await g.p.evaluate(({ dens, seeds }) => dens.map((d) => ({ d, r: seeds.map((s) => { const size = { 100: 'small', 70: 'normal', 50: 'large', 40: 'huge' }[d], r = campaignTest(10, s, size); return { s, first: r.first, wars: r.warCount, owner: r.turns, fallen: r.fallen, battles: r.rows.at(-1).battles }; }) })), { dens, seeds });
    for (const o of out) for (const r of o.r) console.log(`1/${o.d} 시드 ${r.s}: 첫 전쟁 ${r.first ?? '없음'}년 · 전쟁 ${r.wars}번 · 주인 바뀜 ${r.owner?.length} (${r.owner?.join(', ')}) · 싸움 ${r.battles} · 무너짐 ${r.fallen.join('·') || '없음'}`);
    await g.close(); return 0;
  },
};
(async () => { const sv = await serve(); let bad = 0; try { bad = await PARTS[arg('--part', 'stuck')](sv.url); } finally { sv.stop(); } process.exit(bad ? 1 : 0); })().catch((e) => { console.error('실패', e.message.slice(0, 900)); process.exit(1); });
