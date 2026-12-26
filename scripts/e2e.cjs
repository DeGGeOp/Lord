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
    server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
    URL = `http://localhost:${PORT}${BASE}`;
    // 서버가 뜰 때까지 (최대 30초)
    for (let i = 0; i < 60; i++) {
      try { const r = await fetch(URL); if (r.ok) break; } catch { /* 아직 */ }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    console.log('1. 로비 → 새 게임');
    await p.goto(URL);
    await p.waitForSelector('.lobby-item', { timeout: 180000 });
    await p.waitForTimeout(1500);
    await p.getByText('새 게임', { exact: true }).click();
    await p.waitForSelector('.korea-region', { timeout: 30000 });
    await p.locator('.korea-tag').first().click();
    ok(await p.locator('.region-start').isEnabled(), '지역 이름표를 눌러 지역을 고름');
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

    console.log('4. HUD 단추');
    await p.locator('[data-s="2"]').click();
    ok((await p.evaluate(() => game.speed)) === 2, 'HUD 2× 단추로 속도 2');
    await p.locator('[data-s="1"]').click({ force: true });
    ok((await p.evaluate(() => game.speed)) === 1, 'HUD 1× 단추로 속도 1');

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
    await p.mouse.move(W / 2, H / 2);
    await p.mouse.wheel(0, -400);
    await p.waitForTimeout(300);

    const joint = await p.evaluate(() => { const r = wallJointCheck([4242], true); return { n: r.rows.length, bays: r.rows.reduce((s, x) => s + x['칸'], 0), total: r.total, where: r.where.slice(0, 3) }; });
    ok(joint.total === 0 && joint.bays > 400, `벽 맞물림 검사 ${joint.n}종 ${joint.bays}칸 경고 ${joint.total}${joint.total ? ': ' + joint.where.join(' / ') : ''}`);

    console.log('6. 저장 → 로비 → 불러오기');
    ok((await p.evaluate(() => saveToSlot('1'))) === null, '저장 칸 1에 저장');
    await p.waitForTimeout(1500); // 저장 칸은 IndexedDB에 뒤에서 써진다 (v23)
    await p.goto(URL);
    await p.waitForSelector('.lobby-item', { timeout: 180000 });
    await p.waitForTimeout(1500);
    await p.getByText('게임 불러오기', { exact: true }).click();
    await p.locator('.slot').first().click({ noWaitAfter: true }); // 세상을 다시 세우며 페이지를 다시 읽는다 — 느린 CI에서 클릭이 30초 넘게 기다리지 않게 (열림은 waitGame이 240초까지 본다)
    ok(await waitGame(p), '불러온 게임이 열림');
    await p.waitForTimeout(2000);
    await clickGwana(p, '불러온 게임');

    console.log('7. 한반도 지도 초안');
    const ready = () => p.waitForFunction(() => window.korea && korea.stats().loadMs > 0 && korea.stats().pending === 0, null, { timeout: 180000 });
    await p.goto(`${URL}?korea=150`, { waitUntil: 'commit' });
    await ready();
    const kr = await p.evaluate(() => { const W = korea.W, t = W.t; return { sites: W.prep.pads.filter((s, i) => t.regionAt(s.x, s.z) === i + 1 && s.y > 0).length, places: W.places.length, seoul: t.regionAt(-46 * t.km, 54 * t.km), sea: t.heightAt(250 * t.km, 0), north: t.regionAt(0, -500 * t.km) }; });
    ok(kr.sites === 9 && kr.seoul === 4 && kr.sea < 0 && kr.north === 10, `아홉 지역의 마을 자리·한양은 경기·동해는 바다·북쪽 너머 (${JSON.stringify(kr)})`);
    await p.evaluate(() => { const s = korea.W.prep.pads[6]; korea.descend(s.x, s.z); });
    ok(await p.waitForFunction(() => korea.cam.distance < 130, null, { timeout: 90000 }).then(() => true, () => false), '지도에서 고른 곳(호남)으로 내려감');
    await p.click('[data-size="50"]', { noWaitAfter: true });
    ok(await p.waitForFunction(() => korea.W.size.id === '50' && korea.W.tiles.ready, null, { timeout: 120000 }).then(() => true, () => false), '크기를 매우 크게(1/50)로 바꿈');
    const land = await p.evaluate(() => korea.landReport().map((r) => [r.before, r.after, r.site]));
    ok(land.every((r) => r[1] >= 0.2 && r[2]), `지형 보정: 모든 지역의 지을 땅 20% 이상, 시작 자리는 정착 지대 (${land.map((r) => `${Math.round(r[0] * 100)}→${Math.round(r[1] * 100)}`).join(' ')})`);
  } catch (e) {
    ok(false, `예외: ${e.message}`);
  }
  ok(errors.length === 0, `페이지 오류 없음${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
  await browser.close();
  if (server) server.kill();
  console.log(fails.length ? `\n실패 ${fails.length}개` : '\n모두 통과');
  process.exit(fails.length ? 1 : 0);
})();
