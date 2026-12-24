// '무기 자세 확인' 장면 촬영 + 손·자루·옷자락 검사 결과 (디버그용, 결과는 저장소 밖에 저장)
//   node scripts/weapon-shots.cjs --url http://localhost:4173/Lord/ --out /tmp/shots
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL = arg('--url', 'http://localhost:4173/Lord/');
const OUT = arg('--out', '/tmp/weapon-shots');
const STEPS = (arg('--steps', '차렷,행진,겨눔,찌르기 1,찌르기 2,찌르기 3,걸어 막기,맞음,쓰러짐')).split(',');
const VIEWS = (arg('--views', 'front,side')).split(',');
const DELAY = Number(arg('--delay', 0.35));
const FOCUS = arg('--focus', null);
const DIST = Number(arg('--dist', 0));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 560 } });
  const errs = [], warns = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'warning' && /\[무기\]|\[옷자락\]/.test(m.text())) warns.push(m.text()); });
  await p.goto(`${URL}?region=gyeonggi&seed=777`);
  await p.waitForFunction(() => window.state && window.game && window.dev && !document.querySelector('.loading:not(.gone)') && !document.body.classList.contains('in-lobby'), null, { timeout: 240000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => {
    const ui = document.getElementById('ui'); if (ui) ui.style.display = 'none';
    // 건물이 없는 평평한 빈터를 찾아 거기에 세운다
    const g = state.buildings.find((q) => q.defId === 'gwana') ?? { x: 0, z: 0 };
    let best = null;
    for (let r = 25; r < 200 && !best; r += 10) for (let a = 0; a < 6.28 && !best; a += 0.4) {
      const x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r;
      if (state.buildings.some((q) => Math.hypot(q.x - x, q.z - z) < 22)) continue;
      const h = [-8, 8].flatMap((dx) => [-4, 4].map((dz) => terrain.heightAt(x + dx, z + dz)));
      if (Math.max(...h) - Math.min(...h) > 0.6) continue;
      best = { x, z };
    }
    dev.onExtra('weaponGallery', true);
    if (best) weaponGallery.start(best.x, best.z);
  });
  for (const view of VIEWS) {
    for (const step of STEPS) {
      // 그 단계가 된 뒤에 카메라를 맞춘다 (행진 단계에서 사람이 움직이므로)
      await p.waitForFunction((s) => weaponGallery.step === s, step, { timeout: 60000, polling: 30 });
      await p.evaluate(([view, FOCUS, DIST]) => {
        weaponGallery.yaw = view === 'side' ? Math.PI / 2 : view === 'back' ? Math.PI : 0;
        const g = weaponGallery; const u = state.units.find((q) => q.id === g.ids[0]); const w = state.units.find((q) => q.id === g.ids[g.ids.length - 1]);
        const f = FOCUS != null ? state.units.find((q) => q.id === g.ids[+FOCUS]) : null;
        const cx = f ? f.x : (u.x + w.x) / 2, cz = f ? f.z : (u.z + w.z) / 2;
        cam.lookAt(cx, cz);
        cam.setView({ distance: DIST || (view === 'side' ? 9 : 12.5), pitch: 0.12, yaw: 0 }, false);
        if (view === 'top') cam.setView({ distance: DIST || 6, pitch: 1.3, yaw: 0 }, false);
      }, [view, FOCUS, DIST]);
      await p.waitForTimeout(DELAY * 1000);
      // 방향을 바꾸면 줄 전체가 돌아 사람이 움직인다 → 찍기 직전에 한 번 더 맞춘다
      await p.evaluate((FOCUS) => {
        const g = weaponGallery; const u = state.units.find((q) => q.id === g.ids[0]); const w = state.units.find((q) => q.id === g.ids[g.ids.length - 1]);
        const f = FOCUS != null ? state.units.find((q) => q.id === g.ids[+FOCUS]) : null;
        cam.lookAt(f ? f.x : (u.x + w.x) / 2, f ? f.z : (u.z + w.z) / 2);
      }, FOCUS);
      await p.waitForTimeout(80);
      // 단계별 검사 (허리를 더 돌린 값·경고 수)
      const turnBy = await p.evaluate(() => { const c = { ...weaponCheck }; weaponCheck.turn = 0; return c; });
      console.log('단계', view, step, 'turn', turnBy.turn.toFixed(2), 'arm', turnBy.armWarns, 'shaft', turnBy.shaftWarns, 'joint', turnBy.jointWarns, turnBy.turnAt);
      const f = path.join(OUT, `${view}-${step.replace(/\s/g, '')}.png`);
      await p.screenshot({ path: f });
      console.log('찍음', f);
    }
  }
  const chk = await p.evaluate(() => ({ ...weaponCheck }));
  console.log('검사', JSON.stringify(chk));
  console.log('경고', warns.length, warns.slice(0, 10));
  if (errs.length) console.log('오류', errs);
  await b.close();
})();
