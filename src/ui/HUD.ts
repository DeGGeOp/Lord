/** 상단 HUD. 1단계에서는 자리만 잡아 두고, 자원·시간 시스템이 붙으면 값이 채워진다. */
export interface HudResource { id: string; name: string; }

export class HUD {
  readonly el: HTMLDivElement;
  private values = new Map<string, HTMLElement>();
  private extras = new Map<string, HTMLElement>();
  private dateEl: HTMLElement;
  private popEl: HTMLElement;
  private speedBtns: HTMLButtonElement[] = [];
  onSpeed: (s: number) => void = () => {};
  get settingsButton() { return this.el.querySelector<HTMLElement>('[data-settings]')!; }

  constructor(root: HTMLElement, resources: readonly HudResource[]) {
    this.el = document.createElement('div');
    this.el.className = 'hud-top hanji';
    const res = resources
      .map((r) => `<span class="r"><span class="k">${r.name}</span><span class="v" data-r="${r.id}">0</span><span class="x" data-x="${r.id}"></span></span>`)
      .join('');
    this.el.innerHTML = `
      <span class="hud-title">上樑 · 상량</span>
      <span class="hud-res">${res}</span>
      <span class="hud-sep"></span>
      <span class="r">인구 <b data-pop>0</b></span>
      <span class="hud-sep"></span>
      <span class="hud-date" data-date>1년 봄 1일</span>
      <span class="hud-speed">
        <button class="btn" data-s="0" title="일시정지 (Space)">❚❚</button>
        <button class="btn on" data-s="1">1×</button>
        <button class="btn" data-s="2">2×</button>
        <button class="btn" data-s="3">3×</button>
      </span>
      <button class="btn hud-set" data-settings title="설정">설정</button>`;
    root.appendChild(this.el);
    this.el.querySelectorAll<HTMLElement>('[data-r]').forEach((e) => this.values.set(e.dataset.r!, e));
    this.el.querySelectorAll<HTMLElement>('[data-x]').forEach((e) => this.extras.set(e.dataset.x!, e));
    this.dateEl = this.el.querySelector('[data-date]')!;
    this.popEl = this.el.querySelector('[data-pop]')!;
    this.speedBtns = [...this.el.querySelectorAll<HTMLButtonElement>('[data-s]')];
    this.speedBtns.forEach((b) => b.addEventListener('click', () => this.onSpeed(Number(b.dataset.s))));
  }

  setResource(id: string, v: number) {
    const e = this.values.get(id);
    if (e) e.textContent = String(Math.floor(v));
  }
  /** 총량에 넣지 않는 곳에 있는 양 (예: "+채석장 4") — 빈 문자열이면 숨김 */
  setExtra(id: string, text: string) {
    const e = this.extras.get(id);
    if (e && e.textContent !== text) e.textContent = text;
  }
  /** 인구 = 가구 주민 / 거주 최대, 일꾼은 따로 (+일꾼 K) */
  setPopulation(n: number, cap: number, workers = 0) {
    const t = `${n}/${cap}` + (workers ? ` (일하는 사람 ${workers})` : '');
    if (this.popEl.textContent !== t) this.popEl.textContent = t;
  }
  setDate(text: string) { this.dateEl.textContent = text; }
  setSpeed(s: number) { this.speedBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.s) === s)); }
}
