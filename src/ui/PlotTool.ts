import * as THREE from 'three';
import { PLOT_RULES, PLOT_TYPES, plotType, type PlotTypeId } from '../data/plots';
import { roadGrade } from '../data/roads';
import { nearestOnPoly } from '../entities/Road';
import type { PlotRenderer } from '../render/PlotRenderer';
import type { P2, PlotState } from '../entities/Plot';
import type { PlotDraft, PlotHandle, PlotShape, PlotSystem } from '../systems/PlotSystem';
import type { RoadNetwork } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/**
 * 부지 그리기 도구.
 * 1) 길 가장자리를 누르고 길을 따라 끌면 정면 폭 (곡선 길도 따라간다)
 * 2) 놓으면 안쪽으로 움직여 깊이를 정하고 클릭해서 확정
 * 자동 분할을 켜면 정면을 분할 폭(휠·막대)마다 여러 부지로 나눈다 (분할선은 길과 직각). Esc 취소.
 * 자유 그리기: 점을 찍어 다각형 — 첫 점 가까이 찍기·Enter·더블클릭으로 닫는다, Backspace 한 점 지우기. 한 변은 길에 닿아야 함.
 */
export class PlotTool {
  type: PlotTypeId | null = null;
  split = false;
  splitWidth = PLOT_RULES.split.width;
  /** 자유 그리기 */
  free = false;
  private pts: P2[] = [];
  private freeShape: PlotShape | null = null;
  private freeWhy = '';
  private phase: 'idle' | 'front' | 'depth' | 'free' = 'idle';
  private edge = 0;
  private s0 = 0;
  private s1 = 0;
  private side = 1;
  private depth = PLOT_RULES.minDepth * 2;
  private hover: { x: number; z: number; hit: { edge: number; s: number; x: number; z: number } | null } | null = null;
  private drafts: PlotDraft[] = [];
  private marker: THREE.Mesh;
  onChange: (type: PlotTypeId | null) => void = () => {};
  onBuilt: (ids: number[]) => void = () => {};
  /** 분할 폭이 바뀜 (막대 갱신) */
  onSplit: (w: number) => void = () => {};

  constructor(private net: RoadNetwork, private plots: PlotSystem, private view: PlotRenderer, private terrain: Terrain, private labels: WorldLabels, scene: THREE.Object3D) {
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.6, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xf3e3a6, transparent: true, opacity: 0.9, depthTest: false }),
    );
    this.marker.renderOrder = 5;
    this.marker.visible = false;
    scene.add(this.marker);
  }

  get active() { return this.type !== null; }

  start(type: PlotTypeId) {
    this.type = type;
    this.phase = 'idle';
    this.pts = [];
    this.onChange(type);
    this.refresh();
  }

  cancel() {
    if (!this.type) return;
    this.type = null;
    this.phase = 'idle';
    this.pts = [];
    this.view.hideDrafts();
    this.view.showHandles([]);
    this.marker.visible = false;
    this.labels.remove('plot');
    this.onChange(null);
  }

  key(e: KeyboardEvent): boolean {
    if (!this.type) return false;
    if (e.code === 'Escape') {
      if (this.phase !== 'idle') { this.phase = 'idle'; this.pts = []; this.view.showHandles([]); this.refresh(); } else this.cancel();
      return true;
    }
    if (this.phase === 'free') {
      if (e.code === 'Enter') { this.closeFree(); return true; }
      if (e.code === 'Backspace') { e.preventDefault(); this.pts.pop(); if (!this.pts.length) { this.phase = 'idle'; this.view.showHandles([]); } this.refresh(); return true; }
    }
    return false;
  }

  setFree(on: boolean) { this.free = on; this.phase = 'idle'; this.pts = []; this.view.showHandles([]); this.refresh(); }

  dblclick() { if (this.phase === 'free') this.closeFree(); }

  private closeFree() {
    if (this.pts.length < 3) { this.flash('점을 3개 이상 찍으세요'); return; }
    const r = this.plots.freeShape(this.pts);
    if (!r.shape) { this.flash(r.reason); return; }
    const ev = this.plots.evaluate(r.shape.poly, this.type!);
    if (!ev.ok) { this.flash(ev.reason); return; }
    const id = this.plots.create(this.type!, r.shape).id;
    this.phase = 'idle';
    this.pts = [];
    this.view.showHandles([]);
    this.onBuilt([id]);
    this.refresh();
  }

  /** 휠: 분할 폭 (자동 분할을 켰을 때) — 처리했으면 true */
  wheel(dy: number): boolean {
    if (!this.type || !this.split || this.phase === 'idle') return false;
    const S = PLOT_RULES.split;
    this.setSplitWidth(this.splitWidth + (dy > 0 ? -S.step : S.step));
    return true;
  }

  setSplitWidth(w: number) {
    const S = PLOT_RULES.split;
    this.splitWidth = Math.max(S.min, Math.min(S.max, w));
    this.onSplit(this.splitWidth);
    this.refresh();
  }

  setSplit(on: boolean) { this.split = on; this.refresh(); }

  move(p: THREE.Vector3 | null) {
    if (!this.type) return;
    if (!p) { this.hover = null; this.refresh(); return; }
    if (this.free) { this.hover = { x: p.x, z: p.z, hit: null }; this.refresh(); return; }
    const near = this.net.nearest(p.x, p.z, PLOT_RULES.pickRoad);
    this.hover = { x: p.x, z: p.z, hit: near ? { edge: near.edge.id, s: near.s, x: near.x, z: near.z } : null };
    const e = this.net.edge(this.edge);
    if (this.phase !== 'idle' && e) {
      const np = nearestOnPoly(e.pts, p.x, p.z);
      // 길 어느 쪽인가: 진행 방향 왼쪽(+n)이면 +1
      const acc = this.net.lengths(e);
      const i = Math.max(1, acc.findIndex((a) => a >= np.s));
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[Math.min(i, e.pts.length - 1)];
      const side = -(bz - az) * (p.x - np.x) + (bx - ax) * (p.z - np.z) >= 0 ? 1 : -1;
      if (this.phase === 'front') { this.s1 = np.s; this.side = side; }
      else {
        this.side = side;
        const off = roadGrade(e.grade).width / 2 + PLOT_RULES.frontGap;
        this.depth = Math.max(PLOT_RULES.minDepth, Math.min(PLOT_RULES.maxDepth, np.d - off));
      }
    }
    this.refresh();
  }

  /** 왼쪽 버튼 누름 — 처리했으면 true */
  press(): boolean {
    if (!this.type) return false;
    if (this.free) {
      const h = this.hover;
      if (!h) return true;
      const f = this.pts[0];
      // 첫 점 가까이 = 닫기 (더블클릭의 두 번째 누름은 같은 자리 → 무시)
      if (f && this.pts.length >= 3 && Math.hypot(h.x - f[0], h.z - f[1]) < PLOT_RULES.freeClose) { this.closeFree(); return true; }
      const l = this.pts[this.pts.length - 1];
      if (l && Math.hypot(h.x - l[0], h.z - l[1]) < 0.3) return true;
      this.pts.push([h.x, h.z]);
      this.phase = 'free';
      this.refresh();
      return true;
    }
    if (this.phase === 'idle') {
      const h = this.hover?.hit;
      if (!h) return true;
      this.edge = h.edge; this.s0 = this.s1 = h.s;
      this.phase = 'front';
      this.refresh();
      return true;
    }
    if (this.phase === 'depth') { this.confirm(); return true; }
    return true;
  }

  release() {
    if (this.phase !== 'front') return;
    if (Math.abs(this.s1 - this.s0) < PLOT_RULES.minFront) {
      this.phase = 'idle';
      this.flash(`정면이 너무 좁음 (${PLOT_RULES.minFront}m 이상 끌기)`);
    } else this.phase = 'depth';
    this.refresh();
  }

  private confirm() {
    if (!this.type) return;
    const drafts = this.current();
    const bad = drafts.find((d) => !d.ok);
    if (!drafts.length || bad) { this.flash(bad?.reason ?? '그릴 수 없음'); return; }
    const ids = drafts.map((d) => this.plots.create(this.type!, d).id);
    this.phase = 'idle';
    this.onBuilt(ids);
    this.refresh();
  }

  private current(): PlotDraft[] {
    if (!this.type || this.phase === 'idle') return [];
    return this.plots.drafts(this.edge, this.s0, this.s1, this.side, this.depth, this.type, this.split ? this.splitWidth : null);
  }

  private flash(msg: string) {
    const h = this.hover;
    if (!h) return;
    this.labels.flash(`<b>${msg}</b>`, 'warn', new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3, h.z), 1.8);
  }

  private refreshFree() {
    const t = plotType(this.type!), h = this.hover;
    const pts = h && this.phase === 'free' ? [...this.pts, [h.x, h.z] as P2] : this.pts;
    this.freeShape = null; this.freeWhy = '';
    let area = 0;
    if (pts.length >= 3) {
      const r = this.plots.freeShape(pts);
      this.freeShape = r.shape; this.freeWhy = r.reason;
      if (r.shape) { const ev = this.plots.evaluate(r.shape.poly, this.type!); area = ev.area; if (!ev.ok) this.freeWhy = ev.reason; }
    }
    const ok = !!this.freeShape && !this.freeWhy;
    this.view.showFree(pts, ok || pts.length < 3, pts.length >= 3);
    if (!h) { this.labels.remove('plot'); return; }
    const pos = new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3.2, h.z);
    const msg = this.phase !== 'free' ? '점을 찍어 그리기 (한 변은 길에 닿게)' : pts.length < 3 ? '점을 더 찍으세요' : this.freeWhy || '첫 점·Enter·더블클릭으로 닫기';
    this.labels.set('plot', `<b>${t.name}${area ? ` ${Math.round(area)}㎡` : ''}</b><span>자유 · ${msg} · Backspace 한 점 지우기 · Esc</span>`, this.freeWhy ? 'ghost bad' : 'ghost', () => pos);
  }

  private refresh() {
    if (!this.type) return;
    if (this.free) { this.marker.visible = false; this.refreshFree(); return; }
    const t = plotType(this.type), h = this.hover;
    const hit = this.phase === 'idle' ? h?.hit : null;
    this.marker.visible = !!hit;
    if (hit) this.marker.position.set(hit.x, this.terrain.heightAt(hit.x, hit.z) + 0.25, hit.z);
    this.drafts = this.current();
    if (this.drafts.length) this.view.showDrafts(this.drafts); else this.view.hideDrafts();
    if (!h) { this.labels.remove('plot'); return; }
    const pos = new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3.2, h.z);
    const splitTxt = this.split ? ` · 분할 ${this.splitWidth}m (휠)` : '';
    if (this.phase === 'idle') {
      this.labels.set('plot', `<b>${t.name}</b><span>${hit ? '눌러서 길을 따라 끌기' : '길 가장자리를 누르세요'} · 최소 ${t.minArea}㎡${splitTxt} · Esc 끝내기</span>`, hit ? 'ghost' : 'ghost bad', () => pos);
      return;
    }
    const area = this.drafts.reduce((s, d) => s + d.area, 0);
    const bad = this.drafts.find((d) => !d.ok);
    const each = this.drafts.length > 1 ? ` · ${this.drafts.length}필지 (${this.drafts.map((d) => Math.round(d.area)).join('/')}㎡)` : '';
    const how = this.phase === 'front' ? '놓으면 깊이 정하기' : '클릭해서 확정';
    this.labels.set('plot', `<b>${t.name} ${Math.round(area)}㎡</b><span>${bad ? bad.reason : how}${each} · 깊이 ${this.depth.toFixed(0)}m${splitTxt} · Esc 취소</span>`, bad ? 'ghost bad' : 'ghost', () => pos);
  }
}

/** 화면 아래 부지 막대 */
export class PlotBar {
  readonly el: HTMLDivElement;
  onPick: (t: PlotTypeId) => void = () => {};
  onSplit: (on: boolean) => void = () => {};
  onWidth: (w: number) => void = () => {};
  onOverlay: (on: boolean) => void = () => {};
  onFree: (on: boolean) => void = () => {};
  private widthIn: HTMLInputElement;
  private widthOut: HTMLElement;

  constructor(root: HTMLElement) {
    const S = PLOT_RULES.split;
    this.el = document.createElement('div');
    this.el.className = 'roadbar plotbar hanji';
    this.el.innerHTML = `<span class="rb-title">부지</span>`
      + PLOT_TYPES.map((t) => `<button class="btn" data-p="${t.id}" title="최소 ${t.minArea}㎡">${t.name.replace(' 부지', '')}</button>`).join('')
      + `<span class="hud-sep"></span><label class="pb-split" title="점을 찍어 자유 모양으로"><input type="checkbox" data-free> 자유</label>`
      + `<label class="pb-split"><input type="checkbox" data-split> 자동 분할</label>`
      + `<input type="range" min="${S.min}" max="${S.max}" step="${S.step}" value="${S.width}" data-width><b data-wv>${S.width}m</b>`
      + `<span class="hud-sep"></span><button class="btn" data-ov title="부지 경계·종류·넓이">오버레이</button>`;
    root.appendChild(this.el);
    this.el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.addEventListener('click', () => this.onPick(b.dataset.p as PlotTypeId)));
    this.el.querySelector<HTMLInputElement>('[data-split]')!.addEventListener('change', (e) => this.onSplit((e.target as HTMLInputElement).checked));
    this.el.querySelector<HTMLInputElement>('[data-free]')!.addEventListener('change', (e) => this.onFree((e.target as HTMLInputElement).checked));
    this.widthIn = this.el.querySelector<HTMLInputElement>('[data-width]')!;
    this.widthOut = this.el.querySelector<HTMLElement>('[data-wv]')!;
    this.widthIn.addEventListener('input', () => this.onWidth(+this.widthIn.value));
    const ov = this.el.querySelector<HTMLButtonElement>('[data-ov]')!;
    ov.addEventListener('click', () => { ov.classList.toggle('on'); this.onOverlay(ov.classList.contains('on')); });
  }

  setActive(t: PlotTypeId | null) {
    this.el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === t));
  }

  setWidth(w: number) { this.widthIn.value = String(w); this.widthOut.textContent = `${w}m`; }
}

/**
 * 부지 고치기: 고른 부지의 꼭짓점·변 가운데 핸들을 끈다.
 * 끄는 동안 바뀐 모양·넓이·판정을 보여 주고, 놓을 때 되면 적용·안 되면 되돌린다.
 */
export class PlotEditor {
  private plot: PlotState | null = null;
  private h: PlotHandle | null = null;
  private shape: PlotShape | null = null;
  private why = '';
  /** 적용됨 (담장 다시 깔기 등) */
  onEdit: (id: number) => void = () => {};

  constructor(private plots: PlotSystem, private view: PlotRenderer, private terrain: Terrain, private labels: WorldLabels) {}

  get dragging() { return !!this.h; }

  /** 누름: 고른 부지의 핸들 가까이면 잡는다 */
  press(id: number | null, x: number, z: number): boolean {
    const p = id ? this.plots.plot(id) : undefined;
    if (!p || p.auto) return false;
    const h = this.plots.handleAt(p, x, z);
    if (!h) return false;
    this.plot = p; this.h = h; this.shape = null; this.why = '';
    return true;
  }

  move(x: number, z: number) {
    const p = this.plot, h = this.h;
    if (!p || !h) return;
    const sh = this.plots.dragged(p, h, x, z);
    const ev = this.plots.evaluateEdit(p, sh);
    this.shape = sh; this.why = ev.ok ? '' : ev.reason;
    this.view.showDrafts([{ poly: sh.poly, ok: ev.ok }]);
    const hs = this.plots.handles(sh);
    this.view.showHandles(hs, hs.find((q) => q.kind === h.kind && q.i === h.i));
    const pos = new THREE.Vector3(x, this.terrain.heightAt(x, z) + 3, z);
    const what = h.kind === 'v' ? '꼭짓점' : '변 휘기';
    this.labels.set('plotedit', `<b>${Math.round(ev.area)}㎡</b><span>${what}${this.why ? ` · ${this.why}` : ''}</span>`, this.why ? 'ghost bad' : 'ghost', () => pos);
  }

  release() {
    const p = this.plot;
    if (!p || !this.h) return;
    const sh = this.shape, why = this.why;
    this.plot = null; this.h = null; this.shape = null;
    this.labels.remove('plotedit');
    this.view.hideDrafts();
    if (sh && !why) { this.plots.setShape(p.id, sh); this.onEdit(p.id); }
    else {
      this.view.select(this.view.selected);
      if (why) {
        const [x, z] = sh?.verts[0] ?? p.verts[0];
        this.labels.flash(`<b>${why}</b>`, 'warn', new THREE.Vector3(x, this.terrain.heightAt(x, z) + 3, z), 1.8);
      }
    }
  }
}
