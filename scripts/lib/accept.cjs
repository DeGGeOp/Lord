// 화면 배치 합격 시험: 1920×1080 그림과 같은 자리 · 빈 곳은 땅 · 자원 이름 · 계절 그림 · 바뀔 때만 고침,
// 그리고 진짜 마우스로 카드를 고르고 땅을 눌러 길 · 부지 · 집 · 성벽 · 비탈 · 다리 · 나루를 놓고 허문다
const L = { '.hud-top': [24, 16, 1400, 96], '.hud-date': [1516, 16, 380, 96], '.pick': [600, 716, 720, 256] };

async function look(p, ok) {
  const bad = [];
  for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440], [3440, 1440]]) {
    await p.setViewportSize({ width: w, height: h });
    bad.push(...await p.evaluate(async ([L, w, h]) => {
      const out = [], at = `${w}×${h}`, k = Math.min(w / 1920, h / 1080), ox = (w - 1920 * k) / 2, oy = (h - 1080 * k) / 2;
      const late = await settled(w, h); if (late) return [late];
      openMenu('build'); await settled(w, h);
      const want = { ...L }; ['road', 'build', 'map', 'book', 'gear'].forEach((d, i) => { want[`[data-dock="${d}"]`] = [722 + 100 * i, 984, 76, 76]; });
      for (const q in want) { const b = document.querySelector(q).getBoundingClientRect(), r = [(b.left - ox) / k, (b.top - oy) / k, b.width / k, b.height / k]; if (r.some((v, i) => Math.abs(v - want[q][i]) > 5)) out.push(`${at} ${q} ${r.map(Math.round)}`); }
      openMenu(null);
      const C = renderer.domElement; if (C.clientWidth !== w || C.clientHeight !== h) out.push(`${at} 3D 화면이 창을 안 채움`);
      const box = [...document.querySelectorAll('.ui-frame .hanji, .ui-frame .rnd, .korea-mini')].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect());
      for (let x = 6; x < w; x += w / 48) for (let y = 6; y < h; y += h / 27) if (!box.some((b) => x > b.left - 3 && x < b.right + 3 && y > b.top - 3 && y < b.bottom + 3) && document.elementFromPoint(x, y) !== C) out.push(`${at} 빈 곳 ${x | 0},${y | 0}을 ${document.elementFromPoint(x, y)?.className}가 막음`);
      // 수량이 다섯 자리여도 막대 안에
     
      for (const u of [1, 1.3]) {
        setSetting('uiScale', u);
        for (const c of hud.cells.keys()) { hud.setResource(c, 12345); hud.setDelta(c, -1234); } hud.setPopulation(1234, 1250);
        await settled(w, h);
        const B = document.querySelector('.hud-top').getBoundingClientRect(); let prev = B.left;
        for (const e of document.querySelectorAll('.hud-top .hr')) { const r = e.getBoundingClientRect(); if (r.left < prev - 1 || r.right > B.right + 1) out.push(`${at} ${u} ${e.dataset.rr} 넘침`); prev = r.right; }
      }
      setSetting('uiScale', 1); for (const c of hud.cells.keys()) { hud.setResource(c, 0); hud.setDelta(c, 0); } hud.setPopulation(0, 0);
      return out;
    }, [L, w, h]));
  }
  ok(!bad.length, `네 크기에서 그린 배치대로, 빈 곳은 땅, 큰 수도 막대 안에${bad.length ? ': ' + bad.slice(0, 6).join(' / ') : ''}`);
  await p.setViewportSize({ width: 1920, height: 1080 });
  const names = [];
  for (const id of await p.evaluate(() => [...document.querySelectorAll('.hud-top [data-rr]')].map((e) => e.dataset.rr))) {
    await p.hover(`[data-rr="${id}"]`); await p.waitForTimeout(80);
    names.push(await p.evaluate(() => { const e = [...document.querySelectorAll('.res-tip h4, .res-tip .tip-name')].find((q) => q.checkVisibility()); return e && parseFloat(getComputedStyle(e).fontSize) * (e.currentCSSZoom ?? 1) > 16 ? e.textContent : ''; }));
  }
  ok(names.join() === '목재,석재,흙,볏짚,식량,기와,가죽,엽전,광석,학식,인구', `자원에 올리면 이름이 크게: ${names.join(' ')}`);
  await p.mouse.move(960, 500);
  const se = await p.evaluate(() => {
    const q = (s) => document.querySelector(s), a = [], m = [];
    for (let d = 0; d <= 120; d++) { hud.setDay(d); const h = q('[data-art]').innerHTML, t = q('[data-date]').textContent; if (a.at(-1)?.[1] !== h) a.push([d, h]); if (m.at(-1)?.[1] !== t) m.push([d, t]); }
    hud.setDay(0); return { art: a.map((x) => x[0]).join(), kinds: new Set(a.map((x) => x[1])).size, m: m.map((x) => x.join(':')).join(' ') };
  });
  ok(se.art === '0,30,60,90,120' && se.kinds === 4 && /^0:1년 1월 10:1년 2월 .*110:1년 12월 120:2년 1월$/.test(se.m), `계절 그림 네 가지, 한 달 10일 (${se.art})`);
  // 게임을 며칠 돌려도 같은 값을 다시 쓰지 않는다
  const mut = await p.evaluate(async () => {
    const out = { n: 0, same: {} }, txt = (l) => [...l].map((x) => x.textContent).join('');
    openMenu('build'); game.speed = 1; await new Promise((r) => setTimeout(r, 600));
    const mo = new MutationObserver((l) => { for (const m of l) { out.n++; if (m.type === 'attributes' ? m.oldValue === m.target.getAttribute(m.attributeName) : m.type === 'characterData' ? m.oldValue === m.target.data : txt(m.removedNodes) === txt(m.addedNodes) && m.target.className !== 'pk-items') { const k = `${m.target.className || m.target.parentElement?.className || m.target.nodeName} ${m.attributeName ?? m.type}`; out.same[k] = (out.same[k] ?? 0) + 1; } } });
    for (const q of ['.hud-top', '.hud-date', '.dock', '.pick']) mo.observe(document.querySelector(q), { subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeOldValue: true });
    for (let i = 0; i < 24; i++) { simStep(0.5); await new Promise((r) => setTimeout(r, 120)); }
    mo.disconnect(); openMenu(null); game.speed = 0; return out;
  });
  ok(mut.n > 5 && !Object.keys(mut.same).length, `열이틀 동안 ${mut.n}번 고쳤고 모두 값이 바뀐 때 ${JSON.stringify(mut.same)}`);
  const slow = await p.evaluate(() => { const real = hud.realSpeed; hud.setSpeed(8); hud.realSpeed = () => 7.3; const t = hud.paceNote(8); hud.realSpeed = real; hud.setSpeed(game.speed); return t; });
  ok(/7\.3배속/.test(slow), `못 따라가면 실제 배속을 설명에: ${slow}`);
}

async function hands(p, ok) {
  await p.evaluate(() => {
    resetInput(); select(null); game.speed = 0; openMenu(null); pickWin.lockOf = () => ''; bridges.unlocked = () => true;
    for (const d of pickWin.items) if (d.tech && !state.research.done.includes(d.tech)) state.research.done.push(d.tech);
    window.scr = (x, z) => { const v = cam.camera.position.clone().set(x, terrain.heightAt(x, z), z).project(cam.camera); return [Math.round((v.x * 0.5 + 0.5) * innerWidth), Math.round((-v.y * 0.5 + 0.5) * innerHeight)]; };
    window.see = (x, z, d = 90) => { cam.lookAt(x, z); cam.setView({ distance: d, pitch: 1.35, yaw: 0 }, false); for (let i = 0; i < 60; i++) cam.update(0.1); };
  });
  const T = (ms) => p.waitForTimeout(ms), n = () => p.evaluate(() => ({ 길: state.roads.edges.length, 부지: state.plots.length, 건물: state.buildings.length, 성벽: state.forts.lines.length, 비탈: earth.list.length, 다리: bridges.list.length }));
  const see = (q, d) => p.evaluate(([x, z, d]) => see(x, z, d), [...q, d]);
  const hit = async (x, z) => { const q = await p.evaluate(([x, z]) => scr(x, z), [x, z]); await p.mouse.move(...q, { steps: 2 }); await T(90); await p.mouse.click(...q); await T(90); };
  const card = async (menu, tab, id) => { await p.evaluate(() => resetInput()); if (!await p.evaluate((m) => document.querySelector(`[data-dock="${m}"]`).classList.contains('on'), menu)) await p.click(`[data-dock="${menu}"]`); await p.click(`[data-tab="${tab}"]`); await p.locator(`[data-pick="${id}"]`).click(); await T(80); };
  const near = (r0, r1) => { const o = []; for (let r = r0; r < r1; r += 14) for (let a = 0; a < 6.28; a += 18 / r) o.push([Math.cos(a) * r, Math.sin(a) * r]); return o; };
  const says = () => p.evaluate(() => [...document.querySelectorAll('.wlabel.flash, .wlabel.ghost, .toast')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | ').slice(0, 260));
  const check = async (good, name) => ok(good, `마우스로 ${name}${good ? '' : ': ' + await says()}`);
  const on = (q) => p.evaluate((q) => document.querySelector(q).classList.contains('on'), q);

  // 길: 끝에서 이어 내고, 넓히고, 걷는다
  const nd = await p.evaluate(() => { const q = state.roads.nodes.slice().sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0]; return [q.x, q.z]; }), grades = () => p.evaluate(() => state.roads.edges.map((e) => e.grade).join());
  let end = null;
  for (const [dx, dz] of [[40, 0], [-40, 0], [0, 40], [0, -40], [28, 28], [-28, 28]]) { const a = await n(); await card('road', 'roads', 'road:small'); await see(nd, 110); await hit(...nd); await hit(nd[0] + dx, nd[1] + dz); await p.keyboard.press('Enter'); await T(200); if ((await n()).길 > a.길) { end = [nd[0] + dx, nd[1] + dz]; break; } }
  await check(end, '소로를 냄'); if (!end) return;
  const fold = await p.evaluate(() => [document.querySelector('.pk-body').classList.contains('hidden'), document.querySelector('.pick').getBoundingClientRect().height]);
  ok(fold[0] && fold[1] < 70, `짓는 동안 한 줄만 남음 (높이 ${Math.round(fold[1])})`);
  const mid = [(nd[0] + end[0]) / 2, (nd[1] + end[1]) / 2], g0 = await grades();
  await card('road', 'roads', 'road:upgrade'); await hit(...mid); await T(150); await check((await grades()) !== g0, '길을 올림');
  // 부지의 선택지, 네 점, 그 안에 집
  await card('build', 'housing', 'plot:commoner');
  const line = async (q) => { await p.locator(`.pk-line ${q}`).click(); await T(60); };
  await line('[data-m="quick"]'); await line('[data-split]'); const w0 = await p.locator('[data-wv]').textContent(); await p.locator('.pk-line [data-width]').focus(); await p.keyboard.press('ArrowRight'); const quick = await on('[data-m="quick"]') && await p.locator('.pk-line [data-split]').isVisible() && (await p.locator('[data-wv]').textContent()) !== w0;
  await line('[data-m="draw"]'); const f = [await on('[data-follow]')]; await line('[data-follow]'); f.push(await on('[data-follow]')); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('c'); f.push(await on('[data-follow]'));
  ok(quick && f[0] !== f[1] && f[0] === f[2], `부지 선택지: 빠른 그리기 · 자동 분할 · 폭 · 곡선 길 맞춤(C) ${f.join('→')}`);
  const len = Math.hypot(end[0] - nd[0], end[1] - nd[1]), ux = (end[0] - nd[0]) / len, uz = (end[1] - nd[1]) / len, by = (t, o) => [nd[0] + ux * len * t - uz * o, nd[1] + uz * len * t + ux * o];
  let plot = null;
  for (const t of [0.5, 0.35, 0.65, 0.8]) for (const s of [1, -1]) for (const off of [2.2, 3.2, 4.2]) { if (plot) break; const a = await n(), c = by(t, s * (off + 7)); await card('build', 'housing', 'plot:commoner'); await see(c); for (const [u, v] of [[-8, -7], [8, -7], [8, 7], [-8, 7]]) await hit(c[0] + ux * u - uz * v, c[1] + uz * u + ux * v); await T(150); if ((await n()).부지 > a.부지) plot = c; }
  await check(plot, '부지를 네 점으로 그림');
  if (plot) {
    const a = await n(); await card('build', 'housing', 'building:choga_house');
    // 집 모양은 판마다 다르게 나온다: 이 부지에 안 맞으면 Tab으로 다음 모양
    const find = () => p.evaluate(([x, z]) => { const v = cam.target.clone(); for (let r = 0; r < 9; r += 0.5) for (let a = 0; a < 6.28; a += 0.4) { v.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); placer.move(v); if (placer.last.ev.ok) return [v.x, v.z]; } return null; }, plot);
    let spot = await find();
    for (let k = 0; !spot && k < 6; k++) { await p.keyboard.press('Tab'); spot = await find(); }
    if (spot) await hit(...spot); await T(150); await check((await n()).건물 > a.건물, '부지 안에 초가집을 지음');
  }
  { const a = await n(); let y = false; await card('build', 'public', 'building:well'); for (const t of [0.2, 0.4, 0.6, 0.8]) for (const o of [5, 7, -5, -7]) if (!y) { await see(by(t, o)); await hit(...by(t, o)); y = (await n()).건물 > a.건물; } await check(y, '우물을 지음'); }
  { const a = await n(); await card('road', 'roads', 'road:demolish'); await see(mid); await hit(...mid); await T(200); await check((await n()).길 !== a.길, '길을 철거'); }
  // 성벽: 치 자동을 끄고 토성을 그은 뒤 시설을 하나씩
  await card('build', 'military', 'fort:toseong'); const auto = () => p.evaluate(() => [...document.querySelectorAll('.pk-line label')].find((e) => e.checkVisibility()).querySelector('input').checked), c0 = await auto();
  await p.locator('.pk-line label:visible').first().click(); ok(c0 && !await auto(), '성벽 선택지: 치 자동을 끔');
  let wall = null;
  for (const [x, z] of near(75, 200)) { const a = await n(); await card('build', 'military', 'fort:toseong'); await see([x, z]); await hit(x - 24, z); await hit(x + 24, z); await p.keyboard.press('Enter'); await T(150); if ((await n()).성벽 > a.성벽) { wall = await p.evaluate(() => { const q = state.forts.lines.at(-1).pts; return q[q.length >> 1]; }); break; } }
  await check(wall, '토성을 그음');
  if (wall) {
    await see(wall); const now = () => p.evaluate(() => JSON.stringify(state.forts.lines));
    for (const [id, name, at] of [['gate', '성문', [0, 5]], ['ongseong', '옹성', [0, 5]], ['chi', '치', [15, -15, 18]], ['stair', '등성 계단', [18, -18, 12, -12]], ['mangru', '망루', [6, -7]], ['moat', '해자', [0]], ['stakes', '목익', [0]], ['nokgak', '녹각', [0]], ['demolish', '성벽 허물기', [0, 8]]]) {
      const b = await now(); await card('build', 'military', `fort:${id}`);
      for (const dx of at) { await hit(wall[0] + dx, wall[1]); await T(120); if (await now() !== b) break; }
      await check(await now() !== b, name);
    }
  }
  // 비탈
  let bench = null;
  for (const [id, name] of [['grade', '땅 깎기'], ['terrace', '축대']]) {
    bench = null;
    const spots = await p.evaluate((l) => l.filter(([x, z]) => { const v = [[-7, -7], [7, -7], [7, 7], [-7, 7]].map(([a, b]) => terrain.heightAt(x + a, z + b)), d = Math.max(...v) - Math.min(...v); return d > 0.9 && d < 2.4; }), near(50, 260));
    for (const [x, z] of spots.slice(0, 14)) { const a = await n(); await card('build', 'farming', `earth:${id}`); await see([x, z], 70); for (const q of [[-7, -7], [7, -7], [7, 7], [-7, 7]]) await hit(x + q[0], z + q[1]); await p.keyboard.press('Enter'); await T(150); if ((await n()).비탈 > a.비탈) { bench = [x, z]; break; } }
    await check(bench, name);
  }
  if (bench) { const b = await p.evaluate(() => JSON.stringify(earth.list)); await card('build', 'farming', 'earth:demolish'); await see(bench, 70); await hit(...bench); await T(150); await check(await p.evaluate(() => JSON.stringify(earth.list)) !== b, '비탈 되돌리기'); }
  // 다리와 나루
  const banks = await p.evaluate(() => ferrySpots('small', 40).map((q) => q.shape.ends.map((e) => e.at)).sort((a, b) => Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) - Math.hypot(b[0][0] - b[1][0], b[0][1] - b[1][1])).slice(0, 12)), half = ([A, B]) => [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  let br = null;
  for (const q of banks) {
    const a = await n(); await card('road', 'bridges', 'bridge:build'); await see(half(q)); await hit(...q[0]); await hit(...q[1]); await T(150);
    const o = await p.evaluate(() => [...document.querySelectorAll('.pk-line [data-bridge]')].map((e) => [e.dataset.bridge, e.classList.contains('off')])), can = o.filter((x) => !x[1]); if (!can.length) continue;
    await line(`[data-bridge="${can.at(-1)[0]}"]`); const s0 = await on('.pk-line [data-snap]'); await line('[data-snap]'); const s1 = await on('.pk-line [data-snap]'); await line('[data-snap]');
    ok(o.length === 7 && await on(`.pk-line [data-bridge="${can.at(-1)[0]}"]`) && s0 !== s1 && await p.evaluate(() => { const l = document.querySelector('.pk-line'); return l.scrollWidth <= l.clientWidth + 1; }), `다리 선택지: 일곱 가지 · 직각 맞춤, 한 줄에서 안 잘림 (${can.at(-1)[0]})`);
    await line('[data-lay]'); await T(200); if ((await n()).다리 > a.다리) { br = await p.evaluate(() => { const b = bridges.list.at(-1); return [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2]; }); break; }
  }
  await check(br, '다리를 놓음');
  if (br) { const a = await n(); await card('road', 'bridges', 'bridge:demolish'); await see(br); await hit(...br); await T(200); await check((await n()).다리 < a.다리 || await p.evaluate(() => bridges.list.some((b) => b.take)), '다리를 허묾'); }
  let ferry = false;
  for (const q of banks) { const a = await n(); await card('road', 'bridges', 'building:ferry'); await see(half(q)); await hit(...q[0]); await hit(...q[1]); await T(200); if ((await n()).건물 > a.건물) { ferry = true; break; } }
  await check(ferry, '나루를 놓음');
}
module.exports = { look, hands };
