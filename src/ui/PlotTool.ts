import type { FactionController } from '../systems/FactionController';
import { isKey } from '../core/Keys';
import * as THREE from 'three';
import { PICKABLE_PLOTS, PLOT_RULES, plotType, type PlotTypeId } from '../data/plots';
import { roadGrade } from '../data/roads';
import { nearestOnPoly } from '../entities/Road';
import type { PlotRenderer } from '../render/PlotRenderer';
import type { P2, PlotState } from '../entities/Plot';
import type { DrawSnap, PlotDraft, PlotEval, PlotHandle, PlotShape, PlotSystem, RoadMark } from '../systems/PlotSystem';
import type { DrawMark } from '../render/PlotRenderer';
import type { RoadNetwork } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/** 그리기 커서: 스냅한 점 */
interface Cursor extends DrawSnap { raw: P2 }
/** 조작 키 */
export interface Mods { shift: boolean; alt: boolean }

/**
 * 부지 그리기 도구.
 * - 그리기(기본): 좌클릭으로 꼭짓점 4개 — 4번째 점에서 닫혀서 확정 (사각형, 볼록만).
 *   1~2점: 찍은 점과 커서를 잇는 선, 3점: 커서를 4번째로 본 사각형 + 넓이·판정 실시간.
 *   찍은 순서가 꼬여도(X자) 꼬이지 않는 순서로 다시 정렬한다.
 *   스냅: 이웃 부지 꼭짓점·변·길 가장자리 (Alt = 끔). Shift = 직전 변 기준 90°.
 *   곡선 길 맞춤(C): 이웃한 두 꼭짓점이 같은 길 가장자리면 그 변은 길 곡선 (볼록 검사는 변을 곧게 본 기준).
 *   Backspace·우클릭 = 마지막 점 취소, Esc = 그리기 취소.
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
  /** 마지막으로 확정에 실패한 자리 (다음 움직임까지 빨간 표시) */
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

  constructor(private cmd: FactionController, private net: RoadNetwork, private plots: PlotSystem, private view: PlotRenderer, private terrain: Terrain, private labels: WorldLabels, scene: THREE.Object3D) {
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
    if (isKey(e, 'follow')) { this.setFollow(!this.follow); return true; }
    if (e.key === 'Shift' || e.key === 'Alt') return this.modKey(e);
    if (this.mode === 'draw' && this.phase === 'draw' && isKey(e, 'undo')) { e.preventDefault(); this.undo(); return true; }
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

  /** 커서 스냅: (Shift) 직전 변 기준 90° → (Alt가 아니면) 이웃 부지 꼭짓점·변·길 가장자리 */
  private track(x: number, z: number) {
    const D = PLOT_RULES.draw, mpp = this.metersPerPx(x, z);
    const raw: P2 = [x, z];
    const l = this.pts[this.pts.length - 1];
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
      this.cur = { x: l[0] + Math.cos(k) * Math.max(0, len), z: l[1] + Math.sin(k) * Math.max(0, len), kind: 'none', raw };
      return;
    }
    if (this.mods.alt) { this.cur = { x, z, kind: 'none', raw }; return; }
    const r = Math.max(D.snapMin, Math.min(D.snapMax, D.snapPx * mpp));
    this.cur = { ...this.plots.snap(x, z, r), raw };
  }

  /** 지금까지 찍은 점의 꺾은선 (길 맞춤 변은 길 곡선) */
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

  /** 커서까지: 1~2점이면 선, 3점이면 커서를 4번째로 본 사각형과 판정 */
  private preview() {
    const c = this.cur, n = this.pts.length, N = PLOT_RULES.draw.quadVerts;
    const mark = c?.kind === 'road' ? c.road! : null;
    const pts = c && n ? [...this.pts, [c.x, c.z] as P2] : this.pts;
    const marks = c && n ? [...this.marks, mark] : this.marks;
    let shape: PlotShape | null = null, ev: PlotEval | null = null, why = '', at: P2 | null = null;
    if (pts.length === N) {
      const q = this.plots.quadShape(pts, marks, this.follow, this.type === 'hwajeon');
      shape = q.shape; why = q.reason; at = q.at ?? null;
      if (shape && !why) { ev = this.plots.evaluate(shape.poly, this.type!); if (!ev.ok) { why = ev.reason; at = ev.at ?? null; } }
    }
    return { line: pts.length < N ? this.chain(pts, marks) : [], shape, ev, why, at, pts };
  }

  /** 왼쪽 버튼 누름 — 처리했으면 true */
  press(): boolean {
    if (!this.type) return false;
    if (this.mode === 'draw') {
      const c = this.cur;
      if (!c) return true;
      const l = this.pts[this.pts.length - 1];
      if (l && Math.hypot(c.x - l[0], c.z - l[1]) < PLOT_RULES.draw.minSeg) return true;
      if (this.pts.length === PLOT_RULES.draw.quadVerts - 1) { this.finish(); return true; }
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

  /** 4번째 점: 되면 확정, 안 되면 점을 넣지 않고 까닭을 문제 자리에 */
  private finish() {
    const pv = this.preview();
    if (!pv.shape || pv.why) { this.badAt = pv.at; this.flash(pv.why || '그릴 수 없음', pv.at); this.refresh(); return; }
    const id = this.cmd.createPlot(this.type!, pv.shape).id;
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
    const ids = drafts.map((d) => this.cmd.createPlot(this.type!, d).id);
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
    const t = plotType(this.type!), h = this.hover, c = this.cur, N = PLOT_RULES.draw.quadVerts;
    const pv = this.preview();
    const marks: { x: number; z: number; kind: DrawMark }[] = [];
    if (c && c.kind !== 'none' && c.kind !== 'start') marks.push({ x: c.x, z: c.z, kind: c.kind });
    const bad = this.badAt ?? (pv.why ? pv.at : null);
    if (bad) marks.push({ x: bad[0], z: bad[1], kind: 'bad' });
    this.view.showDraw({ line: pv.line, close: [], fill: pv.shape?.poly ?? null, ok: !pv.why, verts: this.pts, marks });
    this.marker.visible = !this.pts.length && !!c;
    if (c && !this.pts.length) this.marker.position.set(c.x, this.terrain.heightAt(c.x, c.z) + 0.25, c.z);
    if (!h) { this.labels.remove('plot'); return; }
    const pos = new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 3.2, h.z);
    const snapTxt: Record<string, string> = { vertex: '이웃 꼭짓점', edge: '이웃 경계', road: '길 가장자리' };
    const sn = c && snapTxt[c.kind] ? ` · ${snapTxt[c.kind]}에 붙음` : '';
    const area = pv.ev?.area ?? 0;
    const n = this.pts.length;
    const msg = n === 0 ? `꼭짓점 ${N}개를 찍으세요 (한 변은 길에 닿게)` : n < N - 1 ? `${n + 1}번째 점` : pv.why || (pv.ev?.note ? `${pv.ev.note} · 클릭하면 확정` : '클릭하면 확정');
    const follow = this.follow ? ' · 곡선 길 맞춤' : '';
    this.labels.set('plot', `<b>${t.name}${area ? ` ${Math.round(area)}㎡` : ''}</b><span>${msg}${sn}${follow} · Shift 직각 · Alt 스냅 끔 · Backspace·우클릭 한 점 취소 · Esc</span>`, pv.why ? 'ghost bad' : 'ghost', () => pos);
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
      this.labels.set('plot', `<b>${t.name}</b><span>빠른 그리기 · ${hit ? '눌러서 길을 따라 끌기' : '길 가장자리를 누르세요'} · 최소 ${this.plots.minArea(t.id)}㎡${splitTxt} · Esc 끝내기</span>`, hit ? 'ghost' : 'ghost bad', () => pos);
      return;
    }
    const area = this.drafts.reduce((s, d) => s + d.area, 0);
    const bad = this.drafts.find((d) => !d.ok);
    const each = this.drafts.length > 1 ? ` · ${this.drafts.length}필지 (${this.drafts.map((d) => Math.round(d.area)).join('/')}㎡)` : '';
    const how = this.phase === 'front' ? '놓으면 깊이 정하기' : '클릭해서 확정';
    this.labels.set('plot', `<b>${t.name} ${Math.round(area)}㎡</b><span>${bad ? bad.reason : how}${each} · 깊이 ${this.depth.toFixed(0)}m${splitTxt} · Esc 취소</span>`, bad ? 'ghost bad' : 'ghost', () => pos);
  }
}

/** 화면 아래 부지 막대: 종류 · [그리기 (4점)][빠른 그리기][곡선 길 맞춤] · (빠른 그리기) 자동 분할·폭 · 오버레이 */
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
      + PICKABLE_PLOTS.map((t) => `<button class="btn" data-p="${t.id}" title="최소 ${t.minArea}㎡">${t.name.replace(' 부지', '')}</button>`).join('')
      + `<span class="hud-sep"></span><button class="btn on" data-m="draw" title="꼭짓점 4개를 찍으면 닫혀서 확정">그리기 (4점)</button>`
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
 * 부지 고치기: 고른 부지의 꼭짓점 핸들 4개를 끈다 (구형 부지는 핸들 없음).
 * 스냅(이웃 부지 꼭짓점·변·길 가장자리, Alt = 끔), 길 변의 양 끝은 길을 따라 미끄러진다.
 * 끄는 동안 바뀐 모양·넓이·판정을 보여 주고, 놓을 때 되면 적용·안 되면 되돌린다
 * (볼록·꼬임 — 끌 때는 다시 정렬하지 않는다 — 최소 넓이·폭, 안의 건물이 밖으로 나가면 막음).
 */
export class PlotEditor {
  private plot: PlotState | null = null;
  private h: PlotHandle | null = null;
  private shape: PlotShape | null = null;
  private why = '';
  private at: P2 | null = null;
  /** 적용됨 (담장 다시 깔기 등) */
  onEdit: (id: number) => void = () => {};
  metersPerPx: (x: number, z: number) => number = () => 0.1;

  constructor(private cmd: FactionController, private plots: PlotSystem, private view: PlotRenderer, private terrain: Terrain, private labels: WorldLabels) {}

  get dragging() { return !!this.h; }

  /** 누름: 고른 부지의 꼭짓점 핸들 가까이면 잡는다 */
  press(id: number | null, x: number, z: number): boolean {
    const p = id ? this.plots.plot(id) : undefined;
    if (!p || p.auto) return false;
    const h = this.plots.handleAt(p, x, z);
    if (!h || h.kind !== 'v') return false;
    this.plot = p; this.h = h; this.shape = null; this.why = ''; this.at = null;
    return true;
  }

  move(x: number, z: number, alt = false) {
    const p = this.plot, h = this.h;
    if (!p || !h) return;
    let sn: DrawSnap | null = null;
    if (!alt) {
      const D = PLOT_RULES.draw, r = Math.max(D.snapMin, Math.min(D.snapMax, D.snapPx * this.metersPerPx(x, z)));
      sn = this.plots.snap(x, z, r, p.id);
      if (sn.kind !== 'none') { x = sn.x; z = sn.z; }
    }
    const sh = this.plots.dragged(p, h, x, z);
    const ev = this.plots.evaluateEdit(p, sh);
    this.shape = sh; this.why = ev.ok ? '' : ev.reason; this.at = ev.at ?? null;
    this.view.showDrafts([{ poly: sh.poly, ok: ev.ok }]);
    const hs = this.plots.handles(sh);
    this.view.showHandles(hs, hs.find((q) => q.kind === h.kind && q.i === h.i));
    const marks: { x: number; z: number; kind: DrawMark }[] = [];
    if (sn && sn.kind !== 'none' && sn.kind !== 'start') marks.push({ x: sn.x, z: sn.z, kind: sn.kind });
    if (this.at) marks.push({ x: this.at[0], z: this.at[1], kind: 'bad' });
    this.view.showMarks(marks);
    const pos = new THREE.Vector3(x, this.terrain.heightAt(x, z) + 3, z);
    this.labels.set('plotedit', `<b>${Math.round(ev.area)}㎡</b><span>꼭짓점${this.why ? ` · ${this.why}` : ''}</span>`, this.why ? 'ghost bad' : 'ghost', () => pos);
  }

  release() {
    const p = this.plot;
    if (!p || !this.h) return;
    const sh = this.shape, why = this.why, at = this.at;
    this.plot = null; this.h = null; this.shape = null;
    this.labels.remove('plotedit');
    this.view.hideDrafts();
    this.view.showMarks([]);
    if (sh && !why) { this.cmd.setPlotShape(p.id, sh); this.onEdit(p.id); }
    else {
      this.view.select(this.view.selected);
      if (why) {
        const [x, z] = at ?? sh?.verts[0] ?? p.verts[0];
        this.labels.flash(`<b>${why}</b>`, 'warn', new THREE.Vector3(x, this.terrain.heightAt(x, z) + 3, z), 1.8);
      }
    }
  }
}
