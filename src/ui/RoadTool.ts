import type { FactionController } from '../systems/FactionController';
import { isKey } from '../core/Keys';
import * as THREE from 'three';
import { ROAD_ORDER, ROAD_RULES, ROAD_GRADES, roadGrade, type RoadGradeId } from '../data/roads';
import type { RoadEdge } from '../entities/Road';
import type { RoadRenderer } from '../render/RoadRenderer';
import { subPoly, type RoadNetwork, type Snap } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';
import { bridgeDef, type BridgeId } from '../data/bridges';
import type { BridgeRenderer } from '../render/BridgeRenderer';
import type { BridgeSystem, CrossPlan } from '../systems/BridgeSystem';
import type { BridgePicker } from './BridgeTool';

export type RoadMode = RoadGradeId | 'demolish' | 'upgrade';

/**
 * 길 놓기 도구.
 * 등급을 고르고 점을 찍으면 곡선(스플라인)으로 이어진다. 더블클릭·Enter 확정, Backspace 한 점 되돌리기, Esc 취소.
 * 끝점은 기존 길의 끝이나 중간에 붙고(스냅), 지나가는 길과는 교차점이 생긴다.
 * 철거: 클릭한 곳을 중심으로 cutLength(2m)만큼 잘라 길을 둘로 나눈다. 누른 채 끌면 지나간 곳을 계속 자른다.
 *       Shift+클릭은 교차점에서 교차점까지 한 번에. 가리키는 곳은 빨갛게 미리 보인다.
 * 등급 올리기는 길을 클릭.
 * 줄이 물에 닿으면 그 자리마다 다리 고르개가 뜨고, 확정하면 길과 다리가 한 줄로 이어진다.
 */
export class RoadTool {
  mode: RoadMode | null = null;
  private ctrl: [number, number][] = [];
  private hover: { x: number; z: number; snap: Snap | null } | null = null;
  private marker: THREE.Mesh;
  private shift = false;
  /** 철거 끌기 중: 마지막으로 자른 곳 */
  private dragCut: { x: number; z: number } | null = null;
  /** 다리 (main이 잇는다) — 건너는 곳마다 고른 종류 */
  bridges: { sys: BridgeSystem; view: BridgeRenderer; picker: BridgePicker } | null = null;
  private picks: BridgeId[] = [];
  private cross: CrossPlan | null = null;
  onChange: (mode: RoadMode | null) => void = () => {};
  /** 길을 놓았다 (만든 간선) */
  onBuilt: (edges: number[]) => void = () => {};

  constructor(private cmd: FactionController, private net: RoadNetwork, private view: RoadRenderer, private terrain: Terrain, private labels: WorldLabels, scene: THREE.Object3D) {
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
    this.picks = [];
    this.onChange(mode);
    this.refresh();
  }

  cancel() {
    if (!this.mode) return;
    this.mode = null;
    this.ctrl = [];
    this.dragCut = null;
    this.view.hidePreview();
    this.noBridge();
    this.marker.visible = false;
    this.labels.remove('road');
    this.onChange(null);
  }

  private noBridge() { this.cross = null; this.bridges?.view.preview([]); this.bridges?.picker.hide(); }
  /** 고르개에서 고름 (마지막으로 건너는 물) */
  pickBridge(id: BridgeId) { if (this.cross) { this.picks[this.cross.crosses.length - 1] = id; this.refresh(); } }
  refreshIfOn() { if (this.mode) this.refresh(); }

  key(e: KeyboardEvent): boolean {
    if (!this.mode) return false;
    if (e.key === 'Shift') { this.shift = e.type === 'keydown'; this.refresh(); return false; }
    if (isKey(e, 'confirm')) { this.confirm(); return true; }
    if (isKey(e, 'undo')) { this.ctrl.pop(); this.refresh(); return true; }
    return false;
  }

  move(p: THREE.Vector3 | null, shift = false) {
    if (!this.mode) return;
    this.shift = shift;
    if (!p) { this.hover = null; this.refresh(); return; }
    const snap = this.isGrade(this.mode) ? this.net.snap(p.x, p.z) : null;
    this.hover = { x: snap?.x ?? p.x, z: snap?.z ?? p.z, snap };
    // 끌어서 계속 자르기
    if (this.mode === 'demolish' && this.dragCut && Math.hypot(p.x - this.dragCut.x, p.z - this.dragCut.z) >= ROAD_RULES.cutLength * 0.75) {
      if (this.cutAt(p.x, p.z)) this.dragCut = { x: p.x, z: p.z };
    }
    this.refresh();
  }

  /** 왼쪽 버튼 누름 (철거는 누르는 순간 자르고, 끌기를 시작한다) */
  press(shift: boolean): boolean {
    if (this.mode !== 'demolish' || !this.hover) return false;
    const { x, z } = this.hover;
    if (shift) {
      const e = this.net.pick(x, z);
      if (e) this.cmd.removeRoad(e.id);
    } else {
      this.cutAt(x, z);
      this.dragCut = { x, z };
    }
    this.refresh();
    return true;
  }

  release() { this.dragCut = null; }

  /** 이 자리 길을 자른다 */
  private cutAt(x: number, z: number): boolean {
    const hit = this.net.nearest(x, z, 0.6);
    if (!hit) return false;
    if (hit.edge.bridge !== undefined) { this.flash('다리는 다리 허물기로'); return false; }
    this.cmd.cutRoad(hit.edge.id, hit.s);
    return true;
  }

  click() {
    if (!this.mode || !this.hover) return;
    if (this.mode === 'demolish' || this.mode === 'upgrade') {
      const e = this.net.pick(this.hover.x, this.hover.z);
      if (!e) return;
      if (this.mode === 'demolish') return; // 누를 때 이미 처리
      if (!this.cmd.upgradeRoad(e.id)) this.flash(e.bridge !== undefined ? '다리는 올릴 수 없음' : '올릴 수 없음');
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

  confirm() {
    if (!this.mode || !this.isGrade(this.mode)) return;
    const pts = this.ctrl.length >= 2 ? this.ctrl : this.points();
    if (pts.length < 2) return;
    const cp = this.bridges?.sys.planRoad(pts, this.mode, this.picks);
    if (cp) {
      if (!cp.ok) { this.flash(cp.reason); return; }
      // 다리를 먼저 놓고 길을 다리머리에 붙인다
      const ids = cp.crosses.map((c) => this.cmd.buildBridge(c.pick!.kind, c.pick!.a, c.pick!.b, false));
      if (ids.some((id) => id < 0)) this.flash('다리를 놓을 수 없음');
      const made: number[] = [];
      let miss = false;
      for (const s of cp.segs) { const m = this.cmd.buildRoad(s.ctrl, this.mode); if (!m.length) miss = true; made.push(...m); }
      for (const id of ids) this.cmd.joinBridge(id);
      if (miss) this.flash('길 일부를 잇지 못함 — 다리머리에서 다시 그리기');
      this.ctrl = []; this.picks = [];
      this.onBuilt(made);
      this.refresh();
      return;
    }
    const plan = this.net.plan(pts, this.mode);
    if (!plan.ok) { this.flash(plan.reason); return; }
    const made = this.cmd.buildRoad(pts, this.mode);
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
    if (!h || !this.isGrade(m) || this.points().length < 2) this.noBridge();
    // 스냅 표시
    this.marker.visible = !!h?.snap;
    if (h?.snap) this.marker.position.set(h.x, this.terrain.heightAt(h.x, h.z) + 0.25, h.z);
    if (!h) { this.view.hidePreview(); this.labels.remove('road'); return; }
    const pos = new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3.2, h.z);
    if (m === 'demolish' || m === 'upgrade') {
      const hit = this.net.nearest(h.x, h.z, 0.6);
      const e = hit?.edge;
      if (!e) {
        this.view.hidePreview();
        this.labels.set('road', m === 'demolish'
          ? `<b>길 철거</b><span>클릭 ${ROAD_RULES.cutLength}m 자르기 · 끌어서 계속 · Shift+클릭 교차점까지 · Esc 끝내기</span>`
          : `<b>길 올리기</b><span>길을 클릭 · Esc 끝내기</span>`, 'ghost', () => pos);
        return;
      }
      const next = this.nextGrade(e);
      if (m === 'demolish') {
        let polys: [number, number][][];
        let txt: string;
        if (this.shift) {
          const span = this.net.spanOf(e.id).map((id) => this.net.edge(id)!).filter(Boolean);
          polys = span.map((x) => x.pts);
          const len = span.reduce((t, x) => t + this.net.length(x), 0);
          txt = `교차점까지 ${len.toFixed(0)}m 허물기`;
        } else {
          const [s0, s1] = this.net.cutRange(e, hit!.s);
          polys = [subPoly(e.pts, this.net.lengths(e), s0, s1)];
          txt = `${(s1 - s0).toFixed(1)}m 자르기 · Shift 교차점까지`;
        }
        this.view.showPolys(polys, roadGrade(e.grade).width + 0.3);
        this.labels.set('road', `<b>${roadGrade(e.grade).name} 철거</b><span>${txt}</span>`, 'ghost bad', () => pos);
      } else {
        const plan = next ? this.net.plan(e.pts, next, { snapEnds: false }) : null;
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
      this.labels.set('road', `<b>${g.name}</b><span>폭 ${g.width}m · ${g.allows.includes('cart') ? '사람·수레' : '사람만'} · 클릭해서 시작</span>`, 'ghost', () => pos);
      return;
    }
    const cp = this.bridges?.sys.planRoad(pts, m, this.picks) ?? null;
    if (cp && this.bridges) {
      this.cross = cp;
      const last = cp.crosses[cp.crosses.length - 1], kinds = cp.crosses.map((c) => (c.pick ? bridgeDef(c.pick.kind).name : '다리 없음')).join(', ');
      this.view.showPreviews(cp.segs.map((s) => s.plan), m);
      this.bridges.view.preview(cp.crosses.filter((c) => !c.cross.why).map((c) => { const o = c.pick ?? c.options[1]; return { kind: o.kind, a: o.a, b: o.b, ok: !!c.pick }; }));
      this.bridges.picker.show(last, cp.ok ? '' : cp.reason, cp.ok);
      this.labels.set('road', `<b>${g.name} ${cp.length.toFixed(0)}m + ${kinds}</b><span>${cp.ok ? '더블클릭·Enter 확정' : cp.reason} · Backspace 되돌리기 · Esc 취소</span>`, cp.ok ? 'ghost' : 'ghost bad', () => pos);
      return;
    }
    this.noBridge();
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
