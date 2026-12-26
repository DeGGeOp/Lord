import * as THREE from 'three';
import type { P2 } from '../core/geom';
import { EARTH_RULES as R } from '../data/earthworks';
import type { EarthworkRenderer } from '../render/EarthworkRenderer';
import { EarthworkSystem, type EarthPlan } from '../systems/EarthworkSystem';
import type { FactionController } from '../systems/FactionController';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

export type EarthMode = 'terrace' | 'grade' | 'demolish';

/**
 * 축대·땅 깎기 도구: 산 아래쪽 줄(두 점) → 산 쪽으로 깊이 → 클릭하면 공사.
 * 휠 = 터 높이 올리고 내리기, 우클릭·Backspace = 한 점 취소, Esc = 끄기.
 */
export class EarthTool {
  mode: EarthMode | null = null;
  private pts: P2[] = [];
  private hover: P2 | null = null;
  private lift = 0;
  last: EarthPlan | null = null;
  onChange: (m: EarthMode | null) => void = () => {};

  constructor(private sys: EarthworkSystem, private view: EarthworkRenderer, private faction: FactionController, private terrain: Terrain, private labels: WorldLabels) {}

  get active() { return this.mode !== null; }
  start(m: EarthMode) { this.mode = m; this.pts = []; this.lift = 0; this.onChange(m); this.refresh(); }
  cancel() {
    if (!this.mode) return;
    this.mode = null; this.pts = []; this.last = null;
    this.view.hidePlan(); this.labels.remove('earth');
    this.onChange(null);
  }
  key(e: KeyboardEvent): boolean {
    if (!this.mode) return false;
    if (e.code === 'Escape') { if (this.pts.length) { this.pts = []; this.lift = 0; this.refresh(); } else this.cancel(); return true; }
    if (e.code === 'Backspace') { this.undo(); return true; }
    return false;
  }
  undo() { if (!this.mode || !this.pts.length) return false; this.pts.pop(); this.lift = 0; this.refresh(); return true; }
  wheel(dy: number): boolean {
    if (!this.mode || this.pts.length < 2) return false;
    this.lift += dy > 0 ? -R.step : R.step;
    this.refresh();
    return true;
  }
  move(p: THREE.Vector3 | null) { if (!this.mode) return; this.hover = p ? [p.x, p.z] : null; this.refresh(); }

  click() {
    const h = this.hover;
    if (!this.mode || !h) return;
    if (this.mode === 'demolish') {
      const w = this.sys.at(h[0], h[1]);
      const why = w ? this.faction.demolishEarth(w.id) : '축대나 깎은 터를 클릭';
      this.flash(why ?? '허물었습니다', why ? 'warn' : 'info');
      this.refresh();
      return;
    }
    if (this.pts.length < 2) {
      const l = this.pts[0];
      if (l && Math.hypot(l[0] - h[0], l[1] - h[1]) < R[this.mode].minSide) { this.flash(`${R[this.mode].minSide}m보다 길게`); return; }
      this.pts.push(h); this.refresh(); return;
    }
    const p = this.last;
    if (!p) return;
    if (!p.ok) { this.flash(p.reason); return; }
    const why = this.faction.buildEarth(p);
    if (why) { this.flash(why); return; }
    this.pts = []; this.lift = 0; this.last = null;
    this.refresh();
  }

  private flash(msg: string, kind: 'warn' | 'info' = 'warn') {
    const h = this.hover;
    if (h) this.labels.flash(`<b>${msg}</b>`, kind, new THREE.Vector3(h[0], this.terrain.heightAt(h[0], h[1]) + 4, h[1]), 1.8);
  }

  private refresh() {
    const m = this.mode, h = this.hover;
    if (!m) return;
    this.last = null;
    if (!h) { this.view.hidePlan(); this.labels.remove('earth'); return; }
    const y = (x: number, z: number) => this.terrain.heightAt(x, z);
    const pos = new THREE.Vector3(h[0], y(h[0], h[1]) + 4.5, h[1]), say = (html: string, ok = true) => this.labels.set('earth', html, ok ? 'ghost' : 'ghost bad', () => pos);
    if (m === 'demolish') {
      const w = this.sys.at(h[0], h[1]);
      if (w) this.view.showPlan(w, false, [], y); else this.view.hidePlan();
      say(`<b>허물기</b><span>${w ? `${R[w.kind].name} — 클릭하면 허물고 돌 절반을 되찾는다` : '축대나 깎은 터를 클릭'} · Esc</span>`);
      return;
    }
    const K = R[m];
    if (this.pts.length < 2) {
      const a = this.pts[0];
      if (a) this.view.showPlan({ kind: m, benches: [], walls: [], face: 0, high: 0, cut: 0, fill: 0, deep: 0, area: 0 }, true, [a, h], y); else this.view.hidePlan();
      say(`<b>${K.name}</b><span>${a ? `${Math.hypot(h[0] - a[0], h[1] - a[1]).toFixed(1)}m · 줄 끝을 클릭` : m === 'terrace' ? '산 아래쪽에 돌벽을 쌓을 줄의 첫 점을 클릭' : '고를 터의 아래쪽 줄 첫 점을 클릭'} · Esc</span>`);
      return;
    }
    const poly = EarthworkSystem.rect(this.pts[0], this.pts[1], h), p = this.sys.plan(m, poly, this.lift);
    this.last = p;
    this.view.showPlan(p, p.ok, poly, y);
    const earth = p.clay > 0 ? `흙 ${p.clay} 남음` : p.clay < 0 ? `흙 ${-p.clay} 모자람` : '흙이 꼭 맞음';
    const info = p.benches.length ? `<span>${Math.round(p.area)}㎡ · ${m === 'terrace' ? `벽 높이 ${p.high.toFixed(1)}m · 석재 ${p.stone} · ` : ''}가장 깊이 ${p.deep.toFixed(1)}m 깎음 · ${earth} · 약 ${Math.max(0.1, p.days).toFixed(1)}일${p.stair ? ' · 돌계단' : ''}</span>` : '';
    say(`<b>${K.name}${this.lift ? ` (높이 ${this.lift > 0 ? '+' : ''}${this.lift.toFixed(2)}m)` : ''}</b>${info}<span>${p.ok ? '클릭하면 공사 시작' : p.reason} · 휠 높이 · 우클릭 한 점 취소 · Esc</span>`, p.ok);
  }
}

/** 화면 아래 '비탈' 도구 막대 */
export class EarthBar {
  readonly el: HTMLDivElement;
  onPick: (m: EarthMode) => void = () => {};
  constructor(bars: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'roadbar earthbar hanji';
    const tip: Record<EarthMode, string> = {
      terrace: `비탈 아래에 돌벽을 쌓고 뒤를 채워 평평한 터를 만든다 (높이 ${R.terrace.maxWall}m까지)`,
      grade: '높은 곳을 깎아 낮은 곳을 메운다 — 돌이 들지 않는다. 남는 흙은 창고로',
      demolish: '축대나 깎은 터를 되돌린다',
    };
    this.el.innerHTML = '<span class="rb-title">비탈</span>' + (['terrace', 'grade', 'demolish'] as EarthMode[]).map((m) => `<button class="btn" data-m="${m}" title="${tip[m]}">${m === 'demolish' ? '되돌리기' : R[m].name}</button>`).join('');
    bars.appendChild(this.el);
    this.el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-m]'); if (b) this.onPick(b.dataset.m as EarthMode); });
  }
  setActive(m: EarthMode | null) { this.el.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === m)); }
}
