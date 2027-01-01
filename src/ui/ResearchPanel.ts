import { CATEGORIES, ERAS, type TreeId } from '../data/research/types';
import { isShown, setShown } from './visibility';
import { effectLive, TREES, TREE_NAME, type ResearchSystem } from '../systems/ResearchSystem';

const COL = 196, ROW = 92, CARD_W = 172, CARD_H = 78, ERA_GAP = 44, TOP = 34;

/**
 * 발전표 화면: [기술][제도] 탭 · 나눔 비율 막대 · 하루 학식. 시대(초기→중기→후기)를 왼쪽에서 오른쪽으로 펼친 나무.
 * 카드: 이름 · 분류 아이콘 · 비용 · 한 줄 효과. 상태: 마침(먹 테두리 + 붉은 인장) · 연구 중(진행 막대) · 할 수 있음(밝게) · 잠김(흐리게) · 준비 중(빗금 + 글).
 * 클릭 = 고르기 · 올리면 효과·선행·예상 날수 · 휠 확대 · 끌어서 옮기기.
 */
export class ResearchPanel {
  readonly el: HTMLDivElement;
  private view: HTMLDivElement;
  private inner: HTMLDivElement;
  private tip: HTMLDivElement;
  private tab: TreeId = 'tech';
  private zoom = 1;
  /** 창과 글자 크기 배율 (ui/frame) */
  private get ui() { return Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1; }
  private pan = { x: 20, y: 10 };
  private drag: { x: number; y: number; px: number; py: number; moved: boolean } | null = null;
  private acc = 1;
  private hover: string | null = null;
  private lastHtml = '';
  onClose: () => void = () => {};

  constructor(root: HTMLElement, private rs: ResearchSystem) {
    this.el = document.createElement('div');
    this.el.className = 'rpanel hanji hidden';
    this.el.innerHTML = `
      <div class="rp-head">
        <span class="rp-title">발전표</span>
        <span class="rp-tabs"><button class="btn on" data-tab="tech">기술</button><button class="btn" data-tab="civic">제도</button></span>
        <span class="rp-split"><span data-st>기술 50%</span><input type="range" min="0" max="100" step="5" value="50" data-split><span data-sc>제도 50%</span></span>
        <span class="rp-know" data-know></span>
        <span class="close" title="닫기 (Esc · T)">✕</span>
      </div>
      <div class="rp-view"><div class="rp-inner"></div></div>
      <div class="rp-foot">클릭: 연구 고르기 · 휠: 확대 · 끌기: 옮기기 · 나무마다 하나씩 연구하고, 하루 학식은 막대 비율로 나눈다</div>`;
    this.view = this.el.querySelector('.rp-view')!;
    this.inner = this.el.querySelector('.rp-inner')!;
    this.tip = document.createElement('div');
    this.tip.className = 'rp-tip hanji';
    this.tip.style.display = 'none';
    this.el.appendChild(this.tip);
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose());
    this.el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      this.tab = b.dataset.tab as TreeId;
      this.el.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
      this.pan = { x: 20, y: 10 };
      this.render(true);
    }));
    const sl = this.el.querySelector<HTMLInputElement>('[data-split]')!;
    sl.addEventListener('input', () => { this.rs.r.split = Number(sl.value) / 100; this.render(true); });
    this.view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.view.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const z0 = this.zoom, z1 = Math.max(0.45, Math.min(1.7, z0 * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      this.pan.x = mx - ((mx - this.pan.x) * z1) / z0;
      this.pan.y = my - ((my - this.pan.y) * z1) / z0;
      this.zoom = z1;
      this.applyT();
    }, { passive: false });
    this.view.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, y: e.clientY, px: this.pan.x, py: this.pan.y, moved: false }; });
    window.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      if (Math.hypot(dx, dy) > 4) this.drag.moved = true;
      if (this.drag.moved) { this.pan.x = this.drag.px + dx; this.pan.y = this.drag.py + dy; this.applyT(); }
    });
    window.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      if (!d || d.moved) return;
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (card && this.el.contains(card)) { this.rs.select(card.dataset.id!); this.render(true); }
    });
    this.inner.addEventListener('pointerover', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      this.hover = card?.dataset.id ?? null;
      this.showTip(e);
    });
    this.inner.addEventListener('pointermove', (e) => this.placeTip(e));
    this.inner.addEventListener('pointerleave', () => { this.hover = null; this.tip.style.display = 'none'; });
    root.appendChild(this.el);
  }

  get open() { return isShown(this.el); }
  toggle(on = !this.open) { setShown(this.el, on); if (on) this.render(true); }

  private applyT() { this.inner.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom * this.ui})`; }

  /** 칸 배치: 시대 → 시대 안 깊이(선행 단계) → 분류별 줄 */
  private layout(tree: TreeId) {
    const items = TREES[tree];
    const byId = new Map(items.map((i) => [i.id, i]));
    const depth = new Map<string, number>();
    const dOf = (id: string): number => {
      if (depth.has(id)) return depth.get(id)!;
      const it = byId.get(id)!;
      const reqs = (it.requires ?? []).map((r) => byId.get(r)).filter((r) => r && r.era === it.era);
      const d = reqs.length ? 1 + Math.max(...reqs.map((r) => dOf(r!.id))) : 0;
      depth.set(id, d);
      return d;
    };
    items.forEach((i) => dOf(i.id));
    const eraX: Record<string, number> = {};
    const eraW: Record<string, number> = {};
    let x = 0;
    for (const e of ERAS) {
      const md = Math.max(0, ...items.filter((i) => i.era === e.id).map((i) => depth.get(i.id)!));
      eraX[e.id] = x; eraW[e.id] = (md + 1) * COL;
      x += eraW[e.id] + ERA_GAP;
    }
    const cats = [...new Set(items.map((i) => i.category))];
    const pos = new Map<string, { x: number; y: number }>();
    let y = TOP;
    const bands: { cat: string; y: number; h: number }[] = [];
    for (const c of cats) {
      const cell = new Map<string, number>();
      let rows = 1;
      for (const it of items.filter((i) => i.category === c)) {
        const k = `${it.era}:${depth.get(it.id)}`;
        const n = cell.get(k) ?? 0;
        cell.set(k, n + 1);
        rows = Math.max(rows, n + 1);
        pos.set(it.id, { x: eraX[it.era] + depth.get(it.id)! * COL, y: y + n * ROW });
      }
      bands.push({ cat: c, y, h: rows * ROW });
      y += rows * ROW + 10;
    }
    return { items, pos, eraX, eraW, width: x, height: y, bands };
  }

  update(dt: number) {
    if (!this.open) return;
    this.acc += dt;
    if (this.acc < 0.4) return;
    this.render(false);
  }

  private render(force: boolean) {
    this.acc = 0;
    const rs = this.rs, R = rs.r, tree = this.tab;
    const daily = rs.daily();
    const sl = this.el.querySelector<HTMLInputElement>('[data-split]')!;
    if (document.activeElement !== sl) sl.value = String(Math.round(R.split * 100));
    this.el.querySelector('[data-st]')!.textContent = `기술 ${Math.round(R.split * 100)}%`;
    this.el.querySelector('[data-sc]')!.textContent = `제도 ${Math.round((1 - R.split) * 100)}%`;
    const curName = (t: TreeId) => R.cur[t] ? rs.item(R.cur[t]!)!.name : '없음';
    this.el.querySelector('[data-know]')!.innerHTML = `하루 학식 <b>+${daily.toFixed(1)}</b> · 쌓인 학식 ${Math.floor(R.pool)}<br><span class="muted">연구 중: 기술 ${curName('tech')} · 제도 ${curName('civic')}</span>`;
    const L = this.layout(tree);
    const lines: string[] = [];
    for (const it of L.items) {
      const b = L.pos.get(it.id)!;
      for (const q of it.requires ?? []) {
        const a = L.pos.get(q);
        if (!a) continue;
        const x0 = a.x + CARD_W, y0 = a.y + CARD_H / 2, x1 = b.x, y1 = b.y + CARD_H / 2;
        const mx = (x0 + x1) / 2;
        const done = R.done.includes(q);
        const d = `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1 - 4},${y1}`;
        lines.push(`<path d="${d}" class="rl ${done ? 'on' : ''}"/><path d="${d}" class="rl2 ${done ? 'on' : ''}"/>`);
      }
    }
    const eraHead = ERAS.map((e) => {
      const open = rs.eraOpen(tree, e.id), n = rs.eraNeed(tree, e.id);
      return `<div class="rp-era ${open ? '' : 'shut'}" style="left:${L.eraX[e.id]}px;width:${L.eraW[e.id] - 20}px">${e.name}${open || e.id === 'early' ? '' : ` <span>(앞 시대 ${n.have}/${n.need})</span>`}</div>`;
    }).join('');
    const bands = L.bands.map((b) => `<div class="rp-band" style="top:${b.y - 4}px;height:${b.h}px;width:${L.width}px"><span>${CATEGORIES[b.cat]?.name ?? b.cat}</span></div>`).join('');
    const cards = L.items.map((it) => {
      const p = L.pos.get(it.id)!;
      const st = rs.status(it.id);
      const cat = CATEGORIES[it.category];
      const cost = rs.cost(it.id), prog = R.prog[it.id] ?? 0;
      const eff = it.effects.map((e) => e.text).join(' · ');
      return `<div class="rp-card s-${st}" data-id="${it.id}" style="left:${p.x}px;top:${p.y}px">
        <span class="rp-ic" style="background:${cat?.color ?? '#555'}">${cat?.icon ?? ''}</span>
        <b>${it.name}</b><span class="rp-cost">${st === 'done' ? '' : cost}</span>
        <span class="rp-eff">${eff}</span>
        ${st === 'active' || (prog > 0 && st !== 'done') ? `<span class="rp-bar"><i style="width:${Math.min(100, (prog / cost) * 100)}%"></i></span>` : ''}
        ${st === 'done' ? '<span class="rp-seal">완</span>' : ''}
        ${st === 'pending' ? '<span class="rp-pend">준비 중</span>' : ''}
      </div>`;
    }).join('');
    const html = `${eraHead}${bands}<svg class="rp-lines" width="${L.width}" height="${L.height}">${lines.join('')}</svg>${cards}`;
    if (force || html !== this.lastHtml) { this.inner.innerHTML = html; this.lastHtml = html; this.inner.style.width = `${L.width}px`; this.inner.style.height = `${L.height}px`; }
    this.applyT();
    if (this.hover) this.fillTip();
  }

  private showTip(e: PointerEvent) {
    if (!this.hover) { this.tip.style.display = 'none'; return; }
    this.fillTip();
    this.tip.style.display = 'block';
    this.placeTip(e);
  }
  private placeTip(e: PointerEvent) {
    if (this.tip.style.display === 'none') return;
    const r = this.el.getBoundingClientRect(), k = this.ui;
    this.tip.style.left = `${Math.min(r.width - 280 * k, e.clientX - r.left + 16) / k}px`;
    this.tip.style.top = `${Math.min(r.height - 160 * k, e.clientY - r.top + 12) / k}px`;
  }
  private fillTip() {
    const rs = this.rs, id = this.hover!;
    const it = rs.item(id);
    if (!it) return;
    const st = rs.status(id);
    const eta = rs.etaDays(id);
    const req = (it.requires ?? []).map((q) => `${rs.r.done.includes(q) ? '✓' : '·'} ${rs.item(q)?.name ?? q}`).join('<br>') || '없음';
    const eff = it.effects.map((e) => `${e.text}${effectLive(e) ? '' : ' <i class="muted">(준비 중)</i>'}`).join('<br>');
    const stName = { done: '마침', active: '연구 중', available: '연구할 수 있음', locked: '잠김', pending: '준비 중 — 아직 게임에 없는 건물·규칙' }[st];
    this.tip.innerHTML = `<b>${it.name}</b> <span class="muted">${CATEGORIES[it.category]?.name ?? ''} · ${ERAS.find((e) => e.id === it.era)!.name} · ${TREE_NAME[rs.treeOf(id)!]}</span>
      <div class="muted">${it.desc}</div>
      <div><b>효과</b><br>${eff}</div>
      <div><b>먼저 마칠 것</b><br>${req}</div>
      <div>비용 ${rs.cost(id)} · ${stName}${st !== 'done' && st !== 'pending' ? ` · 예상 ${isFinite(eta) ? `${Math.ceil(eta)}일` : '학식 없음'}` : ''}</div>`;
  }
}
