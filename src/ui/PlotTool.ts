import * as THREE from 'three';
import { PLOT_RULES, PLOT_TYPES, plotType, type PlotTypeId } from '../data/plots';
import { roadGrade } from '../data/roads';
import { nearestOnPoly } from '../entities/Road';
import type { PlotRenderer } from '../render/PlotRenderer';
import type { PlotDraft, PlotSystem } from '../systems/PlotSystem';
import type { RoadNetwork } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/**
 * 부지 그리기 도구.
 * 1) 길 가장자리를 누르고 길을 따라 끌면 정면 폭 (곡선 길도 따라간다)
 * 2) 놓으면 안쪽으로 움직여 깊이를 정하고 클릭해서 확정
 * 자동 분할을 켜면 정면을 분할 폭(휠·막대)마다 여러 부지로 나눈다. Esc 취소.
 */
export class PlotTool {
  type: PlotTypeId | null = null;
  split = false;
  splitWidth = PLOT_RULES.split.width;
  private phase: 'idle' | 'front' | 'depth' = 'idle';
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
    this.onChange(type);
    this.refresh();
  }

  cancel() {
    if (!this.type) return;
    this.type = null;
    this.phase = 'idle';
    this.view.hideDrafts();
    this.marker.visible = false;
    this.labels.remove('plot');
    this.onChange(null);
  }

  key(e: KeyboardEvent): boolean {
    if (!this.type) return false;
    if (e.code === 'Escape') {
      if (this.phase !== 'idle') { this.phase = 'idle'; this.refresh(); } else this.cancel();
      return true;
    }
    return false;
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

  private refresh() {
    if (!this.type) return;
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
  private widthIn: HTMLInputElement;
  private widthOut: HTMLElement;

  constructor(root: HTMLElement) {
    const S = PLOT_RULES.split;
    this.el = document.createElement('div');
    this.el.className = 'roadbar plotbar hanji';
    this.el.innerHTML = `<span class="rb-title">부지</span>`
      + PLOT_TYPES.map((t) => `<button class="btn" data-p="${t.id}" title="최소 ${t.minArea}㎡">${t.name.replace(' 부지', '')}</button>`).join('')
      + `<span class="hud-sep"></span><label class="pb-split"><input type="checkbox" data-split> 자동 분할</label>`
      + `<input type="range" min="${S.min}" max="${S.max}" step="${S.step}" value="${S.width}" data-width><b data-wv>${S.width}m</b>`
      + `<span class="hud-sep"></span><button class="btn" data-ov title="부지 경계·종류·넓이">오버레이</button>`;
    root.appendChild(this.el);
    this.el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.addEventListener('click', () => this.onPick(b.dataset.p as PlotTypeId)));
    this.el.querySelector<HTMLInputElement>('[data-split]')!.addEventListener('change', (e) => this.onSplit((e.target as HTMLInputElement).checked));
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
