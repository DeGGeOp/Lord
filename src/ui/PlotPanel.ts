import type { FactionController } from '../systems/FactionController';
import { Registry } from '../core/Registry';
import { resolveVariant } from '../data/buildings/types';
import { personName } from '../data/households';
import { PICKABLE_PLOTS, WALL_ORDER, plotType, wallDef, wallRank, type PlotTypeId, type WallId } from '../data/plots';
import { RESOURCES, type ResourceId } from '../data/resources';
import { isLegacyShape, type PlotState } from '../entities/Plot';
import type { HouseholdSystem } from '../systems/HouseholdSystem';
import { isChild } from '../systems/People';
import type { PlotSystem } from '../systems/PlotSystem';
import type { WallSystem } from '../systems/WallSystem';
import type { LaborSystem } from '../systems/Labor';
import { laborClick, laborHtml } from './LaborUI';
import type { WaterSystem } from '../systems/WaterSystem';
import type { FoodSystem } from '../systems/FoodSystem';
import { FOOD } from '../data/food';
import type { Household } from '../entities/Household';
import type { UnitStateData } from '../entities/Unit';
import { addonTabHtml, fieldHtml, householdHtml, type LandUI } from './LandUI';

const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<ResourceId, string>;
const STATUS = { building: '건설 중', stalled: '자재 부족', complete: '완공' } as const;
const ROLE: Record<string, string> = { child: '아이', villager: '주민', gather: '채집', haul: '운반', build: '건설', farm: '농사', cart: '수레꾼', water: '물 긷기' };
const JAR_TEXT = { ample: '넉넉함', low: '부족', empty: '없음' } as const;

/** 부지를 클릭하면 뜨는 패널: 종류·넓이·담장·건물·가구 */
export class PlotPanel {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private acc = 0;
  private id: number | null = null;
  private lastHtml = '';
  /** 문 옮기기 중 (main이 지도 클릭을 받아 옮긴다) */
  gateMode = false;
  onClose: () => void = () => {};
  onType: (id: number, type: PlotTypeId) => void = () => {};
  onWall: (id: number, wall: WallId) => void = () => {};
  onGate: (id: number, on: boolean) => void = () => {};
  onDelete: (id: number) => void = () => {};
  onCouple: (id: number) => void = () => {};
  /** 물 (main이 잇는다) */
  water: WaterSystem | null = null;
  food: FoodSystem | null = null;
  /** 신분·땅·부속 건물 (main이 잇는다) */
  landUI: LandUI | null = null;
  /** 가구원 한 줄 끝에 덧붙임 (학업·수료·잡과·관직 — main) · 가구 호적 (향리가 있으면 자세히 — main) */
  personExtra: (u: UnitStateData) => string = () => '';
  recordsHtml: (h: Household) => string = () => '';
  /** 신분·땅·부속 건물 버튼 (LandUI의 data-act) */
  onAct: (act: string, v: string, plotId: number) => void = () => {};
  /** 가구 부지 탭: 정보 / 부속 건물 */
  tab: 'info' | 'addon' = 'info';

  private pick = { picking: false };

  constructor(root: HTMLElement, private plots: PlotSystem, private walls: WallSystem, private homes: HouseholdSystem, private labor: LaborSystem, private cmd: FactionController) {
    this.el = document.createElement('div');
    this.el.className = 'bpanel ppanel hanji hidden';
    this.el.innerHTML = `<span class="close" title="닫기 (Esc)">✕</span><div class="body"></div>`;
    this.body = this.el.querySelector('.body')!;
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose());
    this.body.addEventListener('pointerdown', (e) => {
      const p = this.id != null ? this.plots.plot(this.id) : undefined;
      if (laborClick(e, this.labor, this.cmd, p ? this.labor.jobForPlot(p) : undefined, this.pick)) { this.acc = 1; return; }
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!t || this.id == null || (t as HTMLButtonElement).disabled) return;
      e.preventDefault();
      const id = this.id, v = t.dataset.v!;
      switch (t.dataset.act) {
        case 'type': this.onType(id, v as PlotTypeId); break;
        case 'wall': this.onWall(id, v as WallId); break;
        case 'gate': this.gateMode = !this.gateMode; this.onGate(id, this.gateMode); break;
        case 'del': this.onDelete(id); break;
        case 'couple': this.onCouple(id); break;
        case 'emptyJar': { const h = this.homes.ofPlot(id); if (h) this.water?.empty(h); break; }
        case 'tab': this.tab = v as 'info' | 'addon'; break;
        default: this.onAct(t.dataset.act!, v, id);
      }
      this.acc = 1;
    });
    root.appendChild(this.el);
  }

  show(id: number | null) {
    if (id !== this.id) { this.pick.picking = false; this.tab = 'info'; }
    if (id !== this.id && this.gateMode) { this.gateMode = false; if (this.id != null) this.onGate(this.id, false); }
    this.id = id;
    this.el.classList.toggle('hidden', id == null);
    this.acc = 1;
  }
  get shown() { return this.id; }

  update(dt: number) {
    if (this.id == null) return;
    const p = this.plots.plot(this.id);
    if (!p) { this.onClose(); return; }
    if ((this.acc += dt) < 0.2) return;
    this.acc = 0;
    const html = this.html(p);
    if (html === this.lastHtml) return;
    this.lastHtml = html;
    // 바뀐 줄만 갈아 끼운다 (나이·출산 시각이 계속 바뀌어도 버튼은 그대로 — 누르는 중에 사라지지 않게)
    const tpl = document.createElement('template');
    tpl.innerHTML = html.trim();
    const next = [...tpl.content.children];
    const cur = [...this.body.children];
    next.forEach((el, i) => {
      const old = cur[i];
      if (!old) this.body.appendChild(el);
      else if (old.outerHTML !== el.outerHTML) old.replaceWith(el);
    });
    for (let i = next.length; i < cur.length; i++) cur[i].remove();
  }

  /** 식사: 하루 먹는 양 · 배고픔 · 최근 먹은 종류 (식단 보너스) */
  private foodHtml(h: Household): string {
    const f = this.food;
    if (!f) return '';
    const kinds = f.recentKinds(h);
    const hunger = h.hunger ?? 0;
    const bonus = f.variety(h) - FOOD.base;
    return `
      <div class="bp-row"><span>식사</span><span class="${hunger > 0.05 ? 'bp-full' : ''}">하루 ${f.needPerDay(h).toFixed(1)} · ${hunger > 0.05 ? `배고픔 ${hunger.toFixed(1)}일` : '배부름'}</span></div>
      <div class="bp-row"><span>최근 ${FOOD.varietyDays}일 먹은 것</span><span>${kinds.length ? kinds.map((k) => resName[k]).join('·') : '없음'}${bonus > 0 ? ` · 식단 +${Math.round(bonus * 100)}%` : ''}</span></div>`;
  }

  /** 물통 상태 · 쓰는 우물 · 물 긷는 사람 · 만족도 */
  private waterHtml(h: Household): string {
    const w = this.water;
    if (!w) return '';
    const st = w.status(h);
    const lv = w.level(h), cap = w.capacity(h);
    const well = w.wellFor(h);
    const who = w.fetcherOf(h);
    const sat = this.homes.satisfactionOf(h);
    return `
      <div class="bp-row"><span>물통</span><span class="${st === 'ample' ? '' : 'bp-full'}">${JAR_TEXT[st]} · ${Math.round(lv)} / ${cap}L</span></div>
      <div class="bar"><i style="width:${(lv / cap) * 100}%"></i></div>
      <div class="bp-row"><span>우물</span><span>${well ? (well.plot === h.plot ? '집안 우물' : `공용 우물 · ${Math.round(Math.hypot(well.x - (w.jar(h)?.x ?? well.x), well.z - (w.jar(h)?.z ?? well.z)))}m`) : '<i class="bp-full">근처에 우물이 없음</i>'}${who ? ` · ${who.sex === 'f' ? '여' : '남'}${isChild(who) ? '(아이)' : ''} 물 긷는 중` : ''}</span></div>
      <div class="bp-row"><span>만족도</span><span>${Math.round(sat * 100)}%${w.factor(h) < 0.999 ? ' · 물 부족' : ''}${this.food && this.food.factor(h) < 0.999 ? ' · 배고픔' : ''} <button class="btn small" data-act="emptyJar">디버그: 물통 비우기</button></span></div>`;
  }

  private html(p: PlotState): string {
    const t = plotType(p.type);
    const types = PICKABLE_PLOTS.map((x) => {
      const why = x.id === p.type ? null : this.plots.canBe(p, x.id);
      return `<button class="btn ${x.id === p.type ? 'on' : ''}" data-act="type" data-v="${x.id}" ${why ? `disabled title="${why}"` : ''}>${x.name.replace(/ 부지$/, '')}</button>`;
    }).join('');
    const walls = WALL_ORDER.map((w) => {
      const low = wallRank(w) < wallRank(t.minWall);
      return `<button class="btn ${w === p.wall.type ? 'on' : ''}" data-act="wall" data-v="${w}" ${low ? `disabled title="${t.name} 부지는 ${wallDef(t.minWall).name} 이상"` : ''}>${wallDef(w).name}</button>`;
    }).join('');
    let wallInfo = '';
    if (p.wall.type !== 'none') {
      const prog = this.walls.progress(p);
      const miss = this.walls.stalled(p);
      const done = this.walls.complete(p);
      wallInfo = `
        <div class="bp-row"><span>담장 공사</span><span>${done ? '완공' : `${Math.floor(prog * 100)}%`}</span></div>
        <div class="bar"><i style="width:${prog * 100}%"></i></div>
        ${miss && !done ? `<div class="bp-sub bp-full">멈춤 · ${Object.entries(miss).map(([k, v]) => `${resName[k as ResourceId]} ${Math.ceil(v ?? 0)}`).join(' · ')} 부족</div>` : ''}
        <div class="bp-row"><span>${wallDef(p.wall.type).gate.name}</span><span><button class="btn ${this.gateMode ? 'on' : ''}" data-act="gate">${this.gateMode ? '옮기는 중 · 끝내기' : '문 옮기기'}</button></span></div>
        ${this.gateMode ? '<div class="bp-sub">담장 가까이를 눌러 끌면 문이 따라온다. 옮긴 문은 다시 세운다.</div>' : ''}`;
    }
    const bs = this.plots.buildingsIn(p.id);
    const bRows = bs.map((b) => {
      const def = Registry.building(b.defId);
      const v = def.variants ? ` · ${resolveVariant(def, b.variantId).name}` : '';
      const cap = def.role?.type === 'housing' ? ` · ${this.homes.houseCapacity(b)}명` : '';
      return `<li>${def.name}${v}${cap}<span class="muted"> ${STATUS[b.status]}</span></li>`;
    }).join('') || '<li class="muted">없음</li>';
    let home = '';
    if (t.residential) {
      const h = this.homes.ofPlot(p.id);
      const cap = this.homes.capacity(p);
      const why = this.homes.unlivable(p);
      if (h) {
        const ms = this.homes.members(h).sort((a, b) => (b.age ?? 0) - (a.age ?? 0));
        const rows = ms.map((u) => `<li>${personName(u.id, u.sex, u.surname ?? h.surname, u.given)} · ${u.sex === 'f' ? '여' : '남'} · ${Math.floor(u.age ?? 0)}살 · ${ROLE[u.role] ?? u.role}${isChild(u) && u.role !== 'child' ? ' (아이)' : ''}${u.spouse != null ? ' · 혼인' : ''}${this.personExtra(u)}</li>`).join('');
        home = `
          <div class="bp-head pp-sub"><span class="bp-name">${this.homes.name_(h)}</span><span class="bp-var">${this.homes.className(h)} 가구</span></div>
          ${p.type === 'gentry' ? `<div class="bp-row"><span>정원</span><span>안채 + 사랑채 수용 인원 합 ${cap}명${this.homes.houses(p).some((b) => b.defId === 'sarangchae') ? ' · 사랑채 만족도 보탬' : ' · 사랑채를 지으면 정원·만족도가 오른다'}</span></div>` : ''}
          ${this.landUI ? householdHtml(this.landUI, h) : ''}
          <div class="bp-row"><span>인원</span><span>${h.members.length} / ${cap}${h.camp ? ' · 집을 짓는 동안 천막살이' : ''}${t.temporary ? ' · 움막살이 (초가집이 다 지어지면 옮겨 감)' : ''}</span></div>
          <div class="bp-row"><span>부부</span><span>${h.couples.length}쌍</span></div>
          <div class="bp-row"><span>출산</span><span>${this.homes.birthStatus(h)}</span></div>
          ${this.foodHtml(h)}
          ${this.waterHtml(h)}
          ${this.recordsHtml(h)}
          <ul class="pp-list">${rows}</ul>`;
      } else {
        home = `<div class="bp-row"><span>가구</span><span class="muted">${why ?? '빈 집 · 이주를 기다림'}</span></div>`;
      }
      home += `<div class="bp-row"><span></span><span><button class="btn small" data-act="couple" ${why ? `disabled title="${why}"` : ''}>디버그: 부부 넣기</button></span></div>`;
    }
    const job = this.labor.jobForPlot(p);
    const farm = (job ? laborHtml(this.labor, job, this.pick.picking, '농사 일꾼') : '') + (t.field && this.landUI ? fieldHtml(this.landUI, p) : '');
    // 가구 부지: [정보] [부속 건물] 탭
    const canAddon = !!this.landUI && t.residential && !t.temporary && !!this.homes.ofPlot(p.id);
    const tabs = canAddon ? `<div class="bp-row"><span></span><span class="seg"><button class="btn ${this.tab === 'info' ? 'on' : ''}" data-act="tab" data-v="info">정보</button><button class="btn ${this.tab === 'addon' ? 'on' : ''}" data-act="tab" data-v="addon">부속 건물</button></span></div>` : '';
    if (canAddon && this.tab === 'addon') return `
      <div class="bp-head"><span class="bp-name">${t.name}</span><span class="bp-var">#${p.id} · 부속 건물</span></div>
      ${tabs}
      ${addonTabHtml(this.landUI!, p)}`;
    return `
      <div class="bp-head">
        <span class="bp-name">${t.name}</span><span class="bp-var">#${p.id}${p.auto ? ' · 자동' : ''}${!p.auto && isLegacyShape(p) ? ' · 구형 부지 (모양 고치기 불가)' : ''}</span>
        <span class="bp-status ${this.plots.connected(p) ? 's-complete' : 's-stalled'}">${this.plots.connected(p) ? '길 연결됨' : this.plots.touches(p) ? '길이 물에 끊김' : '길 없음'}</span>
      </div>
      ${tabs}
      <div class="bp-row"><span>넓이</span><span>${Math.round(p.area)}㎡${t.minArea ? ` (최소 ${this.plots.minArea(t.id)}㎡)` : ''}</span></div>
      ${t.temporary ? '' : `<div class="bp-row"><span>종류</span><span class="seg" style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:3px">${types}</span></div>
      <div class="bp-row"><span>담장</span><span class="seg">${walls}</span></div>`}
      ${wallInfo}
      ${farm}
      <div class="bp-row"><span>건물</span><span>${bs.length}채</span></div>
      <ul class="pp-list">${bRows}</ul>
      ${home}
      <div class="bp-row pp-foot"><span></span><span><button class="btn" data-act="del" ${bs.length ? 'disabled title="건물을 먼저 허물어야 함"' : ''}>부지 허물기</button></span></div>`;
  }
}
