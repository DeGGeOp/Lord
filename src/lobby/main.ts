import '../ui/fonts.css';
import '../ui/hanji.css';
import '../ui/lobby.css';
import { lobbyKind, reboot } from '../core/Boot';
import { initSlots } from '../core/SaveSlots';
import { perfResult, probeGpu } from '../core/perfProbe';
import { onSettings, setSetting, settings } from '../core/Settings';
import { INK, type InkLook, type InkTier } from '../data/lobbyInk';
import { Lobby } from '../ui/Lobby';
import { RegionSelect } from '../ui/RegionSelect';
import { bootSlot, lobbyHooks, regionName, showLoadError, slotTools, startNew } from '../ui/SaveMenu';
import type { InkKorea } from './InkKorea';

/**
 * 수묵화 로비. 게임 본편(시뮬레이션·AI·마을)은 읽지 않는다.
 * 정지 그림을 먼저 깔고, 그릴 수 있는 컴퓨터면 그 위에 같은 자리에서 시작하는 움직이는 그림을 스며들게 한다.
 * 시험용 주소 값: ?ink=day|dusk (빛) · &tier=high|mid|low (단계 고정) · &t=초 (그 순간에 멈춤) · &fps=1
 */
const q = new URLSearchParams(location.search), TIERS: InkTier[] = ['high', 'mid', 'low'];
const look: InkLook = q.get('ink') === 'day' || q.get('ink') === 'dusk' ? (q.get('ink') as InkLook) : Math.random() < 0.5 ? 'day' : 'dusk';
const forced = TIERS.find((t) => t === q.get('tier')), frozen = q.has('t') ? Number(q.get('t')) : null;
const STILLS: Record<InkLook, string> = { day: new URL('./stills/day.webp', import.meta.url).href, dusk: new URL('./stills/dusk.webp', import.meta.url).href };

document.body.classList.add('in-lobby');
const back = document.createElement('div'); back.className = 'ink-back';
const img = new Image(); img.alt = ''; img.src = STILLS[look]; back.append(img); document.body.append(back);

const slots = initSlots();
const lobby = new Lobby({ onNew: () => newGame(), onLoad: (s) => void bootSlot(s), regionName, tools: slotTools });
lobbyHooks.newGame = () => newGame();
void slots.then(showLoadError);

// ── 움직이는 그림 ──
let ink: InkKorea | null = null, gen = 0, time = frozen ?? 0, last = 0, raf = 0, sum = 0, count = 0, warm = 0, frameMs = 0;
const to = { x: 0, y: 0 };
/** 새 게임 전환: 지금 값 0~1 · 가는 곳 · 걸리는 시간 */
let morph = 0, goal = 0, onArrive: (() => void) | null = null;

/** 어느 단계로 시작하나 (화질 설정이 위 한도). null = 정지 그림 */
function startTier(): InkTier | null {
  if (settings.lobbyStill) return null;
  if (forced) return forced;
  if (settings.lobbyTier === 'still' || probeGpu() !== 'ok') return null;
  const ms = perfResult().gpuMs, by = TIERS.find((t) => ms <= INK.pick[t]);
  return by ? TIERS[Math.max(TIERS.indexOf(by), settings.quality === 'auto' ? 0 : TIERS.indexOf(settings.quality), settings.lobbyTier ? TIERS.indexOf(settings.lobbyTier) : 0)] : null;
}
function stop() {
  gen++; cancelAnimationFrame(raf); back.classList.remove('live');
  const old = ink; ink = null; if (old) setTimeout(() => old.dispose(), 950);
  // 바뀌던 가운데 멈추면 할 일은 바로 한다
  morph = goal; const f = onArrive; onArrive = null; f?.();
}
/** 제목이 번져 나오는 동안에는 무거운 준비(첫 성능 측정·지형 만들기)를 하지 않는다. 그동안은 같은 자리의 정지 그림이 보인다 */
const titleDone = new Promise<void>((r) => { setTimeout(r, frozen === null ? INK.entrance * 1000 : 0); });
async function start() {
  const mine = ++gen;
  if (!settings.perf) await titleDone;
  if (mine !== gen) return;
  const tier = startTier();
  if (!tier) return;
  try {
    const [{ InkKorea: Ink }, { loadLobbyLand }] = await Promise.all([import('./InkKorea'), import('./lobbyData')]);
    const [land] = await Promise.all([loadLobbyLand(), document.fonts.load("100px 'Sangryang Title EastSea'", '관북'), titleDone]);
    if (mine !== gen) return;
    ink = new Ink(back, land, look, tier);
    ink.renderer.domElement.addEventListener('webglcontextlost', stop);
    if (region) ink.chart = region.chart();
    time = frozen ?? 0; ink.render(time); warm = 0; last = performance.now(); raf = requestAnimationFrame(frame);
    back.classList.add('live');
  } catch (e) { console.warn('[로비] 움직이는 배경을 그리지 못해 정지 그림으로', e); if (mine === gen) stop(); }
}
function frame(now: number) {
  if (!ink) return;
  raf = requestAnimationFrame(frame);
  const ms = now - last; last = now;
  // 옛 지도로 다 바뀌었으면 가만히 둔다 (지역 선택 종이가 덮고 있다)
  if (morph === 1 && goal === 1) return;
  const dt = Math.min(ms, 100) / 1000; if (frozen === null) time += dt;
  step(dt);
  ink.mouse.x += (to.x - ink.mouse.x) * Math.min(1, dt * 2); ink.mouse.y += (to.y - ink.mouse.y) * Math.min(1, dt * 2);
  ink.map = morph; ink.render(time);
  if (ms < 250) adapt(ms); else { sum = 0; count = 0; }
}
/** 느리면 한 단계씩 낮춘다. 찾은 단계는 기억해 다음에는 거기서 시작한다 */
function adapt(ms: number) {
  const A = INK.adapt; warm += ms / 1000; if (warm < A.warm) return;
  sum += ms; count++; if (sum < A.window * 1000) return;
  frameMs = sum / count; sum = 0; count = 0;
  if (fps) fps.textContent = `${Math.round(1000 / frameMs)} fps · ${frameMs.toFixed(1)}ms · 단계 ${ink!.tier}`;
  if (forced || goal !== morph) return;
  const k = TIERS.indexOf(ink!.tier);
  if (k < TIERS.length - 1 && frameMs > A.slow) { ink!.setTier(TIERS[k + 1]); setSetting('lobbyTier', TIERS[k + 1]); warm = 0; }
  else if (k === TIERS.length - 1 && frameMs > A.still) { setSetting('lobbyTier', 'still'); stop(); }
}
const fps = q.has('fps') ? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'ink-fps' })) : null;
addEventListener('resize', () => { if (!ink) return; if (region) ink.chart = region.chart(); ink.resize(); ink.render(time); });
addEventListener('mousemove', (e) => { to.x = (e.clientX / innerWidth) * 2 - 1; to.y = (e.clientY / innerHeight) * 2 - 1; });

// ── 새 게임 ↔ 지역 선택 ──
let region: RegionSelect | null = null;
function step(dt: number) {
  if (morph === goal) return;
  const M = INK.morph; morph = goal ? Math.min(1, morph + dt / M.go) : Math.max(0, morph - dt / M.back);
  if (onArrive && (goal ? morph >= M.sheet : morph <= 0.25)) { const f = onArrive; onArrive = null; f(); }
}
/** 배경을 옛 지도로(1) 또는 수묵화로(0) 바꾸며, 거의 다 왔을 때 할 일을 한다 */
function travel(g: number, then: () => void) {
  goal = g; onArrive = then;
  if (!ink) { morph = g; setTimeout(() => { if (onArrive === then) { onArrive = null; then(); } }, INK.morph.still * 400); }
}
function newGame() {
  if (goal === 1) return;
  if (!region) {
    region = new RegionSelect({ onBack: goBack, onStart: startNew }, true);
    region.el.classList.add('from-ink');
  }
  if (ink) ink.chart = region.chart();
  lobby.hide(); travel(1, () => region!.show());
}
function goBack() { region?.hide(); travel(0, () => lobby.show()); }

// ── 설정: 움직임 끄기는 바로, 배경 종류는 다시 열어서 ──
let was = settings.lobbyStill, quality = settings.quality;
onSettings(() => {
  if (lobbyKind() === 'village') { reboot({}); return; }
  if (settings.lobbyStill !== was || settings.quality !== quality) { was = settings.lobbyStill; quality = settings.quality; stop(); void start(); }
});

/** 한 장 그려 그림 글로 (정지 그림 만들기 · 화면 비교 시험) */
const snap = (t: number, type = 'image/png', quality = 1, map = 0) => { ink!.map = map; ink!.render(t); const url = ink!.renderer.domElement.toDataURL(type, quality); ink!.map = morph; return url; };
Object.assign(window, { lobbyInk: { get ink() { return ink; }, get morph() { return morph; }, get time() { return time; }, get ms() { return frameMs; }, get region() { return region; }, look, snap, INK } });
void start();
