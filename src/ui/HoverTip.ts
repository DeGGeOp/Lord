/** 마우스를 올리면 뜨는 설명 (자원 · 날짜 · 둥근 단추가 함께 쓴다): 한 번에 하나만, 화면 밖으로 나가지 않게 */
export class HoverTip {
  private el = document.createElement('div');
  private at: HTMLElement | null = null;
  private html: () => string = () => '';

  constructor(root: HTMLElement) {
    this.el.className = 'res-tip hanji';
    this.el.style.display = 'none';
    root.appendChild(this.el);
  }

  /** 이 단추·칸에 설명을 단다 */
  add(e: HTMLElement, html: () => string) {
    e.addEventListener('pointerenter', () => { this.at = e; this.html = html; this.show(); });
    e.addEventListener('pointerleave', () => { if (this.at === e) this.hide(); });
  }
  /** 안의 칸들이 자주 바뀌는 곳: 이 안에서 선택자에 맞는 것 모두에 설명을 단다 */
  within(root: HTMLElement, sel: string, html: (e: HTMLElement) => string) {
    root.addEventListener('pointerover', (ev) => {
      const e = (ev.target as HTMLElement).closest<HTMLElement>(sel);
      if (e === this.at) return;
      if (e) { this.at = e; this.html = () => html(e); this.show(); } else if (this.at && root.contains(this.at) && this.at.matches(sel)) this.hide();
    });
    root.addEventListener('pointerleave', () => { if (this.at && (!this.at.isConnected || (root.contains(this.at) && this.at.matches(sel)))) this.hide(); });
  }
  hide() { this.at = null; this.el.style.display = 'none'; }
  /** 떠 있으면 내용을 새로 */
  refresh() { if (this.at) this.show(); }

  private last = '';
  private show() {
    const html = this.html();
    if (!html || !this.at!.isConnected) { this.hide(); return; }
    if (html !== this.last) { this.last = html; this.el.innerHTML = html; }
    this.el.style.display = '';
    const box = this.at!.getBoundingClientRect(), t = this.el.getBoundingClientRect(), k = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
    const x = Math.max(6, Math.min(innerWidth - t.width - 6, box.left + box.width / 2 - t.width / 2));
    const win = (this.at!.closest('.hanji') ?? (this.at!.closest('.dock') && document.querySelector('.pick:not(.hidden)')))?.getBoundingClientRect() ?? box;
    // 창을 가리지 않게: 위쪽 창이면 그 아래, 아래쪽 창이면 그 위
    const below = Math.max(box.bottom, win.bottom) + 6, y = win.top < innerHeight / 2 && below + t.height < innerHeight - 6 ? below : Math.max(6, Math.min(box.top, win.top) - 6 - t.height);
    this.el.style.left = `${x / k}px`; this.el.style.top = `${y / k}px`;
  }
}

/** 큰 이름 + 글쇠 + 설명 한 줄 */
export const tipText = (name: string, key = '', text = '') => `<div class="tip-name">${name}${key ? `<kbd>${key}</kbd>` : ''}</div>${text ? `<div class="sec">${text}</div>` : ''}`;
