import * as THREE from 'three';
import { ECOLOGY, speciesOf, type Habitat } from '../data/species';
import type { HabitatZone } from '../entities/Habitat';
import { PolyOverlay, type OverlayShape } from '../render/PolyOverlay';
import type { EcologySystem } from '../systems/EcologySystem';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/** 비율 → 띠 색 */
export function bandColor(r: number): number {
  for (const b of ECOLOGY.bands) if (r >= b.min) return b.color;
  return ECOLOGY.bands[ECOLOGY.bands.length - 1].color;
}

/** 빗금 (멸종 구역): 변마다 짧은 사선 */
function hatchLines(poly: readonly [number, number][], step = 6): [number, number][][] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const out: [number, number][][] = [];
  // x + z = c 선을 다각형으로 자른다
  for (let c = x0 + z0; c <= x1 + z1; c += step) {
    const hits: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const fa = a[0] + a[1] - c, fb = b[0] + b[1] - c;
      if ((fa < 0) === (fb < 0)) continue;
      const t = fa / (fa - fb);
      hits.push(a[0] + (b[0] - a[0]) * t);
    }
    hits.sort((p, q) => p - q);
    for (let i = 0; i + 1 < hits.length; i += 2) out.push([[hits[i], c - hits[i]], [hits[i + 1], c - hits[i + 1]]]);
  }
  return out;
}

/**
 * 생태 오버레이: '동물'·'물고기' 단추로 켠다. 구역을 개체 수 비율 띠 색으로 칠하고 (멸종 = 회색 빗금),
 * 구역마다 작은 표 라벨 (종 아이콘 · 현재/최대 · ▲▼ · 휴식 회복 · 재등장까지), 마우스를 올리면 툴팁.
 */
export class EcoOverlay {
  readonly group = new THREE.Group();
  private view: PolyOverlay;
  /** 물 구역은 물낯(0) 위에 */
  private waterView: PolyOverlay;
  readonly on: Record<Habitat, boolean> = { land: false, water: false };
  private tip: HTMLDivElement;
  private hover: HabitatZone | null = null;
  private t = 0;
  private shown = new Set<string>();

  constructor(private terrain: Terrain, private eco: EcologySystem, private labels: WorldLabels, root: HTMLElement) {
    this.view = new PolyOverlay(terrain, 0.18, ECOLOGY.opacity, true);
    this.group.add(this.view.group);
    const surf = { heightAt: (x: number, z: number) => Math.max(0, terrain.heightAt(x, z)) } as unknown as Terrain;
    this.waterView = new PolyOverlay(surf, 0.12, ECOLOGY.opacity, true);
    this.group.add(this.waterView.group);
    this.tip = document.createElement('div');
    this.tip.className = 'res-tip eco-tip hanji';
    this.tip.style.display = 'none';
    root.appendChild(this.tip);
  }

  get any() { return this.on.land || this.on.water; }

  set(kind: Habitat, on: boolean) {
    this.on[kind] = on;
    this.refresh();
  }

  /** 다시 그리기 (켜고 끄기 · 개체 수 변화 · 새 장면) */
  refresh() {
    const shapes: OverlayShape[] = [], wshapes: OverlayShape[] = [];
    const keep = new Set<string>();
    for (const z of this.eco.zones) {
      if (!this.on[z.kind]) continue;
      const ext = this.eco.zoneExtinct(z);
      const col = ext ? ECOLOGY.extinctColor : bandColor(this.eco.zoneRatio(z));
      const out = z.kind === 'water' ? wshapes : shapes;
      out.push({ pts: z.poly, color: col, fill: true, opacity: ECOLOGY.opacity });
      if (ext) for (const l of hatchLines(z.poly)) out.push({ pts: l, color: 0x5e5e5a, fill: false, open: true });
      const key = `eco${z.id}`;
      keep.add(key);
      const y = Math.max(0, this.terrain.heightAt(z.cx, z.cz)) + 2;
      const pos = new THREE.Vector3(z.cx, y, z.cz);
      this.labels.set(key, this.labelHtml(z), `eco-label ${z.kind}${ext ? ' extinct' : ''}`, () => pos);
    }
    for (const k of this.shown) if (!keep.has(k)) this.labels.remove(k);
    this.shown = keep;
    this.view.set(shapes);
    this.waterView.set(wshapes);
    this.group.visible = this.any;
  }

  private arrow(z: HabitatZone, sp: string) {
    const t = this.eco.trend(z, sp), p = z.pop[sp];
    if (p.extinctAt !== undefined) return '';
    const eps = Math.max(0.02, p.cap * 0.004);
    return t > eps ? '<i class="up">▲</i>' : t < -eps ? '<i class="dn">▼</i>' : '<i class="eq">·</i>';
  }

  private labelHtml(z: HabitatZone): string {
    const rows = Object.entries(z.pop).map(([sp, p]) => {
      const s = speciesOf(sp);
      const st = this.eco.statusOf(p);
      const val = p.extinctAt !== undefined ? `멸종 · ${Math.ceil(this.eco.respawnLeft(z, sp))}일` : `${Math.floor(p.n)}/${p.cap}`;
      return `<span class="er ${st}"><em>${s.icon}</em>${val}${this.arrow(z, sp)}</span>`;
    }).join('');
    const rest = this.eco.resting(z) && z.lastTaken > -999 ? '<span class="rest">휴식 회복</span>' : '';
    return `<b>${z.name}</b>${rows}${rest}`;
  }

  private tipHtml(z: HabitatZone): string {
    const taken = this.eco.takenRecent(z);
    const rows = Object.entries(z.pop).map(([sp, p]) => {
      const s = speciesOf(sp);
      const ext = p.extinctAt !== undefined;
      const tr = this.eco.trend(z, sp);
      return `<div class="row"><span>${s.icon} ${s.name}</span><span>${ext ? `멸종 (재등장까지 ${this.eco.respawnLeft(z, sp).toFixed(1)}일)` : `${p.n.toFixed(1)} / ${p.cap}`}</span></div>`
        + `<div class="row sub"><span>하루 증감</span><span class="${tr >= 0 ? 'plus' : 'minus'}">${ext ? '—' : `${tr >= 0 ? '+' : ''}${tr.toFixed(2)}`}</span></div>`
        + `<div class="row sub"><span>최근 하루 잡힘</span><span>${taken[sp] ?? 0}</span></div>`;
    }).join('');
    const never = z.lastTaken <= -999;
    const rest = never ? '아직 잡은 적 없음' : this.eco.resting(z) ? `휴식 회복 중 (번식 ×${ECOLOGY.restBonus}) · ${z.rest.toFixed(1)}일째` : `휴식 ${z.rest.toFixed(1)} / ${ECOLOGY.restDays}일`;
    return `<h4>${z.name} <small>${z.kind === 'land' ? '짐승' : '물고기'} · ${Math.round(z.area)}㎡</small></h4>${rows}<div class="sec">${rest}</div>`;
  }

  /** 마우스 아래 땅 점 (없으면 null) */
  pointer(x: number | null, z: number | null, sx: number, sy: number) {
    if (!this.any || x === null || z === null) { this.hover = null; this.tip.style.display = 'none'; return; }
    let h: HabitatZone | undefined;
    if (this.on.water) h = this.eco.zoneAt(x, z, 'water');
    if (!h && this.on.land) h = this.eco.zoneAt(x, z, 'land');
    this.hover = h ?? null;
    if (!h) { this.tip.style.display = 'none'; return; }
    this.tip.style.display = 'block';
    this.tip.style.left = `${sx + 16}px`;
    this.tip.style.top = `${sy + 12}px`;
    this.tip.innerHTML = this.tipHtml(h);
  }

  update(dt: number) {
    if (!this.any) {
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
