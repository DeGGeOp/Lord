import * as THREE from 'three';
import { ROAD_ORDER, ROAD_RULES, ROAD_GRADES, roadGrade, type RoadGradeId } from '../data/roads';
import type { RoadEdge } from '../entities/Road';
import type { RoadRenderer } from '../render/RoadRenderer';
import type { RoadNetwork, Snap } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

export type RoadMode = RoadGradeId | 'demolish' | 'upgrade';

/**
 * 길 놓기 도구.
 * 등급을 고르고 점을 찍으면 곡선(스플라인)으로 이어진다. 더블클릭·Enter 확정, Backspace 한 점 되돌리기, Esc 취소.
 * 끝점은 기존 길의 끝이나 중간에 붙고(스냅), 지나가는 길과는 교차점이 생긴다.
 * 철거·등급 올리기는 길을 클릭.
 */
export class RoadTool {
  mode: RoadMode | null = null;
  private ctrl: [number, number][] = [];
  private hover: { x: number; z: number; snap: Snap | null } | null = null;
  private marker: THREE.Mesh;
  onChange: (mode: RoadMode | null) => void = () => {};
  /** 길을 놓았다 (만든 간선) */
  onBuilt: (edges: number[]) => void = () => {};

  constructor(private net: RoadNetwork, private view: RoadRenderer, private terrain: Terrain, private labels: WorldLabels, scene: THREE.Object3D) {
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.7, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xf3e3a6, transparent: true, opacity: 0.9, depthTest: false }),
    );
    this.marker.renderOrder = 5;
    this.marker.visible = false;
    scene.add(this.marker);
  }

  get active() { return this.mode !== null; }

  start(mode: RoadMode) {
    this.mode = mode;
    this.ctrl = [];
    this.onChange(mode);
    this.refresh();
  }

  cancel() {
    if (!this.mode) return;
    this.mode = null;
    this.ctrl = [];
    this.view.hidePreview();
    this.marker.visible = false;
    this.labels.remove('road');
    this.onChange(null);
  }

  key(e: KeyboardEvent): boolean {
    if (!this.mode) return false;
    if (e.code === 'Escape') {
      if (this.ctrl.length) { this.ctrl = []; this.refresh(); } else this.cancel();
      return true;
    }
    if (e.code === 'Enter' || e.code === 'NumpadEnter') { this.confirm(); return true; }
    if (e.code === 'Backspace') { this.ctrl.pop(); this.refresh(); return true; }
    return false;
  }

  move(p: THREE.Vector3 | null) {
    if (!this.mode) return;
    if (!p) { this.hover = null; this.refresh(); return; }
    const snap = this.isGrade(this.mode) ? this.net.snap(p.x, p.z) : null;
    this.hover = { x: snap?.x ?? p.x, z: snap?.z ?? p.z, snap };
    this.refresh();
  }

  click() {
    if (!this.mode || !this.hover) return;
    if (this.mode === 'demolish' || this.mode === 'upgrade') {
      const e = this.net.pick(this.hover.x, this.hover.z);
      if (!e) return;
      if (this.mode === 'demolish') this.net.remove(e.id);
      else if (!this.net.upgrade(e.id)) this.flash('올릴 수 없음');
      this.refresh();
      return;
    }
    const last = this.ctrl[this.ctrl.length - 1];
    if (last && Math.hypot(last[0] - this.hover.x, last[1] - this.hover.z) < ROAD_RULES.minPointGap) return;
    this.ctrl.push([this.hover.x, this.hover.z]);
    this.refresh();
  }

  /** 더블클릭 */
  dblclick() { if (this.mode && this.isGrade(this.mode)) this.confirm(); }

  private isGrade(m: RoadMode): m is RoadGradeId { return (ROAD_ORDER as string[]).includes(m); }

  private points(): [number, number][] {
    const pts = this.ctrl.slice();
    const h = this.hover;
    if (h) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(last[0] - h.x, last[1] - h.z) >= ROAD_RULES.minPointGap) pts.push([h.x, h.z]);
    }
    return pts;
  }

  private confirm() {
    if (!this.mode || !this.isGrade(this.mode)) return;
    const pts = this.ctrl.length >= 2 ? this.ctrl : this.points();
    if (pts.length < 2) return;
    const plan = this.net.plan(pts, this.mode);
    if (!plan.ok) { this.flash(plan.reason); return; }
    const made = this.net.commit(pts, this.mode);
    this.ctrl = [];
    this.onBuilt(made);
    this.refresh();
  }

  private flash(msg: string) {
    if (!this.hover) return;
    this.labels.flash(`<b>${msg}</b>`, 'warn', new THREE.Vector3(this.hover.x, this.terrain.heightAt(this.hover.x, this.hover.z) + 3, this.hover.z), 1.6);
  }

  private refresh() {
    const m = this.mode, h = this.hover;
    if (!m) return;
    // 스냅 표시
    this.marker.visible = !!h?.snap;
    if (h?.snap) this.marker.position.set(h.x, this.terrain.heightAt(h.x, h.z) + 0.25, h.z);
    if (!h) { this.view.hidePreview(); this.labels.remove('road'); return; }
    const pos = new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3.2, h.z);
    if (m === 'demolish' || m === 'upgrade') {
      const e = this.net.pick(h.x, h.z);
      if (!e) {
        this.view.hidePreview();
        this.labels.set('road', `<b>${m === 'demolish' ? '길 철거' : '길 올리기'}</b><span>길을 클릭 · Esc 끝내기</span>`, 'ghost', () => pos);
        return;
      }
      const next = this.nextGrade(e);
      if (m === 'demolish') {
        this.view.showPreview(e.pts, e.pts.map(() => true), e.grade);
        this.labels.set('road', `<b>${roadGrade(e.grade).name} 철거</b><span>클릭해서 허물기</span>`, 'ghost bad', () => pos);
      } else {
        const plan = next ? this.net.plan(e.pts, next) : null;
        this.view.showPreview(e.pts, plan ? plan.bad : e.pts.map(() => true), next ?? e.grade);
        const txt = !next ? '이미 대로' : plan!.bad.some(Boolean) ? `${roadGrade(next).name}: ${plan!.reason}` : `${roadGrade(e.grade).name} → ${roadGrade(next).name}`;
        this.labels.set('road', `<b>길 올리기</b><span>${txt}</span>`, next && !plan!.bad.some(Boolean) ? 'ghost' : 'ghost bad', () => pos);
      }
      return;
    }
    const pts = this.points();
    const g = roadGrade(m);
    if (pts.length < 2) {
      this.view.hidePreview();
      this.labels.set('road', `<b>${g.name} ${g.hanja}</b><span>폭 ${g.width}m · ${g.allows.includes('cart') ? '사람·수레' : '사람만'} · 클릭해서 시작</span>`, 'ghost', () => pos);
      return;
    }
    const plan = this.net.plan(pts, m);
    this.view.showPreview(plan.pts, plan.bad, m);
    const snapTxt = h.snap ? (h.snap.node !== undefined ? ' · 길 끝에 붙음' : ' · 길 중간에 붙음') : '';
    this.labels.set('road',
      `<b>${g.name} ${plan.length.toFixed(0)}m</b><span>${plan.ok ? '더블클릭·Enter 확정' : plan.reason}${snapTxt} · Backspace 되돌리기 · Esc 취소</span>`,
      plan.ok ? 'ghost' : 'ghost bad', () => pos);
  }

  private nextGrade(e: RoadEdge): RoadGradeId | null {
    const i = ROAD_ORDER.indexOf(e.grade);
    return i < ROAD_ORDER.length - 1 ? ROAD_ORDER[i + 1] : null;
  }
}

/** 화면 아래 길 도구 막대 */
export class RoadBar {
  readonly el: HTMLDivElement;
  onPick: (m: RoadMode) => void = () => {};

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'roadbar hanji';
    this.el.innerHTML = `<span class="rb-title">길</span>`
      + ROAD_GRADES.map((g) => `<button class="btn" data-m="${g.id}" title="폭 ${g.width}m · ${g.allows.includes('cart') ? '사람·수레' : '사람만'}">${g.name}</button>`).join('')
      + `<span class="hud-sep"></span><button class="btn" data-m="upgrade" title="소로 → 중로 → 대로">올리기</button><button class="btn" data-m="demolish">철거</button>`;
    root.appendChild(this.el);
    this.el.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.addEventListener('click', () => this.onPick(b.dataset.m as RoadMode)));
  }

  setActive(m: RoadMode | null) {
    this.el.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
  }
}
