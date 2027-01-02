// 입력 회귀 테스트 (헤드리스 브라우저, 진짜 마우스 클릭·키 입력):
//   로비 → 새 게임 → 지역 고르기 → 시작 → 지면 클릭 → 관아 클릭(패널) → HUD 속도 단추 → 건물 고스트 띄우고 Esc
//   → 저장 → 로비 → 게임 불러오기 → 다시 관아 클릭
// 화면을 덮는 투명 층이 클릭을 가로채면 elementFromPoint 검사와 클릭 결과에서 바로 걸린다.
//
// 사용: npm run test:e2e   (빌드한 뒤 vite preview를 띄워 dist를 검사한다)
//       node scripts/e2e.cjs --url http://localhost:4173/Lord/   (이미 띄운 서버)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('--port', 4199));
let URL = arg('--url', null);
const BASE = process.env.VITE_BASE || '/Lord/';

const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? '  통과' : '  실패'} · ${msg}`); if (!cond) fails.push(msg); };

async function waitGame(p, timeout = 240000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      const ready = await p.evaluate(() => !!(window.state && window.game && window.cam) && !document.body.classList.contains('in-lobby') && !document.querySelector('.loading:not(.gone)'));
      if (ready) return true;
    } catch { /* 다시 읽는 중 */ }
    await p.waitForTimeout(500);
  }
  return false;
}

/** 화면 위 점: 맨 위 요소가 캔버스인가 */
const topIs = (p, x, y) => p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${e.className}` : 'null'; }, [x, y]);

/** 관아 화면 좌표 (지붕 높이쯤) */
async function gwanaScreen(p) {
  return p.evaluate(() => {
    const g = state.buildings.find((b) => b.defId === 'gwana');
    if (!g) return null;
    cam.lookAt(g.x, g.z);
    cam.setView({ distance: 45, pitch: 0.8, yaw: 0.3 }, false);
    cam.update(0);
    const v = cam.camera.position.clone().set(g.x, terrain.heightAt(g.x, g.z) + 2, g.z).project(cam.camera);
    return [Math.round((v.x * 0.5 + 0.5) * innerWidth), Math.round((-v.y * 0.5 + 0.5) * innerHeight)];
  });
}

async function clickGwana(p, label) {
  // 느린 CI에서는 시작 건물이 늦게 생긴다 — 관아가 생길 때까지 30초까지 기다린다
  let at = await gwanaScreen(p);
  for (let i = 0; i < 60 && !at; i++) { await p.waitForTimeout(500); at = await gwanaScreen(p); }
  ok(!!at, `${label}: 관아가 있음`);
  if (!at) return;
  await p.waitForTimeout(400);
  const top = await topIs(p, at[0], at[1]);
  ok(top.startsWith('CANVAS'), `${label}: 관아 자리 맨 위 요소가 캔버스 (${top})`);
  await p.mouse.click(at[0], at[1]);
  // 느린 CI(소프트웨어 렌더)에서는 패널이 몇 프레임 늦게 뜬다 — 5초까지 기다린다
  let shown = false;
  for (let i = 0; i < 25 && !shown; i++) {
    await p.waitForTimeout(200);
    shown = await p.evaluate(() => { const e = document.querySelector('.bpanel'); return !!e && !e.classList.contains('hidden') && e.textContent.includes('관아'); });
  }
  ok(shown, `${label}: 관아를 누르면 건물 패널이 열림`);
}

(async () => {
  let server = null;
  if (!URL) {
    // npx를 거치면 끌 때 npx만 꺼지고 서버가 남는다 — vite를 바로 띄운다
    server = spawn(process.execPath, [path.join(__dirname, '..', 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
    URL = `http://localhost:${PORT}${BASE}`;
    // 서버가 뜰 때까지 (최대 30초)
    for (let i = 0; i < 60; i++) {
      try { const r = await fetch(URL); if (r.ok) break; } catch { /* 아직 */ }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  // --part가 없으면 세 부분을 저마다 다른 브라우저로 나란히 돌리고 결과를 차례로 찍는다
  if (arg('--part', 'all') === 'all') {
    // 한꺼번에 둘까지만: 더 띄우면 CI에서 프레임 하나가 5초씩 걸려 누른 글쇠를 놓친다
    const parts = ['lobby', 'game', 'open', 'korea', 'tutorial', 'sizes', 'look', 'hands'], runs = [], one = (part) => new Promise((done) => {
      const c = spawn(process.execPath, [__filename, '--url', URL, '--part', part]); let out = '';
      c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
      c.on('close', (code) => done({ out, code }));
    });
    await Promise.all([0, 1].map(async () => { while (parts.length) runs.push(await one(parts.shift())); }));
    for (const q of runs) console.log(q.out);
    if (server) server.kill();
    process.exit(runs.every((q) => q.code === 0) ? 0 : 1);
  }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  // 창 크기를 바꾼 뒤 화면 틀(ui/frame)이 그 크기에 맞고 장이 세 번 지날 때까지 (부대 막대 자리는 크기 관찰로 한 장 뒤에 정해진다).
  // CPU로 그리는 CI는 1초에 두 장이라 정한 시간만 기다리면 옛 자리를 잰다. 10초 안에 안 맞으면 까닭을 돌려준다
  await p.addInitScript(() => { window.settled = async (w, h) => {
    const t = performance.now(), ms = () => Math.round(performance.now() - t), fw = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fw')), want = Math.min(w, h * 16 / 9);
    while (Math.abs(fw() - want) > 2) { if (ms() > 10000) return `${w}×${h}: 화면 틀이 창 크기를 안 따라감 (${fw()}, 창 ${innerWidth}×${innerHeight})`; await new Promise((r) => setTimeout(r, 20)); }
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    window.settleMax = Math.max(window.settleMax ?? 0, ms()); return '';
  }; });
  p.setDefaultTimeout(90000);   // 화면을 CPU로 그리는 CI에서는 한 번 누르는 데 30초를 넘기기도 한다
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const logs = [], T0 = Date.now(); p.on('console', (m) => { if (logs.length < 40) logs.push(`${((Date.now() - T0) / 1000).toFixed(0)}초 ${m.type()} ${m.text().slice(0, 200)}`); });
  /** 실패했을 때 까닭을 찾을 단서: 프레임 빠르기 · 화면 상태 · 콘솔 · 사진 */
  const clues = async () => {
    try {
      console.log('  단서 ' + JSON.stringify(await Promise.race([p.evaluate(() => new Promise((done) => {
        let n = 0; const t = performance.now(), end = () => done({ frames5s: n, ms: Math.round(performance.now() - t), at: Math.round(t), vis: document.visibilityState, cores: navigator.hardwareConcurrency, perf: JSON.parse(localStorage.getItem('sangryang.settings') || '{}').perf, body: document.body.className, err: document.querySelector('.err-win')?.innerText, top: document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.className });
        const f = () => { n++; if (performance.now() - t < 5000) requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(end, 5000);
      })), new Promise((r) => setTimeout(() => r('쪽이 40초 동안 답하지 않음'), 40000))])));
    } catch (e) { console.log(`  단서 없음 ${e.message}`); }
    console.log(`  콘솔\n    ${logs.join('\n    ')}`);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: path.join(process.env.E2E_SHOTS, `${arg('--part', 'all')}.png`), timeout: 60000 }).catch(() => {});
  };
  try {
    // --part game | korea | sizes: 서로 기대지 않는 세 부분을 따로 (나란히 돌려 시간 줄이기). 없으면 모두
    const part = arg('--part', 'all');
    // 성능 재기: 주소에 ?perf=1만 붙여도 바로 돌고, 재는 화면은 자동 저장을 하지 않는다. 게임 안에서는 F3 → [지금 마을 재기]
    if (part === 'perf' || part === 'all') {
      console.log('성능 재기');
      await p.goto(`${URL}?perf=1`); ok(await waitGame(p), '?perf=1만으로 게임이 바로 열림');
      await p.waitForFunction(() => document.querySelectorAll('.perf-box td').length >= 13, null, { timeout: 120000 });
      const r = await p.evaluate(() => { const c = [...document.querySelectorAll('.perf-box td')].map((e) => e.textContent); return { n: document.querySelectorAll('.perf-box th').length, c: c.slice(0, 4), info: document.querySelector('.perf-info').textContent, bg: getComputedStyle(document.querySelector('.perf-box')).backgroundColor }; });
      ok(r.n === 13 && r.c[0] === '초반' && Number(r.c[2]) > 0, `첫 장면을 재서 표에 적음 (${r.c.join(' ')})`);
      ok(['그래픽카드', '창 크기', '픽셀 비율', '화질', '버전'].every((k) => r.info.includes(k)), '컴퓨터 형편이 표에 있음');
      const autos = () => p.evaluate(() => Object.keys(localStorage).filter((k) => /a[123]/.test(k)).length);
      const was = await autos();
      await p.evaluate(() => { game.speed = 1; autoSave.season = -1; autoSave.real = -1e9; autoSave.tick(); });
      ok(!(await p.evaluate(() => autoSave.busy)) && (await autos()) === was, '재는 화면은 자동 저장을 하지 않음');
      await p.goto(`${URL}?open=100&region=honam&seed=7`); await waitGame(p); await p.waitForTimeout(500);
      if (!(await p.isVisible('.debug'))) await p.keyboard.press('F3');
      await p.click('.debug .btn'); await p.waitForSelector('.perf-foot .btn', { timeout: 60000 });
      await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await p.click('.perf-foot .btn');
      const t = await p.evaluate(() => navigator.clipboard.readText());
      ok(/^그래픽카드: /.test(t) && /\| 지금 마을 \| 1 \|/.test(t), 'F3 [지금 마을 재기]의 표를 복사함');
      const j = await p.evaluate(() => { const t0 = performance.now(); while (performance.now() - t0 < 300); return new Promise((r) => setTimeout(() => r(document.querySelector('.debug-jams').textContent), 2500)); });
      ok(/끊김 최근 \d+개/.test(j) && /ms \(\d+틱\)/.test(j), `끊김이 이름과 함께 남음 (${j.slice(0, 90)})`);
    }
    // game = 기본 크기(1/50) · open = 같은 차례를 가장 작은 지도(1/100)의 다른 지역에서
    if (part === 'game' || part === 'open') {
    const open = part === 'open';
    console.log(open ? '1. 로비 → 새 게임 (작게)' : '1. 로비 → 새 게임');
    await p.goto(URL, { waitUntil: 'commit' });
    await p.waitForSelector('.lobby-item', { timeout: 180000 });
    await p.waitForTimeout(1500);
    await p.getByText('새 게임', { exact: true }).click();
    await p.waitForSelector('.korea-region', { timeout: 30000 });
    await p.locator('.korea-tag').nth(open ? 6 : 0).click();
    ok(await p.locator('.region-start').isEnabled(), '지역 이름표를 눌러 지역을 고름');
    if (open) await p.selectOption('.world-size', 'small');
    await p.locator('.region-start').click({ noWaitAfter: true }); // 세상을 다시 세우며 페이지를 다시 읽는다 — 느린 CI에서 클릭이 30초 넘게 기다리지 않게 (열림은 waitGame이 240초까지 본다)
    ok(await waitGame(p), '새 게임이 열림');
    await p.waitForTimeout(2000);

    console.log('2. 지면 클릭');
    const W = 1200, H = 760;
    for (const [x, y] of [[W / 2, H / 2], [W * 0.3, H * 0.4], [W * 0.7, H * 0.6]]) {
      const top = await topIs(p, x, y);
      ok(top.startsWith('CANVAS'), `화면 ${x},${y} 맨 위 요소가 캔버스 (${top})`);
    }
    await p.mouse.click(W * 0.25, H * 0.75);
    ok((await p.evaluate(() => inputMode())) === 'default', '지면을 눌러도 기본 입력 모드');

    console.log('3. 관아 클릭 → 패널');
    await clickGwana(p, '새 게임');

    ok(await p.evaluate((den) => state.open === den && !!korea && state.nodes.length > 600 && state.veins.length > 0 && state.habitats.length > 3, open ? 100 : 50), '한반도 지도 위에 나무·광맥·서식 구역이 있음');
    const pg = await p.evaluate(() => pagedTest());
    ok(pg.cells > 0 && !pg.cellDiff && pg.found > 40 && !pg.pathDiff, `땅 격자를 조각으로 나눠도 막힌 칸과 길찾기가 같음 (${JSON.stringify(pg)})`);

    const wt = await p.evaluate(() => waterTest());
    ok(wt.shape.fords > 100 && !wt.shape.bad.length, `여울 ${wt.shape.fords}곳이 모두 얕고 양쪽 물가로 이어짐 (가장 깊은 곳 ${wt.shape.deepest}m) ${wt.shape.bad.join()}`);
    ok(wt.path.tried > 0 && !wt.path.bad.length, `고을 안 여울 ${wt.path.tried}곳: 사람은 건너고, 수레와 큰물 때는 못 건넘 ${wt.path.bad.join()}`);

    const bt = await p.evaluate(() => bridgeTest());
    ok(Object.keys(bt.built).length >= 5 && !bt.bad.length, `다리 ${JSON.stringify(bt.built)}: 길과 이어지고 규칙대로 건너며, 허물면 처음으로 돌아감 ${bt.bad.join()}`);
    const bw = await p.evaluate(() => bridgeWorkTest());
    ok(bw.stages.length >= 4 && !bw.bad.length, `다리 공사: ${bw.stages.join(' → ')} (일꾼 ${bw.men}), 큰물에 멈추고 불러와도 이어짐 ${bw.bad.join()}`);

    const sn = await p.evaluate(() => seasonTest());
    ok(sn && !sn.bad.length && sn.washed === 2 && sn.relaid === 4, `계절 ${sn?.days}일: 큰물 ${sn?.floods}번, 섶다리 떠내려감 ${sn?.washed} · 걷음 ${sn?.stowed} · 가을에 다시 놓음 ${sn?.relaid}, 새로 든 통나무 ${sn?.wood.join('↔')}, 나루 빠르기 ×${sn?.slow} ${sn?.bad.join()}`);

    const fy = await p.evaluate(() => ferryTest()), sm = fy.info.small, lg = fy.info.large;
    ok(!fy.bad.length && (sm.번 >= 3 || sm === '자리 없음') && (lg.번 >= 3 || lg === '자리 없음'), `나루: 작은 배 ${JSON.stringify(sm)}, 큰 배 ${JSON.stringify(lg)} ${fy.bad.join()}`);

    const tr = await p.evaluate(() => trafficTest());
    ok(!tr.bad.length && tr.info.가장긴줄 > 2, `한 줄 다리에서 비켜 주기 · 물 건너 길 연결 · 물가에서 서기: ${JSON.stringify(tr.info)} ${tr.bad.join()}`);

    const wr = await p.evaluate(() => warTest(3));
    ok(!wr.bad.length && Object.keys(wr.헐기).length >= 4, `다리 전쟁: ${JSON.stringify(wr)}`);

    console.log('4. HUD 단추');
    await p.locator('[data-dock="map"]').click(); await p.locator('[data-tab="view"]').click(); await p.locator('[data-pick="view:river"]').click();
    ok(await p.evaluate(() => waterView.on && waterView.group.visible && waterView.group.children.length === 2), '물길 단추로 물길 보기가 켜짐');
    await p.locator('[data-pick="view:river"]').click();
    ok(!(await p.evaluate(() => waterView.group.visible)), '물길 보기가 꺼짐');
    // 선택 창: 표에 있던 단추가 모두 카드로 있고, 누르면 그 도구가 켜지며 한 줄로 접힌다. Esc로 다시 펼쳐진다
    const menu = await p.evaluate(async () => {
      const want = {
        roads: 'road:small road:medium road:large road:upgrade road:demolish', bridges: 'bridge:build building:ferry building:ferry_large bridge:demolish',
        housing: 'plot:commoner plot:gentry building:choga_house building:anchae building:sarangchae', farming: 'plot:dryfield plot:paddy plot:hwajeon earth:terrace earth:grade earth:demolish',
        production: 'plot:work building:lumber_camp building:quarry building:clay_pit building:hunting_lodge building:fishing_hut building:mine', storage: 'building:storehouse building:granary', public: 'plot:public building:well building:seodang',
        military: 'building:yeonmujang fort:mokchaek fort:mokchaekEarth fort:toseong fort:seokseong fort:gate fort:ongseong fort:chi fort:stair fort:mangru fort:moat fort:stakes fort:nokgak fort:demolish',
        korea: 'map:korea', view: 'view:land view:fish view:river view:vein view:owner view:plots',
      }, bad = []; let n = 0;
      const q = (s) => document.querySelector(s), key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
      const lock = pickWin.lockOf; pickWin.lockOf = () => '';
      for (const m of ['road', 'build', 'map']) {
        openMenu(m);
        for (const tab of [...document.querySelectorAll('.pk-tab')].map((e) => e.dataset.tab)) {
          q(`[data-tab="${tab}"]`).click();
          const ids = [...document.querySelectorAll('.pk-card')].map((e) => e.dataset.pick);
          if (ids.join(' ') !== want[tab]) bad.push(`${tab}: ${ids.join(' ')}`);
          for (const id of ids) {
            n++;
            if (id === 'map:korea') { q(`[data-pick="${id}"]`).click(); if (!campaignMap.on) bad.push('팔도 지도가 안 열림'); campaignMap.hide(); openMenu(m); continue; }
            if (id.startsWith('view:')) { for (const on of [true, false]) { q(`[data-pick="${id}"]`).click(); if (q(`[data-pick="${id}"]`).classList.contains('on') !== on) bad.push(`${id} ${on}`); } continue; }
            q(`[data-pick="${id}"]`).click();
            const on = Object.keys(TOOLS).filter((k) => TOOLS[k].active);
            if (on.length !== 1 || pickWin.active !== id || q('.pk-line').classList.contains('hidden') || !q('.pk-body').classList.contains('hidden')) bad.push(`${id}: ${on.join('+')} ${pickWin.active}`);
            key('Escape');
            if (pickWin.active || q('.pk-body').classList.contains('hidden')) bad.push(`${id}: Esc 뒤 안 펼쳐짐`);
          }
        }
        key('Escape'); if (!q('.pick').classList.contains('hidden') || pause.isOpen) bad.push(`${m}: Esc로 안 닫힘`);
      }
      pickWin.lockOf = lock;
      return { bad, n };
    });
    ok(!menu.bad.length && menu.n === 53, `선택 창 카드 ${menu.n}개가 모두 작동${menu.bad.length ? ': ' + menu.bad.slice(0, 5).join(' / ') : ''}`);
    for (const d of ['road', 'build', 'map', 'book', 'gear']) await p.locator(`[data-dock="${d}"]`).click();
    ok(await p.evaluate(() => document.querySelectorAll('.dock .on').length === 1 && settingsPanel.open && !book.open && document.querySelector('.pick').classList.contains('hidden')), '둥근 단추의 창은 한 번에 하나만');
    await p.locator('[data-dock="gear"]').click(); ok(await p.evaluate(() => !settingsPanel.open && !document.querySelector('.dock .on')), '다시 누르면 닫힘');
    // 사전: 글쇠 셋, 갈래, 찾기(치는 글자가 단축키로 새지 않게), 링크, 새 소식 점
    const at = () => p.evaluate(() => ({ book: book.open, tab: book.showing, news: notices.open, tech: researchPanel.open, title: document.querySelector('.bk-page h2')?.textContent, speed: game.speed, dot: document.querySelector('[data-dock="book"] .dot').classList.contains('new') })), bb = [];
    const want = async (o, why) => { const a = await at(); for (const k in o) if (a[k] !== o[k]) bb.push(`${why}: ${k} ${a[k]}`); };
    await p.evaluate(() => toast('<b>시험</b> 새 소식', 0.1)); await want({ dot: true }, '새 소식');
    await p.keyboard.press('h'); await want({ book: true, tab: 'keys' }, 'H'); if (await p.evaluate(() => document.querySelector('.toasts').offsetHeight)) bb.push('알림이 사전을 가림');
    await p.keyboard.press('t'); await want({ book: false, tech: true }, 'T'); await p.keyboard.press('Escape'); await want({ tech: false }, 'T Esc');
    await p.keyboard.press('n'); await want({ news: true, dot: false }, 'N'); await p.keyboard.press('n'); await want({ news: false }, 'N 다시');
    await p.locator('[data-dock="book"]').click(); await p.locator('[data-booktab="building"]').click(); await want({ book: true, tab: 'building' }, '건물 갈래');
    const sp = (await at()).speed; await p.locator('[data-find]').click(); await p.keyboard.type('채석'); await want({ title: '채석장', book: true, speed: sp }, '찾기');
    await p.locator('.bk-page [data-link="resource:stone"]').first().click(); await want({ title: '석재', tab: 'resource' }, '링크');
    await p.locator('[data-find]').click(); await p.keyboard.type('bt1'); await want({ book: true, tech: false, speed: sp }, '찾는 글이 단축키로 샘');
    await p.keyboard.press('Escape'); await want({ book: true }, '찾기 Esc'); await p.keyboard.press('Escape'); await want({ book: false }, '사전 Esc');
    for (const [b, k] of [['research', 'tech'], ['news', 'news']]) { await p.locator('[data-dock="book"]').click(); await p.locator(`.book [data-${b}]`).click(); await want({ book: false, [k]: true }, `사전 위쪽 ${b}`); await p.keyboard.press('Escape'); }
    const blank = await p.evaluate(() => { openMenu('book'); const out = []; for (const t of document.querySelectorAll('[data-booktab]')) { t.click(); for (const id of [...document.querySelectorAll('[data-entry]')].map((e) => e.dataset.entry)) { document.querySelector(`[data-entry="${id}"]`).click(); const g = document.querySelector('.bk-page'); if (!g.querySelector('h2')?.textContent || g.scrollWidth > g.clientWidth + 1) out.push(id); } } openMenu(null); return out; });
    ok(!bb.length && !blank.length, `사전: H·T·N, 찾기, 링크, 새 소식 점, 모든 항목${[...bb, ...blank].length ? ': ' + [...bb, ...blank].slice(0, 6).join(' / ') : ''}`);
    await p.locator('[data-s="4"]').click();
    ok((await p.evaluate(() => game.speed)) === 4, '4배속 단추로 속도 4');
    await p.keyboard.press('3'); ok((await p.evaluate(() => game.speed)) === 8, '글쇠 3으로 속도 8');
    const top = await p.evaluate(() => { const g = (q) => document.querySelector(q).textContent; return { date: g('.hd-text'), res: document.querySelectorAll('.hud-top .hr').length, art: document.querySelectorAll('.hd-season .season-art').length }; });
    ok(/^\d+년 \d+월$/.test(top.date) && top.res === 11 && top.art === 1, `위쪽 상자: ${JSON.stringify(top)}`);
    await p.hover('[data-rr="wood"]'); ok(/목재|나무/.test(await p.locator('.res-tip h4').first().textContent()), '자원에 올리면 이름이 크게');
    await p.locator('[data-s="1"]').click({ force: true });
    ok((await p.evaluate(() => game.speed)) === 1, '정배속 단추로 속도 1');

    console.log('5. 건물 고스트 → Esc');
    // F4 개발 도구 (닫혀 있으면 F4로 연다 — 키보드 입력 확인을 겸한다)
    const devHidden = () => p.evaluate(() => dev.el.classList.contains('hidden'));
    if (await devHidden()) await p.keyboard.press('F4');
    else { await p.keyboard.press('F4'); ok(await devHidden(), 'F4로 개발 도구가 닫힘'); await p.keyboard.press('F4'); }
    ok(!(await devHidden()), 'F4로 개발 도구가 열림');
    const tab = p.locator('.dbg-tabs .btn', { hasText: '건물 짓기' });
    if (!(await tab.evaluate((e) => e.classList.contains('on')))) await tab.click();
    await p.locator('[data-spawn="well"]').first().click();
    ok(await p.evaluate(() => placer.active), '건설 메뉴로 고스트가 뜸');
    await p.mouse.move(W / 2, H / 2);
    await p.keyboard.press('Escape');
    ok(!(await p.evaluate(() => placer.active)) && (await p.evaluate(() => inputMode())) === 'default', 'Esc로 고스트가 꺼지고 기본 모드');
    await p.keyboard.press('KeyT');
    ok((await p.evaluate(() => inputMode())) === 'research', 'T로 발전표가 열림 (입력 모드: research)');
    await p.keyboard.press('Escape');
    ok((await p.evaluate(() => inputMode())) === 'default', 'Esc로 발전표가 닫히고 기본 모드');
    // 도구는 한 번에 하나, 점을 찍다가도 Esc 한 번이면 기본 모드
    const modes = await p.evaluate(() => {
      const key = (code, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, ...o }));
      const on = () => Object.keys(TOOLS).filter((k) => TOOLS[k].active);
      const start = {
        road: () => pick('road:large'), plot: () => pick('plot:commoner'), fort: () => pick('fort:mokchaek'), earth: () => pick('earth:terrace'),
        demolish: () => pick('road:demolish'), place: () => placer.start('well'),
      };
      const bad = [], ids = Object.keys(start);
      for (const a of ids) for (const b of ids) {
        if (a === b) continue;
        resetInput(); start[a](); start[b]();
        if (on().length !== 1) bad.push(`${a}→${b}: ${on().join('+') || '없음'}`);
        if (roadTool.active) roadTool.ctrl.push([0, 0]); if (fortTool.active) fortTool.ctrl.push([0, 0]);
        key('Escape');
        if (inputMode() !== 'default' || on().length) bad.push(`${a}→${b} Esc 뒤 ${inputMode()}`);
      }
      // 창: 설정·소식·조작법 → Esc로 닫힘, 그다음 Esc는 멈춤 메뉴
      settingsPanel.toggle(true); notices.toggle(true); key('KeyH'); key('Escape');
      if (settingsPanel.open || notices.open || book.open) bad.push('Esc로 창이 안 닫힘');
      if (pause.isOpen) bad.push('창을 닫는 Esc가 멈춤 메뉴까지 엶');
      key('KeyA', { ctrlKey: true }); if (cam.keys.has('KeyA')) bad.push('Ctrl+A가 화면을 옮김');
      // 알림 묶기
      const n0 = notices.entries.length; for (let i = 0; i < 5; i++) toast(`<b>시험 ${i}</b> 알림 ${i}건`, 0.1);
      const e = notices.entries[0]; if (e.n !== 5 || notices.entries.length !== n0 + 1) bad.push(`알림 묶기 ${e.n} ${notices.entries.length - n0}`);
      return bad;
    });
    ok(!modes.length, `도구 갈아타기·Esc·창 닫기·알림 묶기${modes.length ? ': ' + modes.slice(0, 5).join(' / ') : ''}`);
    // 자동 화질: 처음 값이고, 느린 장을 넣으면 그리기 값이 차례로 바뀌며, 다른 화질을 고르면 바로 따른다
    const auto = await p.evaluate(() => {
      const now = () => [renderer.getPixelRatio(), rig.sun.shadow.mapSize.x, buildings.veryFar].join('/'), pick = (v) => { settingsPanel.toggle(true); document.querySelector(`[data-set="quality"][data-v="${v}"]`).click(); settingsPanel.toggle(false); };
      const first = JSON.parse(localStorage.getItem('sangryang.settings') ?? '{}').quality ?? 'auto', out = [];
      game.running = false; pick('high'); out.push(now()); pick('auto'); out.push(now());
      let t = 0, was = 0; while (t < 400000 && autoQuality.level < 2) { t += 30; autoQuality.frame(t, 30 - autoQuality.level, 5); if (autoQuality.level !== was) { was = autoQuality.level; out.push(now()); } }
      const kept = JSON.parse(localStorage.getItem('sangryang.settings')).autoLevel;
      pick('mid'); out.push(now()); pick('auto'); out.push(now()); game.start();
      return { first, kept, out: out.join(' → ') };
    });
    ok(auto.first === 'auto' && auto.kept === 2 && auto.out === '1/2048/200 → 1/2048/200 → 1/1024/200 → 1/1024/130 → 1/1024/200 → 1/2048/200', `자동 화질: 처음 값 ${auto.first}, 기억한 단계 ${auto.kept}, ${auto.out}`);
    // 창을 모두 띄워도 서로 겹치거나 잘리지 않고, 글자는 12px 이상 (16:9와 넓은 화면)
    const laps = [];
    await p.evaluate(() => { window.render0 = renderer.render; renderer.render = () => {}; });   // 자리를 재는 동안은 3D를 쉰다 (큰 창을 CPU로 그리면 한 장에 몇 초)
    await p.evaluate(() => { const b = state.buildings.find((q) => !q.faction); select(b.uid); tutorial.go(1); const Q = (s) => document.querySelector(s); window.siege0 = [Q('.siegepanel').firstChild.innerHTML, Q('.squad-bar').innerHTML];
      Q('.siegepanel').classList.remove('hidden'); Q('.siegepanel').firstChild.innerHTML = '<div class="bp-row"><span>비제</span><b>만드는 중</b></div>'.repeat(9); Q('.squad-bar').classList.remove('hidden'); Q('.squad-bar').innerHTML = '<b>1분대</b>' + '<button class="btn">돌아가기</button>'.repeat(7); });
    for (const [w, h, ui] of [[1280, 720, 1], [1920, 1080, 1], [2560, 1440, 1], [3440, 1440, 1], [1920, 1080, 1.3]]) {
      await p.setViewportSize({ width: w, height: h });
      laps.push(...await p.evaluate(async ([w, h, ui]) => {
        const out = []; setSetting('uiScale', ui); const late = await settled(w, h); if (late) return [late];
        for (const m of ['', 'build', 'line', 'book']) {
          openMenu(m === 'line' ? null : m || null); if (m === 'line') pick('plot:commoner'); if (m !== 'book') notices.toggle(true); document.querySelector('.alarm-bar').classList.add('on'); for (const t of ['가', '나', '다']) toast(`<b>${t}</b> 알림 ${t.repeat(12)}`, 60);
          await settled(w, h);
          const R = ['.hud-top', '.hud-date', ...(m === 'book' ? ['.book'] : ['.bpanel:not(.hidden)', '.tut', '.news', '.siegepanel']), '.korea-mini', '.dock', '.pick', '.squad-bar', '.alarm-bar', '.toasts'].map((q) => [q, document.querySelector(q)?.getBoundingClientRect()]).filter(([, r]) => r?.width && r.height);
          for (const [q, r] of R) if (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1) out.push(`${w}×${h} ${ui} ${m}: ${q} 밖`);
          R.forEach(([q, a], i) => R.slice(i + 1).forEach(([k, b]) => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${w}×${h} ${ui} ${m}: ${q}와 ${k}`); }));
          for (const e of document.querySelectorAll('.ui-frame *')) if (e.checkVisibility() && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(e).fontSize) * (e.currentCSSZoom ?? 1) < 11.9) { out.push(`${w}×${h} ${ui} ${m}: 작은 글자 ${e.className || e.tagName} "${e.textContent.slice(0, 8)}"`); break; }
        }
        return out;
      }, [w, h, ui]));
    }
    await p.evaluate(() => { setSetting('uiScale', 1); openMenu(null); notices.toggle(false); tutorial.stop(); select(null); const Q = (s) => document.querySelector(s); Q('.alarm-bar').classList.remove('on'); Q('.siegepanel').classList.add('hidden'); Q('.squad-bar').classList.add('hidden'); [Q('.siegepanel').firstChild.innerHTML, Q('.squad-bar').innerHTML] = window.siege0; });
    ok(!laps.length, `창이 서로 겹치지 않음 (다섯 크기)${laps.length ? ': ' + laps.slice(0, 6).join(' / ') : ''}`);
    // 작은 화면·큰 글자에서도 창이 화면 안에
    const fits = [];
    for (const [w, h, ui] of [[W, H, 1], [1024, 640, 1], [1280, 720, 1.3], [1920, 1080, 1.3], [3440, 1440, 1]]) {
      await p.setViewportSize({ width: w, height: h });
      fits.push(...await p.evaluate(async ([w, h, ui]) => {
        setSetting('uiScale', ui); settingsPanel.toggle(true); notices.toggle(true); openMenu('book'); settingsPanel.toggle(true); notices.toggle(true);
        const b = state.buildings.find((q) => !q.faction); if (b) select(b.uid);
        const late = await settled(w, h), out = late ? [late] : [];
        for (const q of ['.hud-top', '.hud-date', '.settings', '.news', '.book', '.bpanel:not(.hidden)', '.dock', '.pick']) { const e = document.querySelector(q); if (!e) continue; const r = e.getBoundingClientRect(); if (r.width && (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1)) out.push(`${w}×${h} ${ui}: ${q} ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`); }
        select(null); settingsPanel.toggle(false); notices.toggle(false); openMenu(null); setSetting('uiScale', 1);
        return out;
      }, [w, h, ui]));
    }
    console.log(`  창 크기를 바꾸고 맞춰지기까지 가장 길게 ${await p.evaluate(() => window.settleMax)}ms`);
    await p.evaluate(() => { renderer.render = window.render0; });
    await p.setViewportSize({ width: W, height: H });
    ok(!fits.length, `창이 모두 화면 안에 (1024×640, 글자 130%)${fits.length ? ': ' + fits.join(' / ') : ''}`);
    await p.mouse.move(W / 2, H / 2);
    await p.mouse.wheel(0, -400);
    await p.waitForTimeout(300);

    const joint = await p.evaluate(() => { const r = wallJointCheck([4242], true); return { n: r.rows.length, bays: r.rows.reduce((s, x) => s + x['칸'], 0), total: r.total, where: r.where.slice(0, 3) }; });
    ok(joint.total === 0 && joint.bays > 400, `벽 맞물림 검사 ${joint.n}종 ${joint.bays}칸 경고 ${joint.total}${joint.total ? ': ' + joint.where.join(' / ') : ''}`);

    console.log('5-2. 비탈 다루기 (축대 · 땅 깎기 · 높은 기단 · 화전 · 계단식 논밭)');
    const ew = await p.evaluate(() => {
      const auto = crew.autoSupply, speed = game.speed, H = (x, z) => terrain.heightAt(x, z), used = [];
      crew.autoSupply = true; game.speed = 0;
      // 비탈 g0~g1인 빈 네모 (가로 w · 오르막 d)
      const find = (w, d, g0, g1, ok) => {
        for (let r = 20; r < 460; r += 4) for (let a = 0; a < 6.28; a += 0.15) {
          const x = Math.cos(a) * r, z = Math.sin(a) * r;
          if (!terrain.inBounds(x, z, 50) || used.some((q) => Math.hypot(q[0] - x, q[1] - z) < 45)) continue;
          const gx = (H(x + 8, z) - H(x - 8, z)) / 16, gz = (H(x, z + 8) - H(x, z - 8)) / 16, g = Math.hypot(gx, gz);
          if (g < g0 || g > g1) continue;
          const u = [gx / g, gz / g], v = [-u[1], u[0]], P = (s, t) => [x + v[0] * s + u[0] * t, z + v[1] * s + u[1] * t];
          const quad = [P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2)], res = ok(quad, x, z, Math.atan2(-u[0], -u[1]));
          if (res) { used.push([x, z]); return res; }
        }
        return null;
      };
      const out = {};
      const works = (kind, w, d, g0, g1) => {
        const pl = find(w, d, g0, g1, (q) => { const e = earth.plan(kind, q); return e.ok ? e : null; });
        if (!pl) return '자리 없음';
        const why = faction.buildEarth(pl); if (why) return why;
        const k = earth.list[earth.list.length - 1];
        for (let i = 0; i < 40000 && !earth.done(k); i++) earth.update(0.5);
        const b = pl.benches[0], c = b.poly.reduce((a, q) => [a[0] + q[0] / b.poly.length, a[1] + q[1] / b.poly.length], [0, 0]);
        return earth.done(k) && Math.abs(H(c[0], c[1]) - b.y) < 0.05 && terrain.slopeAt(c[0], c[1]) < 0.05 ? 'ok' : '평평하지 않음';
      };
      out.terrace = works('terrace', 14, 9, 0.2, 0.36);
      out.grade = works('grade', 16, 12, 0.08, 0.2);
      const def = Registry.building('choga_house'), vid = def.variants[0].id;
      const pod = find(14, 12, 0.17, 0.5, (q, x, z, rot) => { const fp = occupancy.footprint(def, vid, 3, x, z, rot); if (occupancy.evaluate(fp).ok) return null; const e = occupancy.evaluate(fp, -1, { podium: true }); return e.ok && e.podium ? { fp, e } : null; });
      if (pod) { const b = build('choga_house', vid, 3, pod.fp, pod.e.baseY, pod.e.podium); out.podium = construction.stages(b).find((s) => s.id === 'foundation').materials.stone > def.stages.find((s) => s.id === 'foundation').materials.stone ? 'ok' : '석재가 늘지 않음'; } else out.podium = '자리 없음';
      const field = (type, g0, g1) => find(18, 14, g0, g1, (q) => { const s = plots.quadShape(q, [], false, true); return s.shape && !s.reason && (type === 'hwajeon' || earth.needsTerrace(s.shape.poly, type)) && plots.evaluate(s.shape.poly, type).ok ? plots.create(type, s.shape) : null; });
      const had = state.research.done.includes('terrace_field');
      if (!had) out.locked = field('dryfield', 0.36, 0.5) ? '연구 없이 됨' : 'ok';
      const sw = field('hwajeon', 0.36, 0.7);
      if (sw) { for (let i = 0; i < 2000 && sw.swid?.s !== 'ok'; i++) swidden.update(5); const f0 = sw.swid.fert; swidden.harvested(sw); out.swidden = sw.swid.s === 'ok' && sw.swid.fert < f0 ? 'ok' : '땅심이 줄지 않음'; } else out.swidden = '자리 없음';
      state.research.done.push('terrace_field');
      const tf = field('dryfield', 0.36, 0.5), tw = tf && earth.ofPlot(tf.id);
      if (tw) { for (let i = 0; i < 80000 && !earth.done(tw); i++) earth.update(0.5); out.field = earth.done(tw) && tw.benches.length >= 3 ? 'ok' : '계단이 안 됨'; } else out.field = '자리 없음';
      crew.autoSupply = auto; game.speed = speed;
      return { out, n: earth.list.length };
    });
    for (const [k, v] of Object.entries(ew.out)) ok(v === 'ok', `${{ terrace: '축대가 완공되고 위가 평평함', grade: '땅 깎기가 완공되고 평평함', podium: '비탈의 집이 높은 기단으로 지어지고 석재가 더 듦', locked: '연구 전에는 가파른 밭을 못 만듦', swidden: '화전을 태워 밭이 되고 거두면 땅심이 줆', field: '계단식 논밭이 완공됨' }[k]} (${v})`);

    console.log('5-3. 산악 지역 보완');
    const hl = await p.evaluate(() => {
      const hill = ['gwanbuk', 'gwandong'].includes(state.region), min = plots.minArea('commoner');
      // 고갯길 방어: 관문 앞의 지키는 병사 · 관문에서 먼 병사
      const ps = world.land.places.find((q) => q.kind === 'pass'), g = { x: ps.x - world.home.ox, z: ps.z - world.home.oz }, at = (x, z) => combat.shelter({ x, z, faction: undefined });
      return { hill, min, near: g ? at(g.x, g.z) : null, far: g ? at(g.x > 0 ? g.x - 400 : g.x + 400, g.z > 0 ? g.z - 400 : g.z + 400) : null };
    });
    ok(hl.hill ? hl.min === 64 && hl.near > 1.05 && hl.far === 1 : hl.min === 80 && (hl.near ?? 1) === 1, `부지 최소 넓이·고갯길 방어가 지역에 맞음 (민가 ${hl.min}㎡ · 관문 앞 ×${hl.near} · 멀리 ×${hl.far})`);

    console.log('5-4. 행군과 국경');
    const mc = await p.evaluate(() => {
      const C = camp(), c = C.c, sp = game.speed; game.speed = 0; while (!world.marches.step(1e9));
      const ids = Object.keys(c.regions); let ways = 0;
      const rivers = { n: 0, dry: 0, kinds: {} };
      for (const a of ids) for (const b of ids) { const w = a !== b && world.march(...world.hallAt(a), b); if (!w) continue; ways++; for (const q of w.cross) { rivers.n++; rivers.kinds[q.kind] = (rivers.kinds[q.kind] ?? 0) + 1; if (world.t.river(q.x, q.z).edge >= 0) rivers.dry++; } }
      const foe = world.neighbors(c.active).find((r) => c.regions[r].owner && r !== 'jeju'), o = c.regions[foe].owner;
      const over = C.crossed; C.aiDeclare(o, c.player);
      const a = C.raiseArmy(o, foe, { podol: 12 }, 200, 'attack', c.active), from = armyAt(a); let far = 0, h = 0;
      C.hooks.armyArrives = () => true;   // 실제 병사로 바뀌는 것은 여기서 보지 않는다
      for (; h < 24 * 25 && c.armies.includes(a); h++) { C.advance(c.last + 1 / 24 + 1e-6); while (C.pending) C.advance(c.last); if (a.route) { const q = armyAt(a); far = Math.max(far, Math.hypot(q.x - from.x, q.z - from.z)); } }
      const r = { ways, rivers, foe, days: +(h / 24).toFixed(1), far: Math.round(far), crossed: C.crossed - over, here: a.at === c.active, warn: c.log.some((l) => l.text.includes('국경')) };
      c.armies = c.armies.filter((x) => x !== a); game.speed = sp; return r;
    });
    ok(mc.ways === 72, `아홉 고을 사이에 모두 걸어갈 길이 있음 (${mc.ways}/72)`);
    ok(mc.rivers.n > 40 && !mc.rivers.dry && mc.rivers.kinds.ford > mc.rivers.n / 2, `행군 길이 강을 건너는 곳은 모두 물 위이고 대개 여울 (${JSON.stringify(mc.rivers)})`);
    ok(mc.crossed >= 1 && mc.here && mc.warn && mc.days > 0.1 && mc.days < 25, `적 부대가 땅 위를 걸어 국경을 넘고 고을에 닿음 (${JSON.stringify(mc)})`);

    console.log('6. 저장 → 로비 → 불러오기');
    ok((await p.evaluate(() => saveToSlot('1'))) === null, '저장 칸 1에 저장');
    await p.waitForTimeout(1500); // 저장 칸은 IndexedDB에 뒤에서 써진다 (v23)
    await p.goto(URL, { waitUntil: 'commit' });
    await p.waitForSelector('.lobby-item', { timeout: 180000 });
    await p.waitForTimeout(1500);
    await p.getByText('게임 불러오기', { exact: true }).click();
    const slotText = await p.locator('.slot').first().innerText();
    ok(slotText.includes(open ? '지도 작게 (1/100)' : '지도 크게 (1/50)'), `불러오기 목록에 지도 크기 (${slotText.replace(/\s+/g, ' ')})`);
    await p.locator('.slot').first().click({ noWaitAfter: true }); // 세상을 다시 세우며 페이지를 다시 읽는다 — 느린 CI에서 클릭이 30초 넘게 기다리지 않게 (열림은 waitGame이 240초까지 본다)
    ok(await waitGame(p), '불러온 게임이 열림');
    await p.waitForTimeout(2000);
    ok((await p.evaluate(() => earth.list.length)) === ew.n && (await p.evaluate(() => earth.list.every((w) => w.benches.every((b) => { const c = b.poly.reduce((a, q) => [a[0] + q[0] / b.poly.length, a[1] + q[1] / b.poly.length], [0, 0]); return Math.abs(terrain.heightAt(c[0], c[1]) - b.y) < 0.05; })))), `불러온 뒤에도 비탈 공사 ${ew.n}곳이 그대로 평평함`);
    await clickGwana(p, '불러온 게임');
    const old = await p.evaluate(() => { const d = JSON.parse(JSON.stringify(serialize(state))); delete d.open; d.version = 24; return loadGame(d); });
    ok(/지도 구조가 바뀌어/.test(old ?? ''), `예전 지도의 저장은 까닭을 알리고 불러오지 않음 (${old})`);

    }
    if (part === 'lobby') {
      const bad = [], watch = (q) => { q.on('response', (r) => { if (/\/(korea-[^/]*\.bin|worker-)/.test(r.url())) bad.push(r.url().split('/').pop()); }); };
      const lobbyUp = (q) => q.waitForSelector('.lobby:not(.gone) .lobby-item', { timeout: 180000 });
      const settingsRow = async (q, click) => { await q.locator('.lobby-item', { hasText: '설정' }).click(); await click(); };
      const p2 = await browser.newPage({ viewport: { width: 640, height: 400 } }); p2.setDefaultTimeout(90000); p2.on('pageerror', (e) => errors.push(e.message)); watch(p); watch(p2);
      await Promise.all([(async () => {
        console.log('1. 정지 그림 로비 (그래픽 카드가 없는 곳)');
        await p.goto(URL, { waitUntil: 'commit' }); await lobbyUp(p); await p.waitForTimeout(1500);
        const q = await p.evaluate(() => ({ img: document.querySelector('.ink-back img').naturalWidth, live: !!lobbyInk.ink, game: !!window.state, items: [...document.querySelectorAll('.lobby-item')].map((e) => e.textContent.trim()).join() }));
        ok(q.img === 1920 && !q.live && !q.game, `화면을 CPU로 그리면 정지 그림, 게임 본편은 읽지 않음 (${JSON.stringify(q)})`);
        ok(q.items === '새 게임,게임 불러오기,설정,게임 종료', '메뉴 구성 그대로');
        await p.getByText('새 게임', { exact: true }).click(); await p.waitForSelector('.region-screen:not(.gone)');
        await p.getByText('돌아가기').click(); await lobbyUp(p); ok(true, '정지 그림에서도 지역 선택으로 갔다가 돌아옴');
        await settingsRow(p, async () => { await p.locator('.dlg').getByText('조선 마을', { exact: true }).click(); });
        await p.waitForFunction(() => window.state && document.body.classList.contains('in-lobby') && !document.querySelector('.loading:not(.gone)'), null, { timeout: 180000 }); await lobbyUp(p);
        ok(await p.evaluate(() => !document.querySelector('.ink-back') && state.buildings.length > 5), '설정에서 고르면 예전 조선 마을 로비가 열림');
        await settingsRow(p, async () => { await p.locator('.dlg').getByText('한반도 수묵화', { exact: true }).click(); });
        await p.waitForSelector('.ink-back'); await lobbyUp(p); ok(await p.evaluate(() => !window.state), '다시 한반도 수묵화로');
      })(), (async () => {
        await p2.goto(`${URL}?ink=dusk&tier=low`, { waitUntil: 'commit' }); await p2.waitForFunction(() => window.lobbyInk?.ink, null, { timeout: 120000 });
        const seen = await p2.evaluate(async () => {
          const at = () => lobbyInk.ink.cam.position.toArray(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), a = at(); await wait(3000); const b = at(), k = lobbyInk.ink, T = lobbyInk.INK.loop, d = (x, y) => Math.hypot(...x.map((v, i) => v - y[i]));
          k.mouse.set(0, 0); k.render(0.001); const s = at(); k.render(T - 0.001); const e = at(), names = []; for (let i = 0; i < 9; i++) { k.render(i * 11.1 + 0.01); names.push(k.who); }
          return { move: d(a, b), seam: d(s, e), names };
        });
        ok(seen.move > 0.5 && seen.seam < 0.2, `카메라가 흐르고 한 바퀴의 끝과 처음이 이어짐 (${seen.move.toFixed(1)}km · ${seen.seam.toFixed(3)}km)`);
        ok(seen.names.every((n) => n >= 0) && new Set(seen.names).size >= 5, `이름이 차례마다 나옴 (${seen.names.join(' ')})`);
        await p2.evaluate(() => { window.mark = document.querySelector('.ink-back canvas'); window.steps = []; const f = () => { steps.push([lobbyInk.morph, !!document.querySelector('.region-screen:not(.gone)')]); requestAnimationFrame(f); }; f(); });
        await p2.getByText('새 게임', { exact: true }).click(); await p2.waitForFunction(() => lobbyInk.morph === 1, null, { timeout: 120000 }); await p2.waitForTimeout(1200);
        const go = await p2.evaluate(() => {
          const m = steps.map((s) => s[0]), c = lobbyInk.region.chart(), k = lobbyInk.ink, C = lobbyInk.INK.chart, v = k.cam.position.clone().set(0, 0, 0).project(k.cam);
          return { mid: new Set(m.filter((x) => x > 0 && x < 1)).size, jump: Math.max(...m.map((x, i) => (i ? x - m[i - 1] : 0))), early: steps.some((s) => s[1] && s[0] < 0.75), same: mark === document.querySelector('.ink-back canvas'), dx: (v.x * 0.5 + 0.5) * innerWidth - (c.x + C.x * c.k), dy: (0.5 - v.y * 0.5) * innerHeight - (c.y + C.y * c.k) };
        });
        ok(go.mid > 8 && go.jump < 0.06 && go.same && !go.early, `새 게임: 같은 화면에서 끊기지 않고 옛 지도로 (중간 장면 ${go.mid} · 가장 큰 걸음 ${go.jump.toFixed(3)})`);
        ok(Math.hypot(go.dx, go.dy) < 1.5, `바뀐 땅이 지역 선택 지도와 겹침 (어긋남 ${Math.hypot(go.dx, go.dy).toFixed(2)}px)`);
        await p2.getByText('돌아가기').click(); await p2.waitForFunction(() => lobbyInk.morph === 0, null, { timeout: 120000 }); await lobbyUp(p2);
        ok(await p2.evaluate(() => mark === document.querySelector('.ink-back canvas') && !document.querySelector('.region-screen:not(.gone)')), '돌아가기: 거꾸로 수묵화로 돌아옴');
        await settingsRow(p2, async () => { await p2.locator('.dlg [data-k="lobbyStill"], .dlg label:has-text("로비 배경 움직임 끄기")').first().click(); });
        await p2.waitForFunction(() => !lobbyInk.ink && !document.querySelector('.ink-back canvas')); ok(await p2.locator('.ink-back img').isVisible(), '움직임 끄기: 곧바로 정지 그림');
      })()]);
      ok(!bad.length, `게임 지도 자료·일꾼 프로그램을 받지 않음 ${bad.join()}`);
    }
    if (part === 'look' || part === 'hands') {
      console.log(part === 'look' ? '화면 배치' : '마우스로 짓기');
      await p.setViewportSize({ width: 1920, height: 1080 });
      await p.goto(`${URL}?open=50&region=honam&seed=4242&hold=1`); ok(await waitGame(p), '새 게임이 열림');
      // 누를 자리는 셈으로 찾으므로 그리기는 멈춘다 (CPU로 그리면 한 장에 몇 초)
      await p.evaluate(() => { renderer.render = () => {}; setSetting('tutorial', false); tutorial.stop(); game.speed = 0; });
      await require('./lib/accept.cjs')[part](p, ok);
    }
    if (part === 'korea') {
    console.log('7. 한반도 지도 초안');
    const ready = () => p.waitForFunction(() => window.korea && korea.stats().loadMs > 0 && korea.stats().pending === 0, null, { timeout: 180000 });
    await p.goto(`${URL}?korea=150`, { waitUntil: 'commit' });
    await ready();
    const kr = await p.evaluate(() => { const W = korea.W, t = W.t; return { sites: W.prep.pads.filter((s, i) => t.regionAt(s.x, s.z) === i + 1 && s.y > 0).length, places: W.places.length, seoul: t.regionAt(-46 * t.km, 54 * t.km), sea: t.heightAt(250 * t.km, 0), north: t.regionAt(0, -500 * t.km) }; });
    ok(kr.sites === 9 && kr.seoul === 4 && kr.sea < 0 && kr.north === 10, `아홉 지역의 마을 자리·한양은 경기·동해는 바다·북쪽 너머 (${JSON.stringify(kr)})`);
    await p.evaluate(() => { const s = korea.W.prep.pads[6]; korea.descend(s.x, s.z); });
    ok(await p.waitForFunction(() => korea.cam.distance < 130, null, { timeout: 90000 }).then(() => true, () => false), '지도에서 고른 곳(호남)으로 내려감');
    await p.click('[data-size="50"]', { noWaitAfter: true });
    ok(await p.waitForFunction(() => korea.W.size.id === '50' && korea.W.tiles.ready, null, { timeout: 120000 }).then(() => true, () => false), '크기를 크게(1/50)로 바꿈');
    const land = await p.evaluate(() => korea.landReport().map((r) => [r.before, r.after, r.site]));
    ok(land.every((r) => r[1] >= 0.2 && r[2]), `지형 보정: 모든 지역의 지을 땅 20% 이상, 시작 자리는 정착 지대 (${land.map((r) => `${Math.round(r[0] * 100)}→${Math.round(r[1] * 100)}`).join(' ')})`);
    const tr = await p.evaluate(() => { const T = korea.tryVillages(korea.W.t, korea.raw), pk = korea.W.places.find((q) => q.name === '금강산'); return { n: T.length, bad: T.filter((q) => q.fails.length || q.room < 80).map((q) => `${q.name} ${q.fails.join('/')} ${q.room}`), peak: korea.tryVillage(korea.W.t, korea.raw, T[0].zone, pk).fails.length }; });
    ok(tr.n > 40 && !tr.bad.length && tr.peak > 0, `관북·관동 정착 지대 ${tr.n}곳 모두 관아·초가집 5·밭·벌목장이 놓이고 80채 더 자랄 수 있음, 금강산 꼭대기에서는 실패 (${tr.bad.join(', ') || '못 놓은 곳 없음'})`);

    console.log('7-2. 새 지도에 건물·길 놓기, 백성 걷기');
    await p.evaluate(() => { const s = korea.W.prep.pads[0]; korea.cam.lookAt(s.x, s.z); korea.cam.setView({ distance: 90, pitch: 0.8 }, true); });
    await p.click('[data-opt="land"]', { noWaitAfter: true });
    await p.click('[data-village]', { noWaitAfter: true });
    ok(await p.waitForFunction(() => korea.W.lab?.built.size >= 7 && korea.W.lab.folk.length > 9, null, { timeout: 60000 }).then(() => true, () => false), '단추로 관북에 마을 하나를 놓음');
    const lab = await p.evaluate(() => {
      const l = korea.W.lab, P = korea.W.prep.pads, first = l.memory, roadsA = l.roads.roads.edges.length, b = l.village(P[6].x, P[6].z), two = l.memory;
      const s = l.folk.map((f) => ({ x: f.u.x, z: f.u.z, m: 0, to: f.to, n: 0 })); let wet = 0, wall = 0, lost = 0;
      for (let i = 0; i < 900; i++) { l.step(0.1); l.folk.forEach((f, j) => { const o = s[j], u = f.u; o.m += Math.hypot(u.x - o.x, u.z - o.z); o.x = u.x; o.z = u.z; if (f.to !== o.to) { o.to = f.to; o.n++; } if (i % 10 === 0) { if (l.terrain.isWater(u.x, u.z)) wet++; if (l.colliders.blockedAt(u.x, u.z, 0.15)) wall++; } }); }
      for (const f of l.folk) { const p = P[f.group ? 6 : 0]; if (Math.hypot(f.u.x - p.x, f.u.z - p.z) > 320) lost++; }
      const e = l.roads.roads.edges[0], q = e.pts[e.pts.length >> 1], id = (n) => JSON.stringify(n.slice(0, 40)), T = korea.W.t, i = Math.floor(P[4].x / 128) + 2, j = Math.floor(P[4].z / 128) + 2;
      return { km: Math.round(Math.hypot(P[0].x - P[6].x, P[0].z - P[6].z) / 100) / 10, roadsA, b, first: first.total, two: two.total, end: l.memory.total, minM: Math.round(Math.min(...s.map((o) => o.m))), minTrips: Math.min(...s.map((o) => o.n)), wet, wall, lost, onRoad: l.roads.surfaceAt(q[0], q[1]), edits: l.terrain.memory.edits, nodes: korea.worldNodes(T, i, j).length, same: id(korea.worldNodes(T, i, j)) === id(korea.worldNodes(T, i, j)) };
    });
    ok(lab.b.built === 7 && lab.roadsA >= 4 && lab.b.roads >= 4 && lab.onRoad !== 'ground' && lab.edits > 0, `멀리 떨어진 두 곳(관북·호남 ${lab.km}km)에 건물과 길이 놓이고 길 땅이 골라짐 (길 ${lab.roadsA}·${lab.b.roads})`);
    ok(lab.end < 40, `땅 자료 메모리: 마을 하나 ${lab.first}MB → 둘 ${lab.two}MB → 걸은 뒤 ${lab.end}MB (40MB 아래)`);
    ok(lab.minTrips >= 1 && !lab.wet && !lab.wall && !lab.lost, `백성이 90초 동안 물·벽에 빠지지 않고 오감 (가장 적게 걸은 사람 ${lab.minM}m · ${lab.minTrips}번 도착)`);
    ok(lab.nodes > 0 && lab.same, `나무·바위 조각은 다시 불러도 같음 (${lab.nodes}그루)`);
    // 손으로: 초가집을 골라 빈 땅을 누르면 놓이고, 지우기로 지워진다
    await p.evaluate(() => { const s = korea.W.prep.pads[6]; korea.cam.lookAt(s.x, s.z + 1); korea.W.lab.clear(); korea.cam.setView({ distance: 60, pitch: 1 }, true); });
    await p.waitForTimeout(1500);
    await p.click('[data-tool="choga_house"]', { noWaitAfter: true });
    await p.mouse.click(650, 380);
    const put = await p.waitForFunction(() => korea.W.lab.built.size === 1, null, { timeout: 30000 }).then(() => true, () => false);
    await p.click('[data-tool="erase"]', { noWaitAfter: true });
    await p.mouse.click(650, 380);
    ok(put && await p.waitForFunction(() => korea.W.lab.built.size === 0, null, { timeout: 30000 }).then(() => true, () => false), `마우스로 초가집을 놓고 지움 (${await p.evaluate(() => korea.W.lab.why)})`);
    }
    if (part === 'tutorial') {
    console.log('9. 길잡이');
    await p.goto(`${URL}?open=100&region=gyeonggi&seed=4242&hold=1`, { waitUntil: 'commit' });
    await p.waitForFunction(() => window.tutorial && window.simStep && !document.querySelector('.loading:not(.gone)'), null, { timeout: 180000 });
    await p.addScriptTag({ path: require('path').join(__dirname, 'lib/village.js') });
    await p.evaluate(() => { game.speed = 0; village.start({ plan: [], fields: 0, threats: false }); tutorial.go(0); });
    const N = await p.evaluate(() => tutorial.constructor && document.querySelector('.tut-head .muted').textContent.match(/\/ (\d+)/)[1] | 0);
    const at = () => p.evaluate(() => ({ i: tutorial.step, lit: document.querySelectorAll('.tut-blink').length, title: document.querySelector('.tut-head b')?.textContent }));
    // 걸음마다 화면의 단추와 글쇠로, 자리는 자동 플레이어가 찾아 준 곳에
    const acts = {
      둘러보기: async () => { for (const [k, f, n] of [['KeyW', 'camMove', 12], ['KeyQ', 'camTurn', 0.3]]) { const from = await p.evaluate((f) => seen[f], f); await p.keyboard.down(k); await p.waitForFunction(([f, n]) => seen[f] >= n, [f, from + n + 0.1]); await p.keyboard.up(k); } },
      '길 내기': () => p.evaluate(() => { const n = state.roads.edges.length; village.road(); return state.roads.edges.length > n; }),
      '집터 잡기': () => p.evaluate(() => village.place('choga_house', (x, z) => -Math.hypot(x, z), 'commoner')),
      '초가집 짓기': async () => {},
      벌목장: () => p.evaluate(() => village.place('lumber_camp', (x, z) => { let n = 0; for (const t of state.nodes) if (t.kind === 'tree' && Math.abs(t.x - x) < 26 && Math.abs(t.z - z) < 26) n++; return n < 12 ? null : Math.min(n, 40) - Math.hypot(x, z) * 0.4; })),
      '일꾼 보내기': async () => { await p.evaluate(async () => { const b = state.buildings.find((q) => q.defId === 'lumber_camp'); construction.skipTo(b, 99); select(b.uid); game.advance(0.2); }); await p.locator('.bpanel:not(.hidden) [data-wrole="gather"] [data-wdelta="1"]:not([disabled])').first().dispatchEvent('pointerdown'); },
      '자재 창고': () => p.evaluate(() => village.place('storehouse', (x, z) => -Math.hypot(x, z))),
      '밭 일구기': () => p.evaluate(() => { for (let i = 0; i < 4 && !village.addField(); i++) state.time += 1; }),
      '식량 창고': () => p.evaluate(() => village.place('granary', (x, z) => -Math.hypot(x, z))),
      우물: () => p.evaluate(() => village.place('well', (x, z) => -Math.hypot(x, z))),
      '계절과 저장': () => p.evaluate(() => saveToSlot('3')),
      '팔도 정세': async () => { const m = await p.evaluate(() => { campaignMap.show(); return seen.map; }); await p.waitForFunction((m) => seen.map > m, m); await p.evaluate(() => campaignMap.hide()); },
    };
    const lit = [];
    for (let k = 0; k < N; k++) {
      await p.waitForTimeout(700);
      const a = await at();
      if (a.i !== k || !acts[a.title]) { ok(false, `길잡이 ${k + 1}번째 걸음이 아님: ${JSON.stringify(a)}`); break; }
      if (a.lit) lit.push(a.title);
      const r = await acts[a.title]();
      try { await p.waitForFunction((n) => tutorial.step === n, k + 1, { timeout: 90000 }); } catch { ok(false, `길잡이 '${a.title}'에서 넘어가지 않음 (${JSON.stringify(r)})`); break; }
    }
    const end = await at();
    ok(end.i === N, `길잡이 ${N}걸음을 실제로 하며 끝까지 (지금 ${end.i + 1}, ${end.title})`);
    ok(lit.length >= N - 2, `단추 깜빡임 ${lit.length}걸음: ${lit.join('·')}`);
    await p.locator('.tut [data-tut="next"]').click();
    ok(await p.evaluate(() => !tutorial.on && state.tutorial === undefined && !JSON.parse(localStorage.getItem('sangryang.settings')).tutorial), '닫으면 끝나고 다음 새 게임에서는 나오지 않음');
    await p.evaluate(() => setSetting('tutorial', true));
    ok((await at()).i === 0, '설정에서 다시 켜면 처음부터');
    await p.locator('.tut [data-tut="quit"]').click();
    ok(!(await p.evaluate(() => tutorial.on)), '그만 보기로 끔');
    console.log('10. 오류 창');
    const e0 = await p.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f) => { for (let i = 0; i < 600 && !f(); i++) await wait(100); }, txt = (q) => document.querySelector(q)?.textContent ?? '';
      const out = {}; document.querySelector('.hd-speed [data-s="4"]').click(); faction.setPriority(1, 'high');
      const bad = { name: '시험 시스템', n: 0, update() { this.n++; throw new Error('일부러 낸 오류'); } }; game.addSystem(bad);
      await until(() => document.querySelector('.err-win')); out.title = txt('.err-win h2'); out.held = game.speed; out.kind = txt('.err-what'); out.btn = [...document.querySelectorAll('.err-foot button')].map((b) => b.textContent); out.report = errorReport();
      document.querySelector('.err-foot button').click(); await until(() => bad.n > 3 && document.querySelector('.err-banner')); out.after = { speed: game.speed, win: !!document.querySelector('.err-win'), banner: txt('.err-banner'), n: bad.n };
      game.speed = 0; bad.update = () => {}; await wait(200); document.querySelector('.err-banner').click(); await wait(100); out.again = !!document.querySelector('.err-win'); document.querySelector('.err-foot button').click(); return out;
    });
    ok(e0.title === '문제가 생겼습니다' && e0.kind === '시험 시스템' && e0.held === 0, `시스템 오류에 창이 뜨고 시간이 멈춤 (${e0.kind})`);
    ok(e0.btn.length === 3 && e0.btn[1].startsWith('마지막 저장 불러오기'), `단추: ${e0.btn.join(' · ')}`);
    ok(e0.after.speed === 4 && !e0.after.win && /되풀이/.test(e0.after.banner) && e0.after.n > 3 && e0.again, `계속하면 다시 흐르고 되풀이는 띠로 (${e0.after.banner})`);
    ok(['버전: 0.', '브라우저:', '지도 크기: 1/100', '지역: gyeonggi', '시드: 4242', '날짜: 1년', '일부러 낸 오류', 'setPriority 1 high'].every((w) => e0.report.includes(w)), `보고서에 판 정보·오류·명령 (${e0.report.length}자)`);
    }
    if (part === 'sizes') {
    console.log('8. 지도 크기 고르기');
    await p.goto(URL, { waitUntil: 'commit' });
    await p.waitForSelector('.lobby-item', { timeout: 180000 });
    await p.waitForTimeout(1500);
    await p.getByText('새 게임', { exact: true }).click();
    await p.waitForSelector('.korea-region', { timeout: 30000 });
    ok(await p.locator('.world-size').inputValue() === 'large' && await p.locator('.world-size').isEnabled(), '지도 크기 기본값은 크게');
    await p.evaluate(() => document.querySelectorAll('.korea-tag')[3].dispatchEvent(new MouseEvent('click', { bubbles: true })));   // 경기
    const seen = [];
    for (const id of ['small', 'normal', 'large', 'huge']) { await p.selectOption('.world-size', id); seen.push(await p.evaluate(() => ({ t: document.querySelector('.world-info').innerText, warn: !!document.querySelector('.world-info .warn') }))); }
    ok(new Set(seen.map((q) => q.t)).size === 4 && seen.every((q) => /남북 .*경기 .*걸어서.*첫 불러오기.*성능 부담/s.test(q.t)) && seen.map((q) => q.warn).join() === 'false,false,false,true', '크기마다 길이·넓이·걷는 시간·부담이 다르고, 아주 크게에만 경고');
    const rec = await p.evaluate(() => ({ n: [...document.querySelector('.world-size').options].filter((o) => o.text.includes('추천')).length, perf: JSON.parse(localStorage.getItem('sangryang.settings') || '{}').perf }));
    ok(rec.n === 1 && rec.perf && rec.perf.gpuMs > 0, `추천은 하나, 측정 결과를 설정에 저장 (${JSON.stringify(rec.perf)})`);
    await p.selectOption('.world-size', 'small');
    await p.setViewportSize({ width: 640, height: 400 });   // 그래픽 카드 없는 곳에서 빨리 그리게
    await p.locator('.world-info a').click({ noWaitAfter: true }); // 땅만 둘러보기
    const ready = () => p.waitForFunction(() => window.korea && korea.stats().loadMs > 0 && korea.stats().pending === 0, null, { timeout: 180000 });
    for (const [den, id] of [[100, 'gyeonggi'], [70, 'gwanbuk'], [50, 'gwandong'], [40, 'jeju']]) {
      if (den !== 100) await p.goto(`${URL}?korea=${den}&region=${id}`, { waitUntil: 'commit' });
      await ready();
      const q = await p.evaluate((rid) => {
        const K = korea, W = K.W, t = W.t, i = K.raw.v.ids.indexOf(rid), size = K.WORLD_SIZES.find((s) => String(s.den) === W.size.id), row = K.tableOf(W.size, W.prep.pads), info = K.worldInfo(size, rid), sites = W.prep.pads;
        const T = K.tryVillages(t, K.raw), start = sites.map((s) => { const z = t.zoneAt(s.x, s.z) - 1; return z >= 0 && !K.tryVillage(t, K.raw, z, s).fails.length; });
        return { size: W.size.id, at: Math.hypot(K.cam.target.x - sites[i].x, K.cam.target.z - sites[i].z), share: K.buildableShare(t, K.raw.v), n: T.length, bad: T.filter((v) => v.fails.length || v.room < 70).map((v) => `${v.name} ${v.fails.join('/')} ${v.room}`), start: start.filter(Boolean).length,
          real: K.raw.v.ids.every((v) => K.raw.v.regions[v].km2 === K.REAL.km2[v]), ew: Math.abs(row.ew - info.ew) / row.ew, land: Math.abs(row.land - info.land) / row.land, st: K.stats() };
      }, id);
      ok(q.size === String(den) && q.at < 30, `1/${den}: ${id}에서 시작 (불러오기 ${(q.st.loadMs / 1000).toFixed(1)}초 · 메모리 ${q.st.heapMB}MB)`);
      ok(q.share.every((v) => v >= 0.2) && q.n > 40 && !q.bad.length && q.start === 9, `1/${den}: 지을 땅 ${q.share.map((v) => Math.round(v * 100)).join(' ')}%, 관북·관동 ${q.n}곳 모두 성공, 아홉 세력 시작 자리 ${q.start}곳 (${q.bad.join(', ') || '못 놓은 곳 없음'})`);
      ok(q.real && q.ew < 0.02 && q.land < 0.001, `1/${den}: 고르는 화면의 길이·넓이가 실제 지도와 같음`);
    }
    }
  } catch (e) {
    ok(false, `예외: ${e.message}`);
  }
  if (fails.length) await clues();
  ok(errors.length === 0, `페이지 오류 없음${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
  await browser.close();
  if (server) server.kill();
  console.log(fails.length ? `\n실패 ${fails.length}개` : '\n모두 통과');
  process.exit(fails.length ? 1 : 0);
})();
