import * as THREE from 'three';
import { PLOT_RULES, PLOT_TYPES, plotType, type PlotTypeId } from '../data/plots';
import { roadGrade } from '../data/roads';
import { nearestOnPoly } from '../entities/Road';
import type { PlotRenderer } from '../render/PlotRenderer';
import type { P2, PlotEdge, PlotState } from '../entities/Plot';
import type { DrawSnap, PlotDraft, PlotEval, PlotHandle, PlotShape, PlotSystem, RoadMark } from '../systems/PlotSystem';
import type { DrawMark } from '../render/PlotRenderer';
import { segsCross } from '../core/geom';
import type { RoadNetwork } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/** 그리기 커서: 스냅한 점 */
interface Cursor extends DrawSnap { hot: boolean; raw: P2 }
/** 조작 키 */
export interface Mods { shift: boolean; alt: boolean }

/**
 * 부지 그리기 도구.
 * - 자유 그리기(기본): 좌클릭마다 꼭짓점, 시작점을 다시 누르면 닫혀서 확정. 개수 제한 없음 (오목한 ㄴ·ㄷ자 가능).
 *   커서까지 미리보기 변 + 시작점까지 점선, 닫았다고 가정한 넓이·판정을 실시간으로.
 *   스냅: 시작점 → 이웃 부지 꼭짓점 → 이웃 부지 변 → 길 가장자리 (Alt = 끔). Shift = 직전 변 기준 45° 단위.
 *   곡선 길 맞춤(C): 같은 길 가장자리에 연달아 찍은 두 점 사이 변은 길 곡선을 따라간다.
 *   Backspace·우클릭 = 마지막 점 취소, Enter = 닫기, Esc = 그리기 취소. 변이 교차하게 되는 클릭은 막는다.
 * - 빠른 그리기: 길 가장자리를 누르고 길을 따라 끌면 정면, 놓고 깊이 → 클릭. 자동 분할(분할선은 길과 직각).
 */
export class PlotTool {
  type: PlotTypeId | null = null;
  split = false;
  splitWidth = PLOT_RULES.split.width;
  /** 'draw' = 자유 그리기(기본), 'quick' = 빠른 그리기 */
  mode: 'draw' | 'quick' = 'draw';
  /** 곡선 길 맞춤 */
  follow = false;
  private pts: P2[] = [];
  private marks: (RoadMark | null)[] = [];
  private cur: Cursor | null = null;
  private mods: Mods = { shift: false, alt: false };
  /** 마지막으로 닫기에 실패한 자리 (다음 움직임까지 빨간 표시) */
  private badAt: P2 | null = null;
  private phase: 'idle' | 'front' | 'depth' | 'draw' = 'idle';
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
  /** 모드·곡선 길 맞춤이 바뀜 (막대 갱신) */
  onMode: () => void = () => {};
  /** main이 잇는다: (x, z)에서 화면 1픽셀이 몇 m인가 */
  metersPerPx: (x: number, z: number) => number = () => 0.1;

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
  /** 꼭짓점을 찍는 중 */
  get drawing() { return this.phase === 'draw' && this.pts.length > 0; }

  start(type: PlotTypeId) {
    this.type = type;
    this.reset();
    this.onChange(type);
    this.refresh();
  }

  private reset() {
    this.phase = 'idle';
    this.pts = [];
    this.marks = [];
    this.badAt = null;
    this.view.hideDrafts();
    this.view.hideDraw();
    this.view.showHandles([]);
  }

  cancel() {
    if (!this.type) return;
    this.type = null;
    this.reset();
    this.marker.visible = false;
    this.labels.remove('plot');
    this.onChange(null);
  }

  setMode(m: 'draw' | 'quick') { this.mode = m; this.reset(); this.onMode(); this.refresh(); }
  setFollow(on: boolean) { this.follow = on; this.onMode(); this.refresh(); }
  /** 예전 이름 */
  setFree(on: boolean) { this.setMode(on ? 'draw' : 'quick'); }

  key(e: KeyboardEvent): boolean {
    if (!this.type) return false;
    if (e.code === 'Escape') {
      if (this.phase !== 'idle') { this.reset(); this.refresh(); } else this.cancel();
      return true;
    }
    if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey) { this.setFollow(!this.follow); return true; }
    if (e.key === 'Shift' || e.key === 'Alt') return this.modKey(e);
    if (this.mode === 'draw' && this.phase === 'draw') {
      if (e.code === 'Enter') { this.close(); return true; }
      if (e.code === 'Backspace') { e.preventDefault(); this.undo(); return true; }
    }
    return false;
  }

  /** Shift·Alt 누름·뗌 (keydown·keyup 모두) — 커서를 다시 스냅 */
  modKey(e: KeyboardEvent): boolean {
    if (!this.type || (e.key !== 'Shift' && e.key !== 'Alt')) return false;
    if (e.key === 'Alt') e.preventDefault();
    this.mods = { shift: e.shiftKey, alt: e.altKey };
    if (this.mode === 'draw' && this.hover) { this.track(this.hover.x, this.hover.z); this.refresh(); }
    return e.key === 'Alt';
  }

  /** 마지막 점 취소 (Backspace·우클릭) — 처리했으면 true */
  undo(): boolean {
    if (!this.drawing) return false;
    this.pts.pop(); this.marks.pop();
    this.badAt = null;
    if (!this.pts.length) this.reset();
    if (this.hover) this.track(this.hover.x, this.hover.z);
    this.refresh();
    return true;
  }

  dblclick() { if (this.mode === 'draw' && this.phase === 'draw') this.close(); }

  /** 휠: 분할 폭 (자동 분할을 켰을 때) — 처리했으면 true */
  wheel(dy: number): boolean {
    if (!this.type || this.mode !== 'quick' || !this.split || this.phase === 'idle') return false;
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

  move(p: THREE.Vector3 | null, mods?: Mods) {
    if (!this.type) return;
    if (mods) this.mods = mods;
    if (!p) { this.hover = null; this.cur = null; this.refresh(); return; }
    if (this.mode === 'draw') { this.hover = { x: p.x, z: p.z, hit: null }; this.badAt = null; this.track(p.x, p.z); this.refresh(); return; }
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

  /** 커서 스냅: 시작점 → (Shift) 각도 → (Alt가 아니면) 이웃 부지 꼭짓점·변·길 가장자리 */
  private track(x: number, z: number) {
    const D = PLOT_RULES.draw, mpp = this.metersPerPx(x, z);
    const clamp = (px: number) => Math.max(D.snapMin, Math.min(D.snapMax, px * mpp));
    const f = this.pts[0], l = this.pts[this.pts.length - 1];
    const raw: P2 = [x, z];
    if (f && this.pts.length >= 3 && Math.hypot(x - f[0], z - f[1]) < clamp(D.closePx)) { this.cur = { x: f[0], z: f[1], kind: 'start', hot: true, raw }; return; }
    if (this.mods.shift && l) {
      // 직전 변 방향 기준 (첫 변은 시작점이 붙은 길 방향, 아니면 지도 축)
      const prev = this.pts[this.pts.length - 2];
      let base = 0;
      if (prev) base = Math.atan2(l[1] - prev[1], l[0] - prev[0]);
      else if (this.marks[0]) { const d = this.plots.roadDir(this.marks[0].edge, this.marks[0].s); if (d) base = Math.atan2(d[1], d[0]); }
      const step = (D.angleStep * Math.PI) / 180;
      const a = Math.atan2(z - l[1], x - l[0]);
      const k = base + Math.round((a - base) / step) * step;
      const len = (x - l[0]) * Math.cos(k) + (z - l[1]) * Math.sin(k);
      const q: P2 = [l[0] + Math.cos(k) * Math.max(0, len), l[1] + Math.sin(k) * Math.max(0, len)];
      // 각도를 지킨 채 시작점에 닿으면 닫기
      if (f && this.pts.length >= 3 && Math.hypot(q[0] - f[0], q[1] - f[1]) < clamp(D.closePx) * 0.5) { this.cur = { x: f[0], z: f[1], kind: 'start', hot: true, raw }; return; }
      this.cur = { x: q[0], z: q[1], kind: 'none', hot: false, raw };
      return;
    }
    if (this.mods.alt) { this.cur = { x, z, kind: 'none', hot: false, raw }; return; }
    const sn = this.plots.snap(x, z, clamp(D.snapPx));
    this.cur = { ...sn, hot: false, raw };
  }

  /** 지금까지 찍은 점의 꺾은선 (길 맞춤 변은 길 곡선) — [꺾은선 점들] */
  private chain(pts: P2[], marks: (RoadMark | null)[]): P2[] {
    const out: P2[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const e = this.follow ? this.plots.followEdge(marks[i], marks[i + 1]) : null;
      const seg = this.plots.segPts(pts[i], pts[i + 1], e);
      out.push(...(i ? seg.slice(1) : seg));
    }
    if (pts.length === 1) out.push(pts[0]);
    return out;
  }

  /** 새 꺾은선(add)이 지금 꺾은선(chain)을 가로지르는가 — 가로지르면 그 조각 */
  private crossing(chain: P2[], add: P2[]): P2[] | null {
    for (let i = 0; i < add.length - 1; i++)
      for (let j = 0; j < chain.length - 1; j++) if (segsCross(add[i], add[i + 1], chain[j], chain[j + 1])) return [add[i], add[i + 1]];
    return null;
  }

  /** 커서까지 이은 상태: 미리보기 꺾은선·닫는 점선·닫았다고 가정한 판정 */
  private preview() {
    const c = this.cur, n = this.pts.length;
    const mark = c?.kind === 'road' ? c.road! : null;
    const chain = this.chain(this.pts, this.marks);
    let add: P2[] = [], close: P2[] = [];
    if (c && n) {
      const l = this.pts[n - 1];
      const e = this.follow ? this.plots.followEdge(this.marks[n - 1], c.hot ? this.marks[0] : mark) : null;
      add = this.plots.segPts(l, [c.x, c.z], e);
      if (!c.hot && n >= 2) {
        const e2 = this.follow ? this.plots.followEdge(mark, this.marks[0]) : null;
        close = this.plots.segPts([c.x, c.z], this.pts[0], e2);
      }
    }
    // 그리는 도중 교차: 새 변이 지금 꺾은선과 (닫는 변이면 첫 변 끝점 접촉은 괜찮음)
    const bad = add.length ? this.crossing(chain, add) : null;
    const pts = c && n && !c.hot ? [...this.pts, [c.x, c.z] as P2] : this.pts;
    const marks = c && n && !c.hot ? [...this.marks, mark] : this.marks;
    let shape: PlotShape | null = null, ev: PlotEval | null = null, why = '';
    if (pts.length >= 3) {
      const r = this.plots.drawShape(pts, marks, this.follow);
      shape = r.shape; why = r.reason;
      if (shape) { ev = this.plots.evaluate(shape.poly, this.type!); if (!ev.ok) why = ev.reason; }
    }
    if (bad) why = '변이 서로 교차함';
    return { chain, add, close, bad, pts, marks, shape, ev, why };
  }

  /** 왼쪽 버튼 누름 — 처리했으면 true */
  press(): boolean {
    if (!this.type) return false;
    if (this.mode === 'draw') {
      const c = this.cur;
      if (!c) return true;
      if (c.hot && this.pts.length >= 3) { this.close(); return true; }
      const pv = this.preview();
      if (pv.bad) { this.flash('변이 서로 교차함', [c.x, c.z]); return true; }
      const l = this.pts[this.pts.length - 1];
      if (l && Math.hypot(c.x - l[0], c.z - l[1]) < PLOT_RULES.draw.minSeg) return true;
      this.pts.push([c.x, c.z]);
      this.marks.push(c.kind === 'road' ? c.road! : null);
      this.phase = 'draw';
      this.track(c.raw[0], c.raw[1]);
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

  /** 닫기 (시작점 클릭·Enter·더블클릭) — 안 되면 까닭을 문제 자리에 */
  private close() {
    if (this.pts.length < 3) { this.flash('점을 3개 이상 찍으세요'); return; }
    // 닫는 변이 교차하는가
    const chain = this.chain(this.pts, this.marks), n = this.pts.length;
    const e = this.follow ? this.plots.followEdge(this.marks[n - 1], this.marks[0]) : null;
    const closing = this.plots.segPts(this.pts[n - 1], this.pts[0], e);
    const x = this.crossing(chain, closing);
    if (x) { this.badAt = [(x[0][0] + x[1][0]) / 2, (x[0][1] + x[1][1]) / 2]; this.flash('닫는 변이 다른 변과 교차함', this.badAt); this.refresh(); return; }
    const r = this.plots.drawShape(this.pts, this.marks, this.follow);
    if (!r.shape) { this.flash(r.reason); return; }
    const ev = this.plots.evaluate(r.shape.poly, this.type!);
    if (!ev.ok) { this.badAt = ev.at ?? null; this.flash(ev.reason, ev.at); this.refresh(); return; }
    const id = this.plots.create(this.type!, r.shape).id;
    this.reset();
    this.onBuilt([id]);
    this.refresh();
  }

  release() {
    if (this.mode !== 'quick' || this.phase !== 'front') return;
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
    if (!this.type || this.phase === 'idle' || this.phase === 'draw') return [];
    return this.plots.drafts(this.edge, this.s0, this.s1, this.side, this.depth, this.type, this.split ? this.splitWidth : null);
  }

  private flash(msg: string, at?: P2 | null) {
    const h = at ? { x: at[0], z: at[1] } : this.hover;
    if (!h) return;
    this.labels.flash(`<b>${msg}</b>`, 'warn', new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3, h.z), 1.8);
  }

  private refreshDraw() {
    const t = plotType(this.type!), h = this.hover, c = this.cur;
    const pv = this.preview();
    const ok = !pv.why;
    const marks: { x: number; z: number; kind: DrawMark }[] = [];
    const f = this.pts[0];
    if (f && this.pts.length >= 3) marks.push({ x: f[0], z: f[1], kind: 'start' });
    if (c && c.kind !== 'none' && c.kind !== 'start') marks.push({ x: c.x, z: c.z, kind: c.kind });
    const badAt = this.badAt ?? (pv.bad ? pv.bad[1] : null) ?? (pv.ev && !pv.ev.ok && pv.ev.at ? pv.ev.at : null);
    if (badAt) marks.push({ x: badAt[0], z: badAt[1], kind: 'bad' });
    const line = pv.chain.length ? [...pv.chain, ...pv.add.slice(1)] : [];
    this.view.showDraw({ line, close: pv.close, fill: pv.shape?.poly ?? null, ok: ok || pv.pts.length < 3, bad: pv.bad, verts: this.pts, marks });
    this.marker.visible = !this.pts.length && !!c;
    if (c && !this.pts.length) this.marker.position.set(c.x, this.terrain.heightAt(c.x, c.z) + 0.25, c.z);
    if (!h) { this.labels.remove('plot'); return; }
    const pos = new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3.2, h.z);
    const snapTxt: Record<string, string> = { start: '시작점', vertex: '이웃 꼭짓점', edge: '이웃 경계', road: '길 가장자리', none: '' };
    const sn = c && snapTxt[c.kind] ? ` · ${snapTxt[c.kind]}에 붙음` : '';
    const area = pv.ev?.area ?? 0;
    const msg = this.phase !== 'draw' ? '클릭해서 시작점 찍기 (한 변은 길에 닿게)' : pv.pts.length < 3 ? '클릭마다 꼭짓점' : pv.why || (c?.hot ? '클릭하면 닫혀서 확정' : '시작점 클릭·Enter로 닫기');
    const follow = this.follow ? ' · 곡선 길 맞춤' : '';
    this.labels.set('plot', `<b>${t.name}${area ? ` ${Math.round(area)}㎡` : ''}</b><span>${msg}${sn}${follow} · Shift 각도 · Alt 스냅 끔 · Backspace·우클릭 한 점 취소 · Esc</span>`, pv.why ? 'ghost bad' : 'ghost', () => pos);
  }

  private refresh() {
    if (!this.type) return;
    if (this.mode === 'draw') { this.refreshDraw(); return; }
    this.view.hideDraw();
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
      this.labels.set('plot', `<b>${t.name}</b><span>빠른 그리기 · ${hit ? '눌러서 길을 따라 끌기' : '길 가장자리를 누르세요'} · 최소 ${t.minArea}㎡${splitTxt} · Esc 끝내기</span>`, hit ? 'ghost' : 'ghost bad', () => pos);
      return;
    }
    const area = this.drafts.reduce((s, d) => s + d.area, 0);
    const bad = this.drafts.find((d) => !d.ok);
    const each = this.drafts.length > 1 ? ` · ${this.drafts.length}필지 (${this.drafts.map((d) => Math.round(d.area)).join('/')}㎡)` : '';
    const how = this.phase === 'front' ? '놓으면 깊이 정하기' : '클릭해서 확정';
    this.labels.set('plot', `<b>${t.name} ${Math.round(area)}㎡</b><span>${bad ? bad.reason : how}${each} · 깊이 ${this.depth.toFixed(0)}m${splitTxt} · Esc 취소</span>`, bad ? 'ghost bad' : 'ghost', () => pos);
  }
}

/** 화면 아래 부지 막대: 종류 · [자유 그리기][빠른 그리기][곡선 길 맞춤] · (빠른 그리기) 자동 분할·폭 · 오버레이 */
export class PlotBar {
  readonly el: HTMLDivElement;
  onPick: (t: PlotTypeId) => void = () => {};
  onSplit: (on: boolean) => void = () => {};
  onWidth: (w: number) => void = () => {};
  onOverlay: (on: boolean) => void = () => {};
  onMode: (m: 'draw' | 'quick') => void = () => {};
  onFollow: (on: boolean) => void = () => {};
  private widthIn: HTMLInputElement;
  private widthOut: HTMLElement;
  private quickBox: HTMLElement;

  constructor(root: HTMLElement) {
    const S = PLOT_RULES.split;
    this.el = document.createElement('div');
    this.el.className = 'roadbar plotbar hanji';
    this.el.innerHTML = `<span class="rb-title">부지</span>`
      + PLOT_TYPES.map((t) => `<button class="btn" data-p="${t.id}" title="최소 ${t.minArea}㎡">${t.name.replace(' 부지', '')}</button>`).join('')
      + `<span class="hud-sep"></span><button class="btn on" data-m="draw" title="클릭마다 꼭짓점, 시작점을 다시 누르면 닫힘">자유 그리기</button>`
      + `<button class="btn" data-m="quick" title="길을 따라 끌어 정면, 놓고 깊이">빠른 그리기</button>`
      + `<button class="btn" data-follow title="같은 길 가장자리 두 점 사이 변이 길 곡선을 따라감 (C)">곡선 길 맞춤</button>`
      + `<span data-quick class="hidden"><label class="pb-split"><input type="checkbox" data-split> 자동 분할</label>`
      + `<input type="range" min="${S.min}" max="${S.max}" step="${S.step}" value="${S.width}" data-width><b data-wv>${S.width}m</b></span>`
      + `<span class="hud-sep"></span><button class="btn" data-ov title="부지 경계·종류·넓이">오버레이</button>`;
    root.appendChild(this.el);
    this.el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.addEventListener('click', () => this.onPick(b.dataset.p as PlotTypeId)));
    this.el.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.addEventListener('click', () => this.onMode(b.dataset.m as 'draw' | 'quick')));
    const fb = this.el.querySelector<HTMLButtonElement>('[data-follow]')!;
    fb.addEventListener('click', () => this.onFollow(!fb.classList.contains('on')));
    this.el.querySelector<HTMLInputElement>('[data-split]')!.addEventListener('change', (e) => this.onSplit((e.target as HTMLInputElement).checked));
    this.quickBox = this.el.querySelector<HTMLElement>('[data-quick]')!;
    this.widthIn = this.el.querySelector<HTMLInputElement>('[data-width]')!;
    this.widthOut = this.el.querySelector<HTMLElement>('[data-wv]')!;
    this.widthIn.addEventListener('input', () => this.onWidth(+this.widthIn.value));
    const ov = this.el.querySelector<HTMLButtonElement>('[data-ov]')!;
    ov.addEventListener('click', () => { ov.classList.toggle('on'); this.onOverlay(ov.classList.contains('on')); });
  }

  setActive(t: PlotTypeId | null) {
    this.el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === t));
  }

  /** 모드·곡선 길 맞춤 표시 */
  setMode(m: 'draw' | 'quick', follow: boolean) {
    this.el.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    const fb = this.el.querySelector<HTMLButtonElement>('[data-follow]')!;
    fb.classList.toggle('on', follow);
    fb.classList.toggle('hidden', m !== 'draw');
    this.quickBox.classList.toggle('hidden', m !== 'quick');
  }

  setWidth(w: number) { this.widthIn.value = String(w); this.widthOut.textContent = `${w}m`; }
}

/**
 * 부지 고치기: 고른 부지의 핸들.
 * - 꼭짓점 끌기 = 이동 (스냅: 이웃 부지 꼭짓점·변·길 가장자리, Alt = 끔). 길 변의 양 끝은 길을 따라 미끄러진다.
 * - 변 가운데 누르기 = 그 자리에 꼭짓점 추가 (누른 채 끌면 새 꼭짓점을 바로 옮긴다), Ctrl+끌기 = 변 휘기(곡선)
 * - 꼭짓점 우클릭 = 지우기 (3개 미만은 막음)
 * 끄는 동안 바뀐 모양·넓이·판정을 보여 주고, 놓을 때 되면 적용·안 되면 되돌린다 (안의 건물이 밖으로 나가면 막음).
 */
export class PlotEditor {
  private plot: PlotState | null = null;
  /** 끄는 기준 모양 (꼭짓점을 넣었으면 넣은 모양) */
  private base: { verts: P2[]; edges: PlotEdge[] } | null = null;
  private h: PlotHandle | null = null;
  private shape: PlotShape | null = null;
  private why = '';
  private at: P2 | null = null;
  private moved = false;
  /** 적용됨 (담장 다시 깔기 등) */
  onEdit: (id: number) => void = () => {};
  metersPerPx: (x: number, z: number) => number = () => 0.1;

  constructor(private plots: PlotSystem, private view: PlotRenderer, private terrain: Terrain, private labels: WorldLabels) {}

  get dragging() { return !!this.h; }

  /** 누름: 고른 부지의 핸들 가까이면 잡는다 (ctrl: 변 가운데를 휘기) */
  press(id: number | null, x: number, z: number, ctrl = false): boolean {
    const p = id ? this.plots.plot(id) : undefined;
    if (!p || p.auto) return false;
    const h = this.plots.handleAt(p, x, z);
    if (!h) return false;
    this.plot = p; this.shape = null; this.why = ''; this.at = null; this.moved = false;
    if (h.kind === 'm' && !ctrl) {
      // 꼭짓점 추가 → 새 꼭짓점을 잡는다
      const sh = this.plots.insertVertex(p, h.i, h.x, h.z);
      this.base = sh;
      this.h = { kind: 'v', i: h.i + 1, x: h.x, z: h.z };
      this.check(sh);
    } else { this.base = p; this.h = h; }
    return true;
  }

  private check(sh: PlotShape) {
    const ev = this.plots.evaluateEdit(this.plot!, sh);
    this.shape = sh; this.why = ev.ok ? '' : ev.reason; this.at = ev.at ?? null;
    return ev;
  }

  move(x: number, z: number, alt = false) {
    const p = this.plot, h = this.h, base = this.base;
    if (!p || !h || !base) return;
    this.moved = true;
    let sn: DrawSnap | null = null;
    if (h.kind === 'v' && !alt) {
      const D = PLOT_RULES.draw, r = Math.max(D.snapMin, Math.min(D.snapMax, D.snapPx * this.metersPerPx(x, z)));
      sn = this.plots.snap(x, z, r, p.id);
      if (sn.kind !== 'none') { x = sn.x; z = sn.z; }
    }
    const sh = this.plots.dragged(base, h, x, z);
    const ev = this.check(sh);
    this.view.showDrafts([{ poly: sh.poly, ok: ev.ok }]);
    const hs = this.plots.handles(sh);
    this.view.showHandles(hs, hs.find((q) => q.kind === h.kind && q.i === h.i));
    const marks: { x: number; z: number; kind: DrawMark }[] = [];
    if (sn && sn.kind !== 'none' && sn.kind !== 'start') marks.push({ x: sn.x, z: sn.z, kind: sn.kind });
    if (this.at) marks.push({ x: this.at[0], z: this.at[1], kind: 'bad' });
    this.view.showMarks(marks);
    const pos = new THREE.Vector3(x, this.terrain.heightAt(x, z) + 3, z);
    const what = h.kind === 'v' ? (base !== p ? '꼭짓점 추가' : '꼭짓점') : '변 휘기';
    this.labels.set('plotedit', `<b>${Math.round(ev.area)}㎡</b><span>${what}${this.why ? ` · ${this.why}` : ''}</span>`, this.why ? 'ghost bad' : 'ghost', () => pos);
  }

  release() {
    const p = this.plot;
    if (!p || !this.h) return;
    // 변 가운데를 누르기만 함 = 그 자리에 꼭짓점 추가
    const sh = this.moved ? this.shape : this.base !== p ? this.shape : null;
    const why = this.why, at = this.at;
    this.plot = null; this.h = null; this.shape = null; this.base = null;
    this.labels.remove('plotedit');
    this.view.hideDrafts();
    this.view.showMarks([]);
    if (sh && !why) { this.plots.setShape(p.id, sh); this.onEdit(p.id); }
    else {
      this.view.select(this.view.selected);
      if (why) this.warn(why, at ?? sh?.verts[0] ?? p.verts[0]);
    }
  }

  /** 우클릭: 꼭짓점 핸들이면 지운다 — 처리했으면 true */
  remove(id: number | null, x: number, z: number): boolean {
    const p = id ? this.plots.plot(id) : undefined;
    if (!p || p.auto) return false;
    const h = this.plots.handleAt(p, x, z);
    if (!h || h.kind !== 'v') return false;
    const sh = this.plots.deleteVertex(p, h.i);
    if (!sh) { this.warn('꼭짓점은 3개 이상이어야 함', [h.x, h.z]); return true; }
    const ev = this.plots.evaluateEdit(p, sh);
    if (!ev.ok) { this.warn(ev.reason, ev.at ?? [h.x, h.z]); return true; }
    this.plots.setShape(p.id, sh);
    this.onEdit(p.id);
    return true;
  }

  private warn(msg: string, [x, z]: P2) {
    this.labels.flash(`<b>${msg}</b>`, 'warn', new THREE.Vector3(x, this.terrain.heightAt(x, z) + 3, z), 1.8);
    this.view.showMarks([{ x, z, kind: 'bad' }]);
    setTimeout(() => { if (!this.h) this.view.showMarks([]); }, 1800);
  }
}
