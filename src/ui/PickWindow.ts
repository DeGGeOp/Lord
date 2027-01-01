import type { BuildingDef } from '../data/buildings/types';
import { BUILDING_TAGS, MENU_ORDER, inMenu, menuTag, type TagDef } from '../data/buildingTags';
import { PICKS, type PickDef } from '../data/pickMenu';
import { LAYOUT } from '../data/layout';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import { fixJosa } from '../core/josa';
import { keyName } from '../core/Keys';
import { tipText, type HoverTip } from './HoverTip';
import { icon, type IconId } from './icons';
import { cardOf } from './cards';
import { setShown } from './visibility';

export type MenuId = TagDef['menu'];
interface Item extends PickDef { card?: string }

/** 건물 정의 → 항목 (드는 자재는 모든 단계의 합) */
function itemOf(d: BuildingDef): Item {
  const mats: Partial<Record<ResourceId, number>> = {};
  for (const s of d.stages) for (const [k, v] of Object.entries(s.materials) as [ResourceId, number][]) mats[k] = (mats[k] ?? 0) + (v ?? 0);
  return { id: `building:${d.id}`, tag: menuTag(d).id, name: d.name, icon: menuTag(d).icon, text: d.description, mats, card: cardOf(d.id) };
}

/**
 * 선택 창 (둥근 단추 바로 위): 아래 좁은 줄에서 갈래를, 위에서 그림 카드를 고른다.
 * 도구를 고르면 땅을 가리지 않게 한 줄(이름 · 선택지 · 그만두기)로 접히고, 도구를 끄면 다시 펼친다.
 */
export class PickWindow {
  readonly el = document.createElement('div');
  /** 항목을 골랐다 · 켜고 끄는 보기를 눌렀다 */
  onPick: (id: string) => void = () => {};
  /** 그만두기 */
  onQuit: () => void = () => {};
  /** 못 고르는 까닭 (연구 · 개수) — 고를 수 있으면 빈 글 */
  lockOf: (d: PickDef) => string = () => '';
  /** 지금 쓸 수 있는 자재 */
  have: (r: ResourceId) => number = () => Infinity;
  /** 지금 열린 창 · 쓰고 있는 도구 */
  menu: MenuId | null = null;
  active: string | null = null;

  private items: Item[];
  private tabs: TagDef[] = [];
  private last: Partial<Record<MenuId, string>> = {};
  private on = new Set<string>();
  private gone = new Set<string>();
  private badge = new Map<string, number>();
  private list: HTMLElement;
  private tabRow: HTMLElement;
  private body: HTMLElement;
  private line: HTMLElement;
  private opts: HTMLElement;
  private name: HTMLElement;

  constructor(root: HTMLElement, defs: readonly BuildingDef[], tip: HoverTip) {
    const rank = (id: string) => { const k = MENU_ORDER.indexOf(id.slice(9)); return k < 0 ? MENU_ORDER.length : k; };
    const buildings = new Map(defs.filter((d) => inMenu(d)).map((d) => [d.id, itemOf(d)]));
    this.items = [...PICKS.filter((p) => p.before), ...[...buildings.values()].sort((a, b) => rank(a.id) - rank(b.id)), ...PICKS.filter((p) => !p.before)];
    this.el.className = 'pick hanji hidden';
    this.el.innerHTML = `<div class="pk-body"><button class="pk-go" data-go="-1">‹</button><div class="pk-items" data-items></div><button class="pk-go" data-go="1">›</button></div>
      <div class="pk-tabs" data-tabs></div>
      <div class="pk-line hidden"><span class="pl-name" data-name></span><span class="pl-opts" data-opts></span><button class="btn" data-quit>그만두기</button></div>`;
    root.appendChild(this.el);
    const q = (s: string) => this.el.querySelector<HTMLElement>(s)!;
    this.body = q('.pk-body'); this.list = q('[data-items]'); this.tabRow = q('[data-tabs]'); this.line = q('.pk-line'); this.opts = q('[data-opts]'); this.name = q('[data-name]');
    q('[data-quit]').addEventListener('click', () => this.onQuit());
    this.tabRow.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]'); if (b) { tip.hide(); this.openTab(b.dataset.tab!); } });
    this.list.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]');
      if (!b || b.classList.contains('off')) return;
      tip.hide(); this.onPick(b.dataset.pick!);
    });
    // 카드가 많으면 휠과 화살표로 옆으로 넘긴다
    this.list.addEventListener('wheel', (e) => { e.preventDefault(); this.list.scrollLeft += e.deltaY || e.deltaX; }, { passive: false });
    this.list.addEventListener('scroll', () => this.arrows());
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-go]')) b.addEventListener('click', () => this.list.scrollBy({ left: Number(b.dataset.go) * this.list.clientWidth * 0.8, behavior: 'smooth' }));
    tip.within(this.tabRow, '[data-tab]', (b) => tipText(BUILDING_TAGS.find((t) => t.id === b.dataset.tab)!.name));
    tip.within(this.list, '[data-pick]', (b) => this.tipOf(this.items.find((i) => i.id === b.dataset.pick)!));
    tip.within(this.el, '[data-quit]', () => tipText('그만두기', keyName('escape')));
    // 부대 막대는 늘 이 창 위로. 창이 넓어 왼쪽 건물 창이나 오른쪽 줄의 자리까지 오면 그쪽도 이 창 위에서 끝난다
    const css = document.documentElement.style, fit = () => {
      const r = this.el.getBoundingClientRect(), v = getComputedStyle(document.documentElement), side = (e: Element | null) => e?.getBoundingClientRect(), left = (side(root)?.left ?? 0) + parseFloat(v.getPropertyValue('--side')) + LAYOUT.leftPanel * parseFloat(v.getPropertyValue('--ui')), right = side(root.querySelector('.col-right'))?.left ?? Infinity;
      css.setProperty('--pick-h', `${Math.ceil(r.height)}px`); css.setProperty('--pick-left', r.height && r.left < left + 8 ? `${Math.ceil(r.height)}px` : '0px'); css.setProperty('--pick-right-b', r.height && r.right > right - 8 ? `${Math.ceil((side(root)?.bottom ?? 0) - r.top) + 8}px` : '0px');
    };
    new ResizeObserver(fit).observe(this.el); window.addEventListener('ui-fit', fit);
  }

  /** 도구의 선택지 (한 줄에 놓는다 — 언제 보일지는 선택지가 정한다) */
  addOptions(el: HTMLElement) { this.opts.appendChild(el); }

  /** 창을 연다 (지난번에 보던 갈래로) · null이면 닫는다 */
  open(menu: MenuId | null) {
    this.menu = menu;
    if (menu) {
      this.tabs = BUILDING_TAGS.filter((t) => t.menu === menu && this.items.some((i) => i.tag === t.id && !this.gone.has(i.id)));
      this.openTab(this.last[menu] ?? this.tabs[0].id);
    }
    this.fit();
  }
  private openTab(id: string) {
    this.last[this.menu!] = id;
    this.tabRow.innerHTML = this.tabs.map((t) => `<button class="pk-tab${t.id === id ? ' on' : ''}" data-tab="${t.id}">${icon(t.icon as IconId)}</button>`).join('');
    this.list.innerHTML = this.items.filter((i) => i.tag === id && !this.gone.has(i.id)).map((i) => `<button class="pk-card" data-pick="${i.id}"><span class="pk-img">${i.card ? `<img src="${i.card}" alt="" draggable="false">` : icon(i.icon as IconId)}</span><span class="pk-name">${i.name}</span><span class="dot" data-dot></span></button>`).join('');
    this.list.scrollLeft = 0;
    this.refresh(); this.arrows();
  }
  /** 흐림 · 켜짐 · 수 (창이 펼쳐져 있는 동안 main이 가끔 부른다) */
  refresh() {
    if (!this.menu || this.active) return;
    for (const e of this.list.querySelectorAll<HTMLElement>('[data-pick]')) {
      const i = this.items.find((q) => q.id === e.dataset.pick)!, n = this.badge.get(i.id), dot = e.querySelector<HTMLElement>('[data-dot]')!, t = n ? String(n) : '';
      e.classList.toggle('off', !!this.lockOf(i));
      e.classList.toggle('short', this.lacks(i));
      e.classList.toggle('on', this.on.has(i.id));
      if (dot.textContent !== t) dot.textContent = t;
    }
  }
  private arrows() {
    const l = this.list, more = l.scrollWidth > l.clientWidth + 2;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-go]')) b.classList.toggle('gone', !more || (b.dataset.go === '1' ? l.scrollLeft + l.clientWidth >= l.scrollWidth - 2 : l.scrollLeft <= 1));
  }

  /** 도구를 쓰는 중 → 한 줄로 접는다. null이면 다시 펼친다 */
  setActive(id: string | null, name = '') {
    this.active = id;
    if (id) { const i = this.items.find((q) => q.id === id); this.name.innerHTML = `${icon((i?.icon ?? 'build') as IconId)}<b>${i?.name ?? name}</b>`; }
    this.fit();
  }
  private fit() {
    const tool = !!this.active;
    setShown(this.body, !tool && !!this.menu); setShown(this.tabRow, !tool && !!this.menu); setShown(this.line, tool);
    this.el.classList.toggle('line', tool);
    setShown(this.el, tool || !!this.menu);
    if (!tool) { this.refresh(); this.arrows(); }
  }

  /** 켜고 끄는 보기의 상태 · 항목 숨기기 · 카드 귀퉁이 수 */
  setOn(id: string, on: boolean) { if (on) this.on.add(id); else this.on.delete(id); this.refresh(); }
  isOn(id: string) { return this.on.has(id); }
  hideItem(id: string) { this.gone.add(id); }
  setBadge(id: string, n: number) { this.badge.set(id, n); this.refresh(); }

  private lacks(i: Item) { return Object.entries(i.mats ?? {}).some(([r, v]) => Math.round(v!) > 0 && this.have(r as ResourceId) < v! - 1e-6); }
  private tipOf(i: Item) {
    const why = this.lockOf(i);
    const mats = (Object.entries(i.mats ?? {}) as [ResourceId, number][]).filter(([, v]) => v >= 0.5)
      .map(([r, v]) => `<span class="${this.have(r) < v - 1e-6 ? 'lack' : ''}">${icon(r as IconId)}${RES_BY_ID[r].name} ${Math.round(v)}</span>`).join('');
    return tipText(i.name, i.id === 'map:korea' ? keyName('map') : '', i.text)
      + (mats ? `<div class="tip-mats">${i.per ? `<em>${i.per}</em>` : ''}${mats}</div>` : '') + (why ? `<div class="tip-why">${fixJosa(why)}</div>` : '');
  }
}
