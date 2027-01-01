import { DISPLAY } from '../data/display';
import { fixJosa } from '../core/josa';
import { isShown, passthrough, setShown } from './visibility';

interface Entry { key: string; html: string; n: number; date: string; at: number; el?: HTMLElement; timer?: number }

/** 이름(<b>)과 숫자를 뺀 글 — 같은 갈래의 알림인지 본다 */
const keyOf = (html: string) => html.replace(/<b>.*?<\/b>/g, '#').replace(/<[^>]+>/g, '').replace(/[\d.,]+/g, '0').trim();

/**
 * 알림: 화면 위쪽에 차곡차곡 쌓인다. 같은 갈래가 잇따르면 한 줄로 묶어 '외 n건'을 붙인다.
 * 지난 소식 창(N)에 게임 날짜와 함께 남는다.
 */
export class Notices {
  readonly el: HTMLElement;
  private stack: HTMLElement;
  private list: Entry[] = [];
  private unread = false;
  /** 읽지 않은 소식이 생기거나 다 읽었을 때 */
  onUnread: (on: boolean) => void = () => {};

  constructor(root: HTMLElement, toasts: HTMLElement, private date: () => string) {
    this.stack = passthrough(document.createElement('div'));
    this.stack.className += ' toasts';
    this.el = document.createElement('div');
    this.el.className = 'news hanji hidden';
    toasts.appendChild(this.stack); root.appendChild(this.el);
    this.el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.close')) this.toggle(false); });
  }

  add(raw: string, sec: number) {
    const html = fixJosa(raw);
    const now = performance.now() / 1000, key = keyOf(html);
    let e = this.list[0]?.key === key || this.list.some((x) => x.key === key && x.el) ? this.list.find((x) => x.key === key) : undefined;
    if (e && now - e.at < DISPLAY.notices.group) {
      e.n++; e.html = html;
      this.list.splice(this.list.indexOf(e), 1);
    } else e = { key, html, n: 1, date: '', at: now };
    e.at = now; e.date = this.date();
    this.list.unshift(e);
    if (this.list.length > DISPLAY.notices.keep) this.list.pop();
    if (!e.el) {
      e.el = document.createElement('div');
      e.el.className = 'toast hanji';
      this.stack.appendChild(e.el);
      const over = this.list.filter((x) => x.el);
      if (over.length > DISPLAY.notices.max) this.drop(over[over.length - 1]);
    }
    e.el.style.opacity = '';
    e.el.innerHTML = this.text(e);
    clearTimeout(e.timer);
    const it = e;
    e.timer = window.setTimeout(() => {
      if (it.el) it.el.style.opacity = '0';
      it.timer = window.setTimeout(() => this.drop(it), 450);
    }, sec * 1000);
    if (isShown(this.el)) this.render(); else this.mark(true);
  }
  private mark(on: boolean) { if (on !== this.unread) { this.unread = on; this.onUnread(on); } }

  toggle(on = !isShown(this.el)) { if (on) { this.render(); this.mark(false); } setShown(this.el, on); }
  get open() { return isShown(this.el); }
  /** 지난 소식 (새것부터 — 오류 보고서·시험) */
  get entries(): readonly { html: string; n: number; date: string }[] { return this.list; }

  private drop(e: Entry) { clearTimeout(e.timer); e.el?.remove(); e.el = undefined; }
  private text(e: Entry) { return e.html + (e.n > 1 ? ` <span class="muted">외 ${e.n - 1}건</span>` : ''); }
  private render() {
    this.el.innerHTML = `<span class="close" title="닫기 (Esc)">✕</span><div class="dbg-title">지난 소식</div>`
      + (this.list.length ? `<ul>${this.list.map((e) => `<li><small>${e.date}</small><div>${this.text(e)}</div></li>`).join('')}</ul>` : '<p class="set-hint">아직 소식이 없습니다</p>');
  }
}
