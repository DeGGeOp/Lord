import { keyName } from '../core/Keys';
import { MOUSE } from '../data/keys';
import { frameLog } from '../core/FrameLog';
import { keyTable } from './SettingsPanel';

/** 조작법 창 (data/keys의 표 그대로) */
export function createHelp(root: HTMLElement): HTMLElement {
  const el = document.createElement('div');
  el.className = 'help hanji hidden';
  el.innerHTML = `<span class="close" title="닫기 (${keyName('help')})">✕</span><h3>조작법</h3>
    <div class="help-go"><button class="btn" data-research>발전표 (${keyName('research')})</button><button class="btn" data-news>지난 소식 (${keyName('news')})</button></div>
    <div class="keys"><div class="key-group">마우스</div>${MOUSE.map(([a, b]) => `<div class="key-row"><kbd>${a}</kbd><span>${b}</span></div>`).join('')}${keyTable()}</div>`;
  root.appendChild(el);
  return el;
}

export class DebugOverlay {
  readonly el: HTMLDivElement;
  private frames = 0;
  private acc = 0;
  private fps = 0;
  private body = document.createElement('div');
  private jams = document.createElement('div');
  private jamN = -1;
  /** [지금 마을 재기] */
  onMeasure: () => Promise<void> = async () => {};

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'debug hanji';
    const b = document.createElement('button');
    b.className = 'btn'; b.textContent = '지금 마을 재기';
    b.onclick = async () => { b.disabled = true; b.textContent = '10초 동안 재는 중'; try { await this.onMeasure(); } finally { b.disabled = false; b.textContent = '지금 마을 재기'; } };
    this.jams.className = 'debug-jams';
    this.el.append(this.body, b, this.jams);
    root.appendChild(this.el);
  }

  update(dt: number, lines: () => Record<string, string | number>) {
    this.frames++;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.fps = this.frames / this.acc;
    this.frames = 0; this.acc = 0;
    if (this.el.classList.contains('hidden')) return;
    this.body.innerHTML =
      `<b>FPS</b> ${this.fps.toFixed(0)}<br>` +
      Object.entries(lines()).map(([k, v]) => `<b>${k}</b> ${v}`).join('<br>');
    const L = frameLog.list, last = L.at(-1), key = last ? L.length + last.ms + Number(last.at.replace(/:/g, '')) : 0;
    if (key !== this.jamN) { this.jamN = key; this.jams.innerHTML = `<b>끊김</b> ${L.length ? `최근 ${L.length}개` : '없음'}${frameLog.lines(6).map((t) => `<br>${t}`).join('')}`; }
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
