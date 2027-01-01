import { keyName } from '../core/Keys';
import { DOCK, type DockId } from '../data/pickMenu';
import { tipText, type HoverTip } from './HoverTip';
import { icon } from './icons';

/** 가운데 아래 둥근 단추 다섯: 길 · 건축 · 지도 · 사전 · 설정. 한 번에 하나만 열린다 (여닫기는 main의 openMenu) */
export class DockBar {
  readonly el = document.createElement('div');
  onPick: (id: DockId) => void = () => {};

  constructor(root: HTMLElement, tip: HoverTip) {
    this.el.className = 'dock passthrough';
    this.el.innerHTML = DOCK.map((d) => `<button class="rnd big" data-dock="${d.id}">${icon(d.icon)}<span class="dot" data-dot></span></button>`).join('');
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-dock]'); if (!b) return; tip.hide(); this.onPick(b.dataset.dock as DockId); });
    tip.within(this.el, '[data-dock]', (b) => { const d = DOCK.find((q) => q.id === b.dataset.dock)!; return tipText(d.name, keyName(d.key), d.text); });
  }
  private at(id: DockId) { return this.el.querySelector<HTMLElement>(`[data-dock="${id}"]`)!; }
  setOpen(id: DockId | null) { for (const d of DOCK) this.at(d.id).classList.toggle('on', d.id === id); }
  /** 단추 귀퉁이의 작은 점 (읽지 않은 소식) */
  setNew(id: DockId, on: boolean) { this.at(id).querySelector('[data-dot]')!.classList.toggle('new', on); }
  /** 단추 귀퉁이의 수 (읽지 않은 서찰 등). 0이면 숨김 */
  setDot(id: DockId, n: number) { const e = this.at(id).querySelector<HTMLElement>('[data-dot]')!; const t = n ? String(n) : ''; if (e.textContent !== t) e.textContent = t; }
}
