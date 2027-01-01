import { keyName } from '../core/Keys';
import { BOOK_TABS, bookEntries, findEntries, type BookEntry, type BookTab } from '../data/book';
import type { BuildingDef } from '../data/buildings/types';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import { cardOf } from './cards';
import { icon, type IconId } from './icons';
import { isShown, setShown } from './visibility';

/** 사전 창 (data/book): 맨 위 찾기 · 왼쪽 목록 · 오른쪽 그림과 설명. 위쪽 단추로 발전표와 지난 소식을 연다 */
export class BookPanel {
  readonly el = document.createElement('div');
  onClose: () => void = () => {};
  onResearch: () => void = () => {};
  onNews: () => void = () => {};
  techName: (id: string) => string = (id) => id;

  private list: BookEntry[] = [];
  private tab: BookTab = 'building';
  /** 갈래마다 마지막에 본 항목 */
  private last: Partial<Record<BookTab, string>> = {};
  private q = '';
  private $ = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;

  constructor(root: HTMLElement, private defs: readonly BuildingDef[]) {
    this.el.className = 'book hanji hidden';
    this.el.innerHTML = `<div class="bk-top"><b class="bk-title">사전</b><input class="bk-find" type="search" placeholder="이름이나 설명으로 찾기" maxlength="20" spellcheck="false" data-find>
        <button class="btn" data-research>${icon('d_research')}발전표<kbd data-k="research"></kbd></button><button class="btn" data-news>${icon('d_news')}지난 소식<kbd data-k="news"></kbd><span class="dot new" data-dot></span></button><button class="bk-x" data-close>✕</button></div>
      <div class="bk-tabs">${BOOK_TABS.map((t) => `<button class="bk-tab" data-booktab="${t.id}">${icon(t.icon as IconId)}${t.name}</button>`).join('')}</div>
      <div class="bk-main"><div class="bk-list" data-list></div><div class="bk-page" data-page></div></div>`;
    root.appendChild(this.el);
    const find = this.$<HTMLInputElement>('[data-find]');
    find.addEventListener('input', () => { this.q = find.value; this.render(); });
    find.addEventListener('keydown', (e) => {
      // 글을 치는 동안 Esc: 찾던 글을 먼저 지우고, 비어 있으면 창을 닫는다
      if (e.key !== 'Escape' || e.isComposing) return;
      if (find.value) { e.preventDefault(); this.clear(); this.render(); } else this.onClose();
    });
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!t) return;
      if (t.dataset.close != null) this.onClose();
      else if (t.dataset.research != null) this.onResearch();
      else if (t.dataset.news != null) this.onNews();
      else if (t.dataset.booktab) { this.clear(); this.tab = t.dataset.booktab as BookTab; this.render(); }
      else if (t.dataset.entry) { this.last[this.at(t.dataset.entry)!.tab] = t.dataset.entry; this.pick(t.dataset.entry); }
      else if (t.dataset.link) this.go(t.dataset.link);
    });
  }
  get open() { return isShown(this.el); }
  get showing(): BookTab { return this.tab; }
  /** 연다 (갈래를 주면 그 갈래로) · 닫는다 */
  toggle(on: boolean, tab?: BookTab) {
    if (on) {
      // 글쇠를 바꿨을 수 있어 열 때마다 새로 만든다
      this.list = bookEntries(this.defs);
      for (const k of this.el.querySelectorAll<HTMLElement>('[data-k]')) k.textContent = keyName(k.dataset.k as 'news' | 'research');
      if (tab) { this.tab = tab; this.clear(); }
      this.render();
    } else if (this.open) this.$('[data-find]').blur();
    setShown(this.el, on);
    if (on) this.show();
  }
  /** 읽지 않은 소식이 있음 */
  setNews(on: boolean) { this.$('[data-dot]').classList.toggle('on', on); }
  /** 그 항목을 펼친다 */
  go(id: string) { const e = this.at(id); if (!e) return; this.clear(); this.tab = e.tab; this.last[e.tab] = id; this.render(); this.show(); }

  private at(id: string) { return this.list.find((e) => e.id === id); }
  private clear() { this.q = ''; this.$<HTMLInputElement>('[data-find]').value = ''; }
  private show() { this.el.querySelector('.bk-item.on')?.scrollIntoView({ block: 'nearest' }); }

  private render() {
    const found = this.q.trim() ? findEntries(this.list, this.q) : null, items = found ?? this.list.filter((e) => e.tab === this.tab);
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-booktab]')) b.classList.toggle('on', !found && b.dataset.booktab === this.tab);
    const groups = new Map<string, BookEntry[]>();
    for (const e of items) { const g = found ? BOOK_TABS.find((t) => t.id === e.tab)!.name : e.group; groups.set(g, [...(groups.get(g) ?? []), e]); }
    this.$('[data-list]').innerHTML = [...groups].map(([g, l]) => `${groups.size > 1 || found ? `<div class="bk-group">${g}</div>` : ''}${l.map((e) => `<button class="bk-item" data-entry="${e.id}">${this.pic(e)}<span>${e.name}</span></button>`).join('')}`).join('')
      || '<p class="bk-none">맞는 것이 없습니다</p>';
    this.$('[data-list]').scrollTop = 0;
    const want = this.last[this.tab], first = found ? found[0] : items.find((e) => e.id === want) ?? items[0];
    this.pick(first?.id ?? '');
  }
  private pic(e: BookEntry) { const c = e.card && cardOf(e.card); return c ? `<img src="${c}" alt="" draggable="false">` : icon(e.icon as IconId); }
  private pick(id: string) {
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-entry]')) b.classList.toggle('on', b.dataset.entry === id);
    const e = this.at(id), page = this.$('[data-page]');
    page.scrollTop = 0;
    if (!e) { page.innerHTML = ''; return; }
    const mats = (Object.entries(e.mats?.list ?? {}) as [ResourceId, number][]).filter(([, v]) => v >= 0.05);
    const row = (a: string, b: string) => `<div class="bk-row"><span>${a}</span><div>${b}</div></div>`;
    const link = (x: string) => { const q = this.at(x); return q ? `<button class="bk-link" data-link="${x}">${q.tab === 'building' ? '' : icon(q.icon as IconId)}${q.name}</button>` : ''; };
    page.innerHTML = (e.keys ? '' : `<div class="bk-pic${e.card ? '' : ' art'}">${this.pic(e)}</div>`) + `<h2>${e.name}</h2>${e.text ? `<p>${e.text}</p>` : ''}`
      + (mats.length ? row(`드는 자재${e.mats!.per ? `<small>${e.mats!.per}</small>` : ''}`, `<div class="bk-mats">${mats.map(([r, v]) => `<button class="bk-link" data-link="resource:${r}">${icon(r as IconId)}${RES_BY_ID[r].name} ${v < 10 ? +v.toFixed(1) : Math.round(v)}</button>`).join('')}</div>`) : '')
      + (e.tech ? row('먼저 할 연구', this.techName(e.tech)) : '') + e.rows.map(([a, b]) => row(a, b)).join('')
      + (e.links ?? []).filter((l) => l.ids.length).map((l) => row(l.label, l.ids.map(link).join(''))).join('')
      + (e.keys ? `<div class="bk-keys">${e.keys.map(([a, b]) => `<kbd>${a}</kbd><span>${b}</span>`).join('')}</div>` : '');
  }
}
