import '../ui/fonts.css';
import '../ui/lobby.css';
import { INK, type InkLook, type InkTier } from '../data/lobbyInk';
import { InkKorea } from './InkKorea';

/** 시안 보기: ?ink=day|dusk &tier=high|mid|low &t=초 (멈춤) &map=0~1 &menu=0 */
const q = new URLSearchParams(location.search), look = (q.get('ink') || (Math.random() < 0.5 ? 'day' : 'dusk')) as InkLook;
document.body.style.cssText = 'margin:0;overflow:hidden;background:#e9dfc6';
document.body.innerHTML = '<div id="ink"></div>';
if (q.get('menu') !== '0') document.body.insertAdjacentHTML('beforeend', `<div class="lobby"><div class="lobby-blur soft"></div><div class="lobby-blur strong"></div><div class="lobby-film"></div><div class="lobby-vignette"></div><div class="lobby-center"><h1 class="lobby-title">상량</h1><nav class="lobby-menu">${['새 게임', '게임 불러오기', '설정', '나가기'].map((s) => `<button class="lobby-item"><span class="dot"></span><span class="txt">${s}</span></button>`).join('')}</nav></div></div>`);
void InkKorea.make(document.getElementById('ink')!, look, (q.get('tier') ?? 'high') as InkTier).then((s) => {
  const w = window as unknown as { ink: InkKorea; INK: typeof INK; ready: boolean }; w.ink = s; w.INK = INK; s.map = Number(q.get('map') ?? 0);
  addEventListener('resize', () => s.resize());
  const to = { x: 0, y: 0 }; addEventListener('mousemove', (e) => { to.x = (e.clientX / innerWidth) * 2 - 1; to.y = (e.clientY / innerHeight) * 2 - 1; });
  if (q.has('t')) { s.render(Number(q.get('t'))); w.ready = true; return; }
  const t0 = performance.now(); const f = () => { s.mouse.x += (to.x - s.mouse.x) * 0.03; s.mouse.y += (to.y - s.mouse.y) * 0.03; s.render((performance.now() - t0) / 1000); requestAnimationFrame(f); }; f(); w.ready = true;
});
