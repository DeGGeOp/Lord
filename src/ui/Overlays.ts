export function createHelp(root: HTMLElement): HTMLElement {
  const el = document.createElement('div');
  el.className = 'help hanji';
  el.innerHTML = `
    <span class="close" title="닫기 (H)">✕</span>
    <h3>조작법</h3>
    <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> · 화면 가장자리 — 이동<br>
    마우스 휠 — 확대·축소<br>
    <kbd>Q</kbd><kbd>E</kbd> — 회전 · 가운데 버튼 끌기 — 회전·기울기<br>
    오른쪽 버튼 끌기 — 지도 끌기<br>
    <kbd>Space</kbd> 일시정지 · <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 배속<br>
    <kbd>H</kbd> 도움말 · <kbd>F3</kbd> 디버그`;
  root.appendChild(el);
  el.querySelector('.close')!.addEventListener('click', () => el.classList.add('hidden'));
  return el;
}

export class DebugOverlay {
  readonly el: HTMLDivElement;
  private frames = 0;
  private acc = 0;
  private fps = 0;

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'debug hanji';
    root.appendChild(this.el);
  }

  update(dt: number, lines: Record<string, string | number>) {
    this.frames++;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.fps = this.frames / this.acc;
    this.frames = 0; this.acc = 0;
    if (this.el.classList.contains('hidden')) return;
    this.el.innerHTML =
      `<b>FPS</b> ${this.fps.toFixed(0)}<br>` +
      Object.entries(lines).map(([k, v]) => `<b>${k}</b> ${v}`).join('<br>');
  }
}

export function showTitleCard(): void {
  const el = document.createElement('div');
  el.className = 'title-card';
  el.innerHTML = `<div class="main">상량</div><div class="sub">조선 후기 · 마을 짓기</div><div class="seal">상<br>량</div>`;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('fade'), 900);
  setTimeout(() => el.remove(), 2600);
}
