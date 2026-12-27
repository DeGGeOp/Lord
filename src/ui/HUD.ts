/** 상단 HUD: 자원(아이콘 · 창고 수량 · (임시 저장) · 하루 증감, 마우스를 올리면 툴팁), 인구, 날짜, 배속 */
export interface HudResource { id: string; name: string; icon: string }

export class HUD {
  readonly el: HTMLDivElement;
  private values = new Map<string, HTMLElement>();
  private extras = new Map<string, HTMLElement>();
  private deltas = new Map<string, HTMLElement>();
  private boxes = new Map<string, HTMLElement>();
  private tip: HTMLDivElement;
  private tipId: string | null = null;
  /** 툴팁 내용 (main이 장부·창고로 채운다) */
  tipFor: (id: string) => string = () => '';
  private dateEl: HTMLElement;
  private popEl: HTMLElement;
  private speedBtns: HTMLButtonElement[] = [];
  onSpeed: (s: number) => void = () => {};
  /** 생태 오버레이 단추 (동물 · 물고기) */
  onEco: (kind: 'land' | 'water', on: boolean) => void = () => {};
  /** 생태 단추 켜짐 표시 */
  setEco(kind: 'land' | 'water', on: boolean) { this.el.querySelector(`[data-eco="${kind}"]`)?.classList.toggle('on', on); }
  /** 물길 보기 단추 (한반도 지도에서만) */
  hideWater() { this.el.querySelector<HTMLElement>('[data-water]')!.style.display = 'none'; }
  onWater: (on: boolean) => void = () => {};
  /** 광맥 오버레이 단추 */
  onVein: (on: boolean) => void = () => {};
  setVein(on: boolean) { this.el.querySelector('[data-vein]')?.classList.toggle('on', on); }
  get settingsButton() { return this.el.querySelector<HTMLElement>('[data-settings]')!; }

  constructor(root: HTMLElement, resources: readonly HudResource[]) {
    this.el = document.createElement('div');
    this.el.className = 'hud-top hanji';
    const res = resources
      .map((r) => `<span class="r" data-rr="${r.id}"><span class="ic" title="${r.name}">${r.icon}</span><span class="k">${r.name}</span><span class="v" data-r="${r.id}">0</span><span class="x" data-x="${r.id}"></span><span class="d" data-d="${r.id}"></span></span>`)
      .join('');
    this.el.innerHTML = `
      <span class="hud-title">상량</span>
      <span class="hud-res">${res}</span>
      <span class="hud-sep"></span>
      <span class="r know" data-know title="학식 (서당에서 생긴다 — 발전표 연구에만 쓴다)"><span class="ic">학</span><span class="v" data-kv>0</span><span class="d up" data-kd></span></span>
      <span class="hud-sep"></span>
      <span class="r" data-popbox>인구 <b data-pop>0</b></span>
      <span class="hud-sep"></span>
      <span class="hud-date" data-date>1년 봄 1일</span>
      <span class="hud-speed">
        <button class="btn" data-s="0" title="일시정지 (Space)">❚❚</button>
        <button class="btn on" data-s="1">1×</button>
        <button class="btn" data-s="2">2×</button>
        <button class="btn" data-s="3">3×</button>
      </span>
      <span class="hud-sep"></span>
      <button class="btn" data-eco="land" title="동물 서식 구역 · 개체 수 (오버레이)">동물</button>
      <button class="btn" data-eco="water" title="물고기 서식 구역 · 개체 수 (오버레이)">물고기</button>
      <button class="btn" data-water title="물길 (강 종류 · 깊이 · 물살 · 여울)">물길</button>
      <button class="btn" data-vein title="광맥 영역 · 매장량 (오버레이)">광맥</button>
      <button class="btn" data-landview title="땅 소유 (나라 땅 연회색 · 자작지 가구 색)">땅 소유</button>
      <button class="btn" data-research title="발전표 (T)">발전표</button>
      <button class="btn" data-campaign title="팔도 지도 (M) — 지도를 보는 동안에도 시간이 흐른다">팔도 지도<span class="badge" data-cbadge></span></button>
      <button class="btn" data-news title="지난 소식 (N)">소식</button>
      <button class="btn hud-set" data-settings title="설정">설정</button>`;
    root.appendChild(this.el);
    this.el.querySelectorAll<HTMLElement>('[data-r]').forEach((e) => this.values.set(e.dataset.r!, e));
    this.el.querySelectorAll<HTMLElement>('[data-x]').forEach((e) => this.extras.set(e.dataset.x!, e));
    this.el.querySelectorAll<HTMLElement>('[data-d]').forEach((e) => this.deltas.set(e.dataset.d!, e));
    this.el.querySelectorAll<HTMLElement>('[data-rr]').forEach((e) => {
      this.boxes.set(e.dataset.rr!, e);
      e.addEventListener('pointerenter', () => { this.tipId = e.dataset.rr!; this.showTip(); });
      e.addEventListener('pointerleave', () => { this.tipId = null; this.tip.style.display = 'none'; });
    });
    this.tip = document.createElement('div');
    this.tip.className = 'res-tip hanji';
    this.tip.style.display = 'none';
    root.appendChild(this.tip);
    this.dateEl = this.el.querySelector('[data-date]')!;
    this.popEl = this.el.querySelector('[data-pop]')!;
    this.speedBtns = [...this.el.querySelectorAll<HTMLButtonElement>('[data-s]')];
    this.speedBtns.forEach((b) => b.addEventListener('click', () => this.onSpeed(Number(b.dataset.s))));
    this.el.querySelectorAll<HTMLButtonElement>('[data-eco]').forEach((b) => b.addEventListener('click', () => {
      b.classList.toggle('on');
      this.onEco(b.dataset.eco as 'land' | 'water', b.classList.contains('on'));
    }));
    const wb = this.el.querySelector<HTMLButtonElement>('[data-water]')!;
    wb.addEventListener('click', () => { wb.classList.toggle('on'); this.onWater(wb.classList.contains('on')); });
    this.bindVein();
    this.el.querySelector('[data-research]')!.addEventListener('click', () => this.onResearch());
    this.el.querySelector('[data-news]')!.addEventListener('click', () => this.onNews());
    this.el.querySelector('[data-campaign]')!.addEventListener('click', () => this.onCampaign());
    const lv = this.el.querySelector<HTMLButtonElement>('[data-landview]')!;
    lv.addEventListener('click', () => { lv.classList.toggle('on'); this.onLandView(lv.classList.contains('on')); });
    // 인구 툴팁: 신분별 가구·인구 (main의 census)
    const pb = this.el.querySelector<HTMLElement>('[data-popbox]')!;
    pb.addEventListener('pointerenter', () => {
      const r = pb.getBoundingClientRect();
      this.tip.innerHTML = this.popTip();
      this.tip.style.left = `${r.left}px`; this.tip.style.top = `${r.bottom + 6}px`;
      this.tip.style.display = 'block';
    });
    pb.addEventListener('pointerleave', () => { this.tip.style.display = 'none'; });
  }

  /** 땅 소유 보기 단추 */
  onLandView: (on: boolean) => void = () => {};
  setLandView(on: boolean) { this.el.querySelector('[data-landview]')?.classList.toggle('on', on); }
  /** 인구 툴팁 내용 (main: 신분별) */
  popTip: () => string = () => '';

  /** 팔도 지도 단추 · 읽지 않은 서찰 수 */
  onCampaign: () => void = () => {};
  setCampaignBadge(n: number) { const b = this.el.querySelector<HTMLElement>('[data-cbadge]'); if (b) b.textContent = n ? String(n) : ''; }
  /** 지난 소식 단추 */
  onNews: () => void = () => {};
  /** 발전표 단추 */
  onResearch: () => void = () => {};
  /** 학식: 쌓인 양 · 하루 증가 */
  setKnowledge(v: number, perDay: number) {
    const a = this.el.querySelector<HTMLElement>('[data-kv]'), d = this.el.querySelector<HTMLElement>('[data-kd]');
    if (a) a.textContent = String(Math.floor(v));
    if (d) d.textContent = perDay > 0.05 ? `+${perDay.toFixed(perDay < 10 ? 1 : 0)}/일` : '';
  }

  private bindVein() {
    const b = this.el.querySelector<HTMLButtonElement>('[data-vein]');
    b?.addEventListener('click', () => { b.classList.toggle('on'); this.onVein(b.classList.contains('on')); });
  }

  private showTip() {
    if (!this.tipId) return;
    const box = this.boxes.get(this.tipId)!.getBoundingClientRect();
    const html = this.tipFor(this.tipId);
    if (this.tip.innerHTML !== html) this.tip.innerHTML = html;
    this.tip.style.display = '';
    this.tip.style.left = `${Math.max(4, Math.min(window.innerWidth - 330, box.left - 8))}px`;
    this.tip.style.top = `${box.bottom + 6}px`;
  }
  /** 툴팁이 떠 있으면 내용 갱신 */
  refreshTip() { if (this.tipId) this.showTip(); }

  /** 하루 증감 (0이면 숨김) */
  setDelta(id: string, d: number) {
    const e = this.deltas.get(id);
    if (!e) return;
    const r = Math.round(d);
    const t = r === 0 ? '' : `${r > 0 ? '▲' : '▼'}${Math.abs(r)}/일`;
    if (e.textContent !== t) { e.textContent = t; e.className = `d ${r > 0 ? 'up' : r < 0 ? 'down' : ''}`; }
  }
  /** 건설 현장에서 기다리는 자원 — 아이콘이 붉게 깜빡인다 */
  setShort(id: string, on: boolean) { this.boxes.get(id)?.classList.toggle('short', on); }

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
