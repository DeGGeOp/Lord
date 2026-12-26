import { AI_LEVELS, DEFAULT_SETTINGS, type CampaignSettings } from '../data/ai/difficulty';
import { settings } from '../core/Settings';
import { loadSeconds, perfResult, recommend } from '../core/perfProbe';
import { BURDEN, sizeLabel, WORLD_DEFAULT, WORLD_SIZES, worldSize } from '../data/worldSizes';
import { walkText, worldInfo } from '../korea/worldInfo';
import { KOREA_SHAPES, KOREA_VIEW } from '../data/koreaMap';
import { REGIONS, type RegionDef } from '../data/regions';

export interface RegionSelectHooks {
  onBack(): void;
  onStart(region: string, seed: number, settings: CampaignSettings): void;
}

/** 이름표를 섬 옆으로 비킨다 (섬이 작아 가리지 않게) */
const LABEL_SHIFT: Record<string, [number, number]> = { jeju: [58, -6] };
const SVG = 'http://www.w3.org/2000/svg';

/**
 * 새 게임 — 지역 선택: 왼쪽 절반 옛 지도(아홉 지역), 오른쪽 절반 설명 패널, 아래 [돌아가기] [시작].
 * 마우스를 올리면 밝아지고 테두리가 굵어지며, 고르면 진한 색으로 강조된다. 고르기 전에는 [시작]이 막혀 있다.
 */
export class RegionSelect {
  readonly el: HTMLElement;
  private chosen: string | null = null;
  private paths = new Map<string, SVGPathElement>();
  private tags = new Map<string, SVGGElement>();
  private startBtn: HTMLButtonElement;
  private info: HTMLElement;
  private mapSel: HTMLSelectElement;
  private sizeSel: HTMLSelectElement;
  private worldEl: HTMLElement;

  constructor(private hooks: RegionSelectHooks) {
    const el = document.createElement('div');
    el.className = 'region-screen';
    el.innerHTML = `
      <div class="region-sheet hanji">
        <div class="region-map"></div>
        <div class="region-info"></div>
        <div class="region-opts">
          <label>AI 세력 <select data-k="aiCount">${Array.from({ length: AI_LEVELS.aiCount.max - AI_LEVELS.aiCount.min + 1 }, (_, i) => AI_LEVELS.aiCount.min + i).map((n) => `<option value="${n}"${n === DEFAULT_SETTINGS.aiCount ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>난이도 <select data-k="difficulty">${Object.entries(AI_LEVELS.difficulty).map(([k, v]) => `<option value="${k}"${k === DEFAULT_SETTINGS.difficulty ? ' selected' : ''}>${v.name}</option>`).join('')}</select></label>
          <label>공격성 <select data-k="aggression">${Object.entries(AI_LEVELS.aggression).map(([k, v]) => `<option value="${k}"${k === DEFAULT_SETTINGS.aggression ? ' selected' : ''}>${v.name}</option>`).join('')}</select></label>
          <label>유예 <select data-k="graceDays"><option value="0">없음</option><option value="60">반 년</option><option value="120" selected>1년</option><option value="240">2년</option></select></label>
          <label class="chk"><input type="checkbox" data-k="bandits" checked> 도적</label>
          <label class="chk"><input type="checkbox" data-k="waegu" checked> 왜구</label>
          <label>지도 <select class="world-map"><option value="region">지역별 지도</option><option value="korea">한반도 한 장 (시험)</option></select></label>
          <label>지도 크기 <select class="world-size" disabled>${WORLD_SIZES.map((s) => `<option value="${s.id}"${s.id === WORLD_DEFAULT ? ' selected' : ''}>${sizeLabel(s)}</option>`).join('')}</select></label>
          <div class="world-info"></div>
        </div>
        <div class="region-bar">
          <label class="region-seed">시드 <input type="text" inputmode="numeric" maxlength="9"><button class="dlg-btn small region-reroll" title="무작위로 다시 뽑기">다시 뽑기</button></label>
          <span class="bar-gap"></span>
          <button class="dlg-btn region-back">돌아가기</button>
          <button class="dlg-btn primary region-start" disabled>시작</button>
        </div>
      </div>`;
    this.info = el.querySelector('.region-info') as HTMLElement;
    this.startBtn = el.querySelector('.region-start') as HTMLButtonElement;
    (el.querySelector('.region-back') as HTMLElement).addEventListener('click', () => this.hooks.onBack());
    // 시드: 같은 지역이라도 시드마다 땅이 다르다. 직접 넣거나 다시 뽑는다 (숫자만)
    const seedIn = el.querySelector('.region-seed input') as HTMLInputElement;
    const roll = () => { seedIn.value = String(1 + Math.floor(Math.random() * 999999998)); };
    roll();
    seedIn.addEventListener('input', () => { seedIn.value = seedIn.value.replace(/[^0-9]/g, ''); });
    (el.querySelector('.region-reroll') as HTMLElement).addEventListener('click', (e) => { e.preventDefault(); roll(); });
    this.startBtn.addEventListener('click', () => {
      if (!this.chosen) return;
      const seed = Number(seedIn.value) || 1;
      const set: CampaignSettings = { ...DEFAULT_SETTINGS };
      el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.region-opts [data-k]').forEach((q) => {
        const k = q.dataset.k as keyof CampaignSettings;
        const v = q instanceof HTMLInputElement && q.type === 'checkbox' ? q.checked : k === 'aiCount' || k === 'graceDays' ? Number(q.value) : q.value;
        (set as unknown as Record<string, unknown>)[k] = v;
      });
      if (this.korea) set.world = this.sizeSel.value;
      set.tune = settings.worldTune;
      this.hooks.onStart(this.chosen, seed, set);
    });
    this.mapSel = el.querySelector('.world-map') as HTMLSelectElement;
    this.sizeSel = el.querySelector('.world-size') as HTMLSelectElement;
    this.worldEl = el.querySelector('.world-info') as HTMLElement;
    this.mapSel.addEventListener('change', () => this.showWorld());
    this.sizeSel.addEventListener('change', () => this.showWorld());
    this.showWorld();
    (el.querySelector('.region-map') as HTMLElement).appendChild(this.buildMap());
    this.showInfo(null);
    document.body.appendChild(el);
    this.el = el;
  }

  private buildMap(): SVGSVGElement {
    const pad = 24;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `${-pad} ${-pad} ${KOREA_VIEW.w + pad * 2} ${KOREA_VIEW.h + pad * 2}`);
    svg.classList.add('korea');
    const land = document.createElementNS(SVG, 'g');
    const labels = document.createElementNS(SVG, 'g');
    labels.setAttribute('class', 'korea-labels');
    for (const r of REGIONS) {
      const sh = KOREA_SHAPES[r.id];
      if (!sh) continue;
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', sh.d);
      p.setAttribute('class', 'korea-region');
      p.style.setProperty('--fill', r.mapColor);
      p.addEventListener('mouseenter', () => this.hover(r.id, true));
      p.addEventListener('mouseleave', () => this.hover(r.id, false));
      p.addEventListener('click', () => this.pick(r.id));
      land.appendChild(p);
      this.paths.set(r.id, p);
      // 이름표가 지역 위를 덮으므로 이름표를 눌러도 그 지역을 고른다 (전에는 클릭을 삼켰다)
      const tag = this.tag(r, sh.label);
      tag.style.cursor = 'pointer';
      tag.addEventListener('mouseenter', () => this.hover(r.id, true));
      tag.addEventListener('mouseleave', () => this.hover(r.id, false));
      tag.addEventListener('click', () => this.pick(r.id));
      labels.appendChild(tag);
    }
    svg.append(land, labels);
    return svg;
  }

  /** 세로쓰기 이름표: 테두리 있는 작은 한지 쪽지 안에 글자를 위에서 아래로 */
  private tag(r: RegionDef, at: [number, number]): SVGGElement {
    const [sx, sy] = LABEL_SHIFT[r.id] ?? [0, 0];
    const chars = [...r.name];
    const fs = 30, w = 42, h = chars.length * (fs + 4) + 14;
    const g = document.createElementNS(SVG, 'g');
    g.setAttribute('class', 'korea-tag');
    g.setAttribute('transform', `translate(${at[0] + sx - w / 2} ${at[1] + sy - h / 2})`);
    const rect = document.createElementNS(SVG, 'rect');
    rect.setAttribute('width', String(w)); rect.setAttribute('height', String(h)); rect.setAttribute('rx', '4');
    g.appendChild(rect);
    chars.forEach((c, i) => {
      const t = document.createElementNS(SVG, 'text');
      t.setAttribute('x', String(w / 2));
      t.setAttribute('y', String(9 + (i + 1) * (fs + 4) - 7));
      t.textContent = c;
      g.appendChild(t);
    });
    g.addEventListener('mouseenter', () => this.hover(r.id, true));
    g.addEventListener('mouseleave', () => this.hover(r.id, false));
    g.addEventListener('click', () => this.pick(r.id));
    this.tags.set(r.id, g);
    return g;
  }

  private hover(id: string, on: boolean) {
    this.paths.get(id)?.classList.toggle('hover', on);
    // 굵어진 테두리가 이웃에 가리지 않게 맨 위로
    const p = this.paths.get(id);
    if (on && p?.parentNode) p.parentNode.appendChild(p);
    if (!on && this.chosen && this.paths.get(this.chosen)?.parentNode) this.paths.get(this.chosen)!.parentNode!.appendChild(this.paths.get(this.chosen)!);
  }

  pick(id: string) {
    this.chosen = id;
    for (const [k, p] of this.paths) p.classList.toggle('chosen', k === id);
    for (const [k, g] of this.tags) g.classList.toggle('chosen', k === id);
    const p = this.paths.get(id);
    if (p?.parentNode) p.parentNode.appendChild(p);
    this.startBtn.disabled = false;
    this.showWorld();
    this.showInfo(REGIONS.find((r) => r.id === id) ?? null);
  }

  private get korea() { return this.mapSel.value === 'korea'; }
  /** 지도 크기 옆 정보: 길이·넓이·이웃까지 걷는 시간·불러오기·부담. 한반도 지도를 고를 때만 (성능도 그때 한 번 잰다) */
  private showWorld() {
    const on = this.korea;
    this.sizeSel.disabled = !on;
    this.startBtn.textContent = '시작';
    if (!on) { this.worldEl.innerHTML = '<span class="note">지도 크기는 한반도 한 장 지도에만 적용됩니다</span>'; return; }
    const p = perfResult(), best = recommend(p), s = worldSize(this.sizeSel.value), i = worldInfo(s, this.chosen);
    for (const o of this.sizeSel.options) { const w = worldSize(o.value); o.textContent = sizeLabel(w) + (w.id === best.id ? ' · 추천' : ''); }
    const name = REGIONS.find((r) => r.id === this.chosen)?.name;
    this.worldEl.innerHTML = `
      <div><b>${sizeLabel(s)}</b>${s.id === best.id ? '<i class="rec">추천</i>' : ''} ${s.desc}</div>
      <div>남북 ${i.ns.toFixed(1)}km · 동서 ${i.ew.toFixed(1)}km · 땅 ${i.land.toFixed(0)}km²${name ? ` · ${name} ${i.region.toFixed(1)}km²` : ''}</div>
      <div>${name ? `걸어서: ${i.walks.map((w) => `${w.name} ${walkText(w.days)}${w.sea ? '(뱃길)' : ''}`).join(' · ')}` : '지역을 고르면 이웃 지역까지 걷는 시간을 보여줍니다'}</div>
      <div>첫 불러오기 약 ${loadSeconds(s, p)}초 · 성능 부담 <b class="burden b${s.burden}">${BURDEN[s.burden]}</b></div>
      ${s.warn ? `<div class="warn">${s.warn}</div>` : ''}
      <div class="note">시험판: 고른 지역의 고을을 한반도 지도 위에서 꾸립니다. <a href="?korea=${s.den}${this.chosen ? `&region=${this.chosen}` : ''}">땅만 둘러보기</a></div>`;
  }

  private showInfo(r: RegionDef | null) {
    if (!r) { this.info.innerHTML = '<p class="region-hint">지도에서 지역을 고르세요</p>'; return; }
    const list = (title: string, xs: string[]) => (xs.length ? `<h3>${title}</h3><ul>${xs.map((x) => `<li>${x}</li>`).join('')}</ul>` : '');
    this.info.innerHTML = `<h2 class="region-name">${r.name}</h2><p class="region-desc">${r.description}</p>${list('장점', r.pros)}${list('단점', r.cons)}`;
  }

  get selected() { return this.chosen; }
  hide() { this.el.classList.add('gone'); }
  show() { this.el.classList.remove('gone'); }
}
