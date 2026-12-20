import * as THREE from 'three';
import { bboxOf, pointInPoly, polyCapsules, polysOverlap, wrapAngle, type P2 } from '../core/geom';
import { settings } from '../core/Settings';
import { PIT } from '../data/quarryPit';
import { pitCorners, pitL, pitW, stairGeom } from '../entities/Pit';
import { PolyOverlay } from '../render/PolyOverlay';
import type { Occupancy } from '../systems/Occupancy';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

const DEG = Math.PI / 180;

/** 놓을 구덩이 (확정하면 main이 PitSystem.create로) */
export interface PitDraft { x: number; z: number; rot: number; w: number; d: number; stair: number; rimY: number }

/**
 * 채석 구덩이 놓기 — 채석장과 한 세트.
 * - 채석장을 놓으면 바로 구덩이 고스트가 마우스를 따른다 (채석장에서 PIT.maxDist 안, 점선으로 이음)
 * - 클릭: 그 자리에 고정 → 네 변 핸들을 끌어 크기(최소~최대), 안쪽을 끌어 옮기기, 바깥 클릭은 거기로 다시 고정
 * - R / Shift+R 회전 (설정 단위), T 계단 벽 바꾸기 (기본: 채석장 쪽 벽)
 * - Enter 또는 안쪽 클릭 = 확정 (그때 채석장도 확정), Esc / 우클릭 = 둘 다 취소
 */
export class PitTool {
  active = false;
  /** 다시 놓기: 이미 있는 채석장 (null = 새 채석장과 한 세트) */
  quarryUid: number | null = null;
  private q: { x: number; z: number; polys: P2[][] } | null = null;
  private dft: PitDraft = { x: 0, z: 0, rot: 0, w: PIT.size.def[0], d: PIT.size.def[1], stair: 0, rimY: 0 };
  private pinned = false;
  private manualStair = false;
  private drag: { kind: 'move' | 'edge'; edge: number; moved: boolean; ox: number; oz: number } | null = null;
  private overlay: PolyOverlay;
  private line: THREE.Line;
  private why: string | null = null;
  onConfirm: (d: PitDraft) => void = () => {};
  onCancel: () => void = () => {};

  constructor(private terrain: Terrain, private occ: Occupancy, private labels: WorldLabels, scene: THREE.Object3D) {
    this.overlay = new PolyOverlay(terrain, 0.15, 0.3);
    this.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.6, gapSize: 0.35, depthTest: false, transparent: true }));
    this.line.renderOrder = 5;
    this.line.frustumCulled = false;
    scene.add(this.overlay.group, this.line);
    this.hideAll();
  }

  /** 채석장(가운데·몸채 다각형) 옆에 구덩이 놓기 시작 */
  start(qx: number, qz: number, polys: P2[][], rot: number) {
    this.q = { x: qx, z: qz, polys };
    this.dft = { x: qx, z: qz + 10, rot, w: PIT.size.def[0], d: PIT.size.def[1], stair: 0, rimY: 0 };
    this.pinned = false;
    this.manualStair = false;
    this.drag = null;
    this.active = true;
    this.refresh();
  }

  cancel() {
    if (!this.active) return;
    this.active = false;
    this.hideAll();
    this.onCancel();
  }

  private finish() {
    this.active = false;
    this.hideAll();
  }

  private hideAll() {
    this.overlay.group.visible = false;
    this.line.visible = false;
    this.labels.remove('pitghost');
  }

  get dragging() { return !!this.drag; }

  key(e: KeyboardEvent): boolean {
    if (!this.active) return false;
    if (e.code === 'Escape') { this.cancel(); return true; }
    if (e.code === 'Enter') { this.confirm(); return true; }
    if (e.code === 'KeyR') {
      e.preventDefault();
      const step = (settings.rotStep || 15) * DEG;
      this.dft.rot = wrapAngle(this.dft.rot + (e.shiftKey ? step : -step));
      this.refresh();
      return true;
    }
    if (e.code === 'KeyT' || e.code === 'Tab') {
      e.preventDefault();
      this.dft.stair = (this.dft.stair + 1) % 4;
      this.manualStair = true;
      this.refresh();
      return true;
    }
    return false;
  }

  /** 마우스 이동 */
  move(p: THREE.Vector3 | null) {
    if (!this.active || !p || !this.q) return;
    if (this.drag) {
      this.drag.moved = this.drag.moved || Math.hypot(p.x - this.drag.ox, p.z - this.drag.oz) > 0.3;
      if (this.drag.kind === 'move') { this.dft.x = p.x; this.dft.z = p.z; this.clampDist(); }
      else this.resize(this.drag.edge, p.x, p.z);
      this.refresh();
      return;
    }
    if (this.pinned) { this.refresh(); return; }
    this.dft.x = Math.round(p.x * 2) / 2;
    this.dft.z = Math.round(p.z * 2) / 2;
    this.clampDist();
    this.refresh();
  }

  /** 누름: 고정한 뒤 핸들·안쪽이면 끌기 시작 (true = 처리함) */
  press(x: number, z: number): boolean {
    if (!this.active || !this.pinned) return false;
    const k = this.handleAt(x, z);
    if (k >= 0) { this.drag = { kind: 'edge', edge: k, moved: false, ox: x, oz: z }; return true; }
    const [lx, lz] = pitL(this.dft, x, z);
    if (Math.abs(lx) < this.dft.w / 2 && Math.abs(lz) < this.dft.d / 2) { this.drag = { kind: 'move', edge: -1, moved: false, ox: x, oz: z }; return true; }
    return false;
  }

  release() {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = null;
    // 안쪽을 끌지 않고 눌렀다 뗌 = 확정
    if (d.kind === 'move' && !d.moved) this.confirm();
    else this.refresh();
  }

  /** 클릭 (끌기 아님): 처음 = 고정, 고정 뒤 바깥 = 거기로 다시 고정 */
  click(x: number, z: number) {
    if (!this.active) return;
    this.dft.x = Math.round(x * 2) / 2;
    this.dft.z = Math.round(z * 2) / 2;
    this.clampDist();
    this.pinned = true;
    this.refresh();
  }

  private confirm() {
    if (!this.active) return;
    this.refresh();
    if (this.why) { this.labels.flash(`<b>${this.why}</b>`, 'warn', this.labelPos(), 1.6); return; }
    const d = { ...this.dft };
    this.finish();
    this.onConfirm(d);
  }

  private clampDist() {
    if (!this.q) return;
    const dx = this.dft.x - this.q.x, dz = this.dft.z - this.q.z, L = Math.hypot(dx, dz);
    if (L > PIT.maxDist) { this.dft.x = this.q.x + (dx / L) * PIT.maxDist; this.dft.z = this.q.z + (dz / L) * PIT.maxDist; }
  }

  /** 변 핸들 (로컬: 0 +z, 1 −z, 2 +x, 3 −x) */
  private handles(): P2[] {
    const a = this.dft.w / 2, b = this.dft.d / 2;
    return ([[0, b], [0, -b], [a, 0], [-a, 0]] as P2[]).map(([x, z]) => pitW(this.dft, x, z));
  }

  private handleAt(x: number, z: number) {
    const hs = this.handles();
    let best = -1, bd = PIT.handlePick;
    hs.forEach(([hx, hz], i) => { const d = Math.hypot(hx - x, hz - z); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  /** 한 변을 끌어 크기 바꾸기 (맞은편 변은 그대로) */
  private resize(edge: number, x: number, z: number) {
    const D = this.dft, S = PIT.size;
    const [lx, lz] = pitL(D, x, z);
    const alongZ = edge < 2;
    const sgn = edge % 2 === 0 ? 1 : -1;
    const half = alongZ ? D.d / 2 : D.w / 2;
    const fixed = -sgn * half;
    const want = (alongZ ? lz : lx) - fixed;
    const size = Math.max(alongZ ? S.min[1] : S.min[0], Math.min(alongZ ? S.max[1] : S.max[0], Math.abs(want)));
    const size2 = Math.round(size * 2) / 2;
    const mid = fixed + sgn * size2 / 2;
    const [cx, cz] = pitW(D, alongZ ? 0 : mid, alongZ ? mid : 0);
    D.x = cx; D.z = cz;
    if (alongZ) D.d = size2; else D.w = size2;
  }

  /** 채석장 쪽 벽 */
  private autoStair() {
    if (!this.q || this.manualStair) return;
    const [lx, lz] = pitL(this.dft, this.q.x, this.q.z);
    if (Math.abs(lz) / this.dft.d >= Math.abs(lx) / this.dft.w) this.dft.stair = lz > 0 ? 0 : 1;
    else this.dft.stair = lx > 0 ? 2 : 3;
  }

  private corners(pad = 0): P2[] {
    return pitCorners({ w: this.dft.w + pad * 2, d: this.dft.d + pad * 2 }).map(([x, z]) => pitW(this.dft, x, z));
  }

  /** 이 자리에 놓을 수 있는가 (시험 장면용 — 지금 상태를 바꾸지 않는다) */
  check(qx: number, qz: number, polys: P2[][], d: PitDraft): string | null {
    const sq = this.q, sd = this.dft;
    this.q = { x: qx, z: qz, polys };
    this.dft = d;
    const why = this.validate();
    this.q = sq; this.dft = sd;
    return why;
  }

  /** 놓을 수 있는가 (안 되면 까닭) */
  private validate(): string | null {
    const D = this.dft;
    if (!this.q) return '채석장이 없음';
    if (Math.hypot(D.x - this.q.x, D.z - this.q.z) > PIT.maxDist + 0.01) return `채석장에서 ${PIT.maxDist}m 안에`;
    const poly = this.corners(0.6);
    const box = bboxOf(poly);
    for (const c of this.q.polys) if (polysOverlap(poly, c)) return '채석장과 겹침';
    for (const s of this.occ.index.query(box, ['core', 'wall', 'road', 'plot'])) {
      if (s.kind === 'road' || s.kind === 'wall') { if (polyCapsules(poly, s.pts, (s.r ?? 1) + 0.2, s.closed)) return s.kind === 'road' ? '길과 겹침' : '담장과 겹침'; continue; }
      if (polysOverlap(poly, s.pts)) return s.kind === 'plot' ? '부지와 겹침' : '건물·구덩이와 겹침';
    }
    const hs = this.corners(0).map(([x, z]) => this.terrain.heightAt(x, z));
    hs.push(this.terrain.heightAt(D.x, D.z));
    if (Math.max(...hs) - Math.min(...hs) > PIT.placeMaxRise) return '땅이 너무 비탈짐';
    for (const [x, z] of [...this.corners(0), [D.x, D.z] as P2]) if (this.terrain.isWater(x, z)) return '물 위에는 팔 수 없음';
    D.rimY = Math.min(...hs);
    return null;
  }

  private labelPos() {
    return new THREE.Vector3(this.dft.x, this.terrain.heightAt(this.dft.x, this.dft.z) + 2.2, this.dft.z);
  }

  private refresh() {
    if (!this.active || !this.q) return;
    this.autoStair();
    this.why = this.validate();
    const ok = !this.why;
    const D = this.dft;
    const shapes: { pts: P2[]; color: number; fill: boolean; opacity?: number }[] = [
      { pts: this.corners(0), color: ok ? 0x7fd18b : 0xe0604c, fill: true },
      { pts: this.corners(PIT.fence.off), color: ok ? 0xe8d9a0 : 0xe0604c, fill: false },
    ];
    // 계단 자리
    const st = stairGeom(D, PIT.depth);
    const hw = st.width / 2;
    const sp: P2[] = [
      [st.top[0] - st.t[0] * hw, st.top[1] - st.t[1] * hw], [st.top[0] + st.t[0] * hw, st.top[1] + st.t[1] * hw],
      [st.bot[0] + st.t[0] * hw, st.bot[1] + st.t[1] * hw], [st.bot[0] - st.t[0] * hw, st.bot[1] - st.t[1] * hw],
    ];
    shapes.push({ pts: sp.map(([x, z]) => pitW(D, x, z)), color: 0x8fc3ff, fill: true });
    // 크기 핸들 (고정한 뒤)
    if (this.pinned) for (const [hx, hz] of this.handles()) {
      const r = 0.35;
      shapes.push({ pts: [[hx - r, hz - r], [hx + r, hz - r], [hx + r, hz + r], [hx - r, hz + r]], color: 0xffffff, fill: true });
    }
    this.overlay.set(shapes);
    this.overlay.group.visible = true;
    // 채석장 ↔ 구덩이 점선
    const t = this.terrain;
    const pts = [new THREE.Vector3(this.q.x, t.heightAt(this.q.x, this.q.z) + 0.4, this.q.z), new THREE.Vector3(D.x, t.heightAt(D.x, D.z) + 0.4, D.z)];
    this.line.geometry.setFromPoints(pts);
    this.line.computeLineDistances();
    (this.line.material as THREE.LineDashedMaterial).color.set(ok ? 0xf0e6b8 : 0xe8a060);
    this.line.visible = true;
    const dist = Math.hypot(D.x - this.q.x, D.z - this.q.z);
    const hint = this.pinned ? '변 끌기: 크기 · 안쪽 끌기: 옮기기 · 안쪽 클릭/Enter: 확정' : '클릭: 자리 고정';
    const html = `<b>채석 구덩이</b> ${D.w}×${D.d}m · 채석장에서 ${dist.toFixed(0)}m${ok ? '' : ` · <b class="bp-full">${this.why}</b>`}<br><span class="muted">${hint} · R 회전 · T 계단 벽 · Esc 취소</span>`;
    const pos = this.labelPos();
    this.labels.set('pitghost', html, ok ? 'ghost' : 'ghost warn', () => pos);
  }

  /** 핸들 위인가 (커서·카메라 끌기 막기) */
  over(x: number, z: number) {
    if (!this.active || !this.pinned) return false;
    return this.handleAt(x, z) >= 0 || pointInPoly(x, z, this.corners(0));
  }
}
