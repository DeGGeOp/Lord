// 시험 공통: 서버 띄우기(또는 --url), 게임을 화면 그리기 없이 연다
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = process.env.VITE_BASE || '/Lord/';

async function serve(port = 4198) {
  const url = arg('--url', null);
  if (url) return { url, stop() {} };
  const c = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  const at = `http://localhost:${port}${BASE}`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(at)).ok) return { url: at, stop: () => c.kill() }; } catch { /* 아직 */ } await new Promise((r) => setTimeout(r, 250)); }
  c.kill(); throw new Error('시험 서버를 띄우지 못함 (다른 vite preview가 떠 있으면 --url로 그 주소를 준다)');
}
const ready = (p) => p.waitForFunction(() => window.state && window.game && window.simStep && !document.querySelector('.loading:not(.gone)'), null, { timeout: 180000 });

const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
/** 게임 열기. draw가 거짓이면 그리기를 멈춰 셈만 빠르게 한다 */
async function openGame(url, { region = 'gyeonggi', den = 50, seed = 4242, draw = false, q = '', view = [960, 600], dpr = 1, quality = 'high' } = {}) {
  const b = await launch();
  const p = await b.newPage({ viewport: { width: view[0], height: view[1] }, deviceScaleFactor: dpr });
  p.setDefaultTimeout(180000);
  const errors = [], warns = {};
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300));
    if (m.type() === 'warning' && !/WebGL/.test(m.text())) { const k = m.text().split('\n')[0].slice(0, 120); warns[k] = (warns[k] ?? 0) + 1; }
  });
  await p.goto(`${url}?open=${den}&region=${region}&seed=${seed}&hold=1${q}`);
  await ready(p);
  // 화면 시험은 늘 같은 화질로 (자동이면 느린 시험 컴퓨터에서 저절로 낮아진다)
  if (quality) await p.evaluate((v) => setSetting('quality', v), quality);
  await p.evaluate((draw) => { game.speed = 0; if (!draw) { game.running = false; renderer.render = () => {}; } }, draw);
  await p.addScriptTag({ path: path.join(__dirname, 'village.js') });
  return { b, p, errors, warns, close: () => b.close() };
}
module.exports = { serve, launch, openGame, ready, arg, ROOT };
