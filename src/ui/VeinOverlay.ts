import * as THREE from 'three';
import { pointInPoly } from '../core/geom';
import { ORES, VEIN, veinBand } from '../data/ores';
import type { VeinState } from '../entities/Vein';
import { PolyOverlay, type OverlayShape } from '../render/PolyOverlay';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/**
 * 광맥 오버레이: '광맥' 단추로 켠다 (광산 고스트를 띄우면 저절로 켜진다).
 * 광맥 영역을 종류별 색으로 칠하고 (고갈 = 회색), 영역 위에 종류 아이콘 · 대략 매장량(풍부/보통/적음/고갈),
 * 마우스를 올리면 남은 양 숫자와 광산 수.
 */
export class VeinOverlay {
  readonly group = new THREE.Group();
  private view: PolyOverlay;
  on = false;
  private tip: HTMLDivElement;
  private hover: VeinState | null = null;
  private t = 0;
  private shown = new Set<string>();
  /** 이 광맥에 선 광산 수 (main이 채운다) */
  minesOn: (v: VeinState) => number = () => 0;

  constructor(private terrain: Terrain, private veins: () => VeinState[], private labels: WorldLabels, root: HTMLElement) {
    this.view = new PolyOverlay(terrain, 0.2, VEIN.opacity, true);
    this.group.add(this.view.group);
    this.group.visible = false;
    this.tip = document.createElement('div');
    this.tip.className = 'res-tip eco-tip hanji';
    this.tip.style.display = 'none';
    root.appendChild(this.tip);
  }

  set(on: boolean) {
    this.on = on;
    this.refresh();
  }

  refresh() {
    const shapes: OverlayShape[] = [];
    const keep = new Set<string>();
    if (this.on) for (const v of this.veins()) {
      const o = ORES[v.ore];
      const dead = v.left <= 1e-6;
      shapes.push({ pts: v.poly, color: dead ? 0x8a8a84 : o.overlay, fill: true, opacity: VEIN.opacity });
      shapes.push({ pts: v.poly, color: dead ? 0x6d6d68 : o.overlay, fill: false });
      const key = `vein${v.id}`;
      keep.add(key);
      const pos = new THREE.Vector3(v.cx, this.terrain.heightAt(v.cx, v.cz) + 3, v.cz);
      this.labels.set(key, this.labelHtml(v), `eco-label vein-label ore-${v.ore}${dead ? ' extinct' : ''}`, () => pos);
    }
    for (const k of this.shown) if (!keep.has(k)) this.labels.remove(k);
    this.shown = keep;
    this.view.set(shapes);
    this.group.visible = this.on;
  }

  private labelHtml(v: VeinState): string {
    const o = ORES[v.ore];
    return `<span class="er"><em style="color:#${o.overlay.toString(16).padStart(6, '0')}">${o.icon}</em><b>${o.name} 광맥</b></span><span class="er">${veinBand(v.left, v.max)}</span>`;
  }

  private tipHtml(v: VeinState): string {
    const o = ORES[v.ore];
    const mines = this.minesOn(v);
    return `<h4>${o.icon} ${o.name} 광맥 <small>${veinBand(v.left, v.max)}</small></h4>`
      + `<div class="row"><span>남은 매장량</span><span>${Math.floor(v.left)} / ${v.max}</span></div>`
      + `<div class="row sub"><span>광산</span><span>${mines} / ${VEIN.minesPerVein}</span></div>`
      + `<div class="sec">${v.left <= 1e-6 ? '고갈 — 다시 생기지 않는다' : '광맥 위 산비탈에 광산을 지어 캔다'}</div>`;
  }

  /** 마우스 아래 광맥 */
  veinAt(x: number, z: number): VeinState | undefined {
    return this.veins().find((v) => Math.abs(x - v.cx) < 40 && Math.abs(z - v.cz) < 40 && pointInPoly(x, z, v.poly));
  }

  pointer(x: number | null, z: number | null, sx: number, sy: number) {
    if (!this.on || x === null || z === null) { this.hover = null; this.tip.style.display = 'none'; return; }
    const v = this.veinAt(x, z);
    this.hover = v ?? null;
    if (!v) { this.tip.style.display = 'none'; return; }
    this.tip.style.display = 'block';
    this.tip.style.left = `${sx + 16}px`;
    this.tip.style.top = `${sy + 12}px`;
    this.tip.innerHTML = this.tipHtml(v);
  }

  update(dt: number) {
    if (!this.on) {
      if (this.shown.size) { for (const k of this.shown) this.labels.remove(k); this.shown.clear(); this.group.visible = false; this.tip.style.display = 'none'; }
      return;
    }
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    this.refresh();
    if (this.hover && this.tip.style.display !== 'none') this.tip.innerHTML = this.tipHtml(this.hover);
  }
}
