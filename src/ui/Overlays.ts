import { keyName } from '../core/Keys';
import { MOUSE } from '../data/keys';
import { keyTable } from './SettingsPanel';

/** 조작법 창 (data/keys의 표 그대로) */
export function createHelp(root: HTMLElement): HTMLElement {
  const el = document.createElement('div');
  el.className = 'help hanji hidden';
  el.innerHTML = `<span class="close" title="닫기 (${keyName('help')})">✕</span><h3>조작법</h3>
    <div class="keys"><div class="key-group">마우스</div>${MOUSE.map(([a, b]) => `<div class="key-row"><kbd>${a}</kbd><span>${b}</span></div>`).join('')}${keyTable()}</div>`;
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
