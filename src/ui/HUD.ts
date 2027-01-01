import { FRAME } from '../data/frame';
import { keyName } from '../core/Keys';
import { SEASON_NAMES, dateOf } from '../data/calendar';
import { tipText, type HoverTip } from './HoverTip';
import { icon, seasonArt, type IconId } from './icons';

/** 화면 위쪽: 자원 막대(왼쪽) · 날짜와 배속(오른쪽). 수량·날짜·그림은 바뀔 때만 고친다 */
export interface HudResource { id: string; name: string }

const SPEED_ICON: IconId[] = ['speed1', 'speed4', 'speed8'];
const SPEED_KEY = ['speed1', 'speed2', 'speed3'] as const;
/** 계절 둘레 줄의 길이 (반지름 44) */
const RING = 2 * Math.PI * 44;

/** 막대의 수량: 만이 넘으면 '1.2만' (자세한 수는 설명에) */
const amount = (v: number) => v < 10000 ? String(Math.floor(v)) : `${(Math.floor(v / 1000) / 10).toFixed(v < 1e6 ? 1 : 0)}만`;

export class HUD {
  readonly el = document.createElement('div');
  readonly date = document.createElement('div');
  private cells = new Map<string, { box: HTMLElement; v: HTMLElement; d: HTMLElement; x: HTMLElement }>();
  /** 툴팁 내용 (main이 장부·창고로 채운다) */
  tipFor: (id: string) => string = () => '';
  /** 인구 툴팁 내용 (main: 신분별) */
  popTip: () => string = () => '';
  /** 날짜 툴팁의 지금 시각 · 낮밤 */
  clock: () => string = () => '';
  /** 실제로 흐르는 배속 */
  realSpeed: () => number = () => 1;
  private speedBtns: HTMLButtonElement[] = [];
  onSpeed: (s: number) => void = () => {};

  constructor(root: HTMLElement, resources: readonly HudResource[], private tip: HoverTip) {
    const cell = (id: string, more = '') => `<div class="hr" data-rr="${id}">${icon(id as IconId)}<span class="hr-t"><b data-v>0</b><small><i data-d></i><i data-x></i></small></span></div>${more}`;
    this.el.className = 'hud-top hanji';
    this.el.innerHTML = `${resources.map((r) => cell(r.id)).join('')}<span class="hud-sep"></span>${cell('know')}${cell('people')}`;
    this.date.className = 'hud-date hanji';
    this.date.innerHTML = `
      <div class="hd-season" data-season><span data-art></span><svg viewBox="0 0 96 96"><circle class="ring-back" cx="48" cy="48" r="44"/><circle class="ring" cx="48" cy="48" r="44" transform="rotate(-90 48 48)" data-ring/></svg></div>
      <div class="hd-right"><div class="hd-text" data-date></div>
        <div class="hd-speed"><button class="rnd" data-s="0">${icon('pause')}</button>${FRAME.speeds.map((s, i) => `<button class="rnd" data-s="${s}">${icon(SPEED_ICON[i])}</button>`).join('')}</div></div>`;
    root.append(this.el, this.date);
    for (const e of this.el.querySelectorAll<HTMLElement>('[data-rr]')) {
      const id = e.dataset.rr!;
      this.cells.set(id, { box: e, v: e.querySelector('[data-v]')!, d: e.querySelector('[data-d]')!, x: e.querySelector('[data-x]')! });
      this.tip.add(e, id === 'people' ? () => tipText('인구', '', this.workers) + this.popTip()
        : id === 'know' ? () => tipText('학식', '', `쌓인 학식 ${this.know.toLocaleString('ko')} · 서당에서 생긴다 — 발전표 연구에만 쓴다`) : () => this.tipFor(id));
    }
    const day = this.date.querySelector<HTMLElement>('[data-date]')!;
    for (const e of [this.date.querySelector<HTMLElement>('[data-season]')!, day]) this.tip.add(e, () => this.dateTip());
    window.addEventListener('ui-fit', () => this.refit());
    this.speedBtns = [...this.date.querySelectorAll<HTMLButtonElement>('[data-s]')];
    this.speedBtns.forEach((b, i) => {
      const s = Number(b.dataset.s);
      b.addEventListener('click', () => this.onSpeed(s));
      this.tip.add(b, () => tipText(s === 0 ? '멈춤' : s === 1 ? '정배속' : `${s}배속`, keyName(s === 0 ? 'pause' : SPEED_KEY[i - 1]), this.paceNote(s)));
    });
  }

  /** 컴퓨터가 배속을 못 따라가면 실제로 흐르는 배속을 적는다 */
  private paceNote(s: number) {
    const real = this.realSpeed();
    return s > 1 && s === this.speed && real < s * 0.95 ? `지금은 ${real.toFixed(1)}배속으로 흐른다 (컴퓨터가 따라가는 만큼)` : '';
  }
  private dateTip() {
    const d = dateOf(this.day);
    return tipText(`${d.year}년 ${d.month}월 ${d.day}일`, '', `${SEASON_NAMES[d.season]} · ${this.clock()}`);
  }
  /** 툴팁이 떠 있으면 내용 갱신 */
  refreshTip() { this.tip.refresh(); }

  private put(e: HTMLElement, t: string) {
    if (e.textContent === t) return;
    const wider = e.textContent!.length !== t.length;
    e.textContent = t;
    if (wider) this.refit();
  }
  private tone(e: HTMLElement, up: boolean) { const k = up ? 'up' : 'down'; if (e.className !== k) e.className = k; }
  private fitting = false;
  /** 글자 수가 달라졌을 때만: 수량이 길어 막대를 넘치면 그림과 글자를 함께 줄인다 (글자는 12px까지) */
  private refit() {
    if (this.fitting) return;
    this.fitting = true;
    queueMicrotask(() => {
      this.fitting = false;
      let fit = 1;
      for (let i = 0; i < 6; i++) {
        this.el.style.setProperty('--fit', fit.toFixed(3));
        const box = this.el.getBoundingClientRect(), pad = box.width * 0.013;
        let need = pad * 2;
        for (const c of this.el.children) need += c.getBoundingClientRect().width;
        if (need <= box.width) break;
        fit *= Math.max(0.6, box.width / need - 0.005);
      }
    });
  }
  /** 하루 증감 (0이면 숨김) */
  setDelta(id: string, d: number) {
    const c = this.cells.get(id);
    if (!c) return;
    const r = Math.round(d), t = r === 0 ? '' : `${r > 0 ? '▲' : '▼'}${Math.abs(r)}`;
    this.put(c.d, t); this.tone(c.d, r >= 0);
  }
  /** 건설 현장에서 기다리는 자원 — 그림이 붉게 깜빡인다 */
  setShort(id: string, on: boolean) { this.cells.get(id)?.box.classList.toggle('short', on); }
  setResource(id: string, v: number) { const c = this.cells.get(id); if (c) this.put(c.v, amount(v)); }
  /** 총량에 넣지 않는 곳에 있는 양 (생산 건물의 임시 저장) — 빈 문자열이면 숨김 */
  setExtra(id: string, text: string) { const c = this.cells.get(id); if (c) this.put(c.x, text); }
  /** 학식: 쌓인 양 · 하루 증가 */
  setKnowledge(v: number, perDay: number) {
    const c = this.cells.get('know')!;
    this.know = Math.floor(v);
    this.put(c.v, amount(v));
    this.put(c.d, perDay > 0.05 ? `▲${perDay.toFixed(perDay < 10 ? 1 : 0)}` : '');
    this.tone(c.d, true);
  }
  private know = 0;
  private workers = '';
  /** 인구 = 가구 주민 / 거주 최대. 일하는 사람 수는 설명에 */
  setPopulation(n: number, cap: number, workers = 0) {
    this.put(this.cells.get('people')!.v, `${n}/${cap}`);
    this.workers = `사는 사람 ${n}명 · 살 수 있는 수 ${cap}명 · 일하는 사람 ${workers}명`;
  }

  private day = -1;
  private season = -1;
  private speed = 1;
  /** 날짜: 하루에 한 번, 계절 그림은 철이 바뀔 때만 */
  setDay(day: number) {
    if (day === this.day) return;
    this.day = day;
    const d = dateOf(day);
    this.put(this.date.querySelector('[data-date]')!, `${d.year}년 ${d.month}월`);
    this.date.querySelector<SVGCircleElement>('[data-ring]')!.style.strokeDasharray = `${(RING * d.done).toFixed(1)} ${RING.toFixed(1)}`;
    if (d.season !== this.season) { this.season = d.season; this.date.querySelector('[data-art]')!.innerHTML = seasonArt(d.season); }
  }
  setSpeed(s: number) { this.speed = s; this.speedBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.s) === s)); this.tip.refresh(); }
}
