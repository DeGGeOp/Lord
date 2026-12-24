import * as THREE from 'three';
import type { PlotState } from '../entities/Plot';
import type { LandSystem } from '../systems/LandSystem';
import { area as polyArea } from '../core/geom';
import type { Terrain } from '../world/Terrain';

type P2 = [number, number];

/**
 * 땅 나눠 주기 도구 (논·밭 부지 패널에서 켠다).
 * - 4점: 밭 안을 네 번 눌러 네모를 그린다. 넓이가 실시간으로 보인다 (겹침·밖·너무 작음은 빨강).
 * - 한 줄 자르기: 밭을 가로지르는 두 점을 누르고, 가질 쪽을 한 번 더 누른다.
 * 다 그리면 onPicked → main이 가구 고르기 창을 띄운다. 우클릭 = 마지막 점 취소, Esc = 끄기.
 */
export class LandTool {
  active = false;
  mode: 'poly' | 'cut' = 'poly';
  private field: PlotState | null = null;
  private pts: P2[] = [];
  private hover: P2 | null = null;
  private line: THREE.Line;
  private fill: THREE.Mesh;
  private tip: HTMLDivElement;
  private mx = 0;
  private my = 0;
  onPicked: (field: PlotState, poly: P2[]) => void = () => {};
  onEnd: () => void = () => {};

  constructor(private terrain: Terrain, private land: LandSystem, scene: THREE.Object3D, root: HTMLElement) {
    this.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffe27a, depthTest: false, transparent: true }));
    this.line.renderOrder = 7;
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.25, depthTest: false, side: THREE.DoubleSide }));
    this.fill.renderOrder = 6;
    this.line.visible = this.fill.visible = false;
    scene.add(this.line, this.fill);
    this.tip = document.createElement('div');
    this.tip.className = 'land-tip hidden passthrough';
    root.appendChild(this.tip);
  }

  start(field: PlotState, mode: 'poly' | 'cut') {
    this.field = field; this.mode = mode; this.pts = []; this.hover = null; this.active = true;
    this.refresh();
  }

  cancel() { if (this.active) this.end(); }
  private end() {
    this.active = false; this.field = null; this.pts = [];
    this.line.visible = this.fill.visible = false;
    this.tip.classList.add('hidden');
    this.onEnd();
  }

  key(e: KeyboardEvent): boolean {
    if (!this.active) return false;
    if (e.code === 'Escape') { this.end(); return true; }
    return false;
  }

  /** 우클릭: 마지막 점 취소 (없으면 끄기) */
  undo(): boolean {
    if (!this.active) return false;
    if (this.pts.length) this.pts.pop(); else this.end();
    this.refresh();
    return true;
  }

  pointer(cx: number, cy: number) { this.mx = cx; this.my = cy; }
  move(p: THREE.Vector3 | null) {
    if (!this.active) return;
    this.hover = p ? [p.x, p.z] : null;
    this.refresh();
  }

  /** 지금 모양 (4점: 찍은 점 + 마우스 / 자르기: 두 점 뒤 마우스 쪽 조각) */
  private shape(): P2[] | null {
    const f = this.field;
    if (!f) return null;
    if (this.mode === 'poly') {
      const ps = this.hover && this.pts.length < 4 ? [...this.pts, this.hover] : [...this.pts];
      return ps.length >= 3 ? ps : null;
    }
    if (this.pts.length === 2 && this.hover) return this.land.cutPiece(f, this.pts[0], this.pts[1], this.hover);
    return null;
  }

  click(x: number, z: number) {
    if (!this.active || !this.field) return;
    const f = this.field;
    if (this.mode === 'poly') {
      this.pts.push([x, z]);
      if (this.pts.length === 4) {
        const why = this.land.check(f, this.pts);
        if (why) { this.pts.pop(); this.flash(why); return; }
        const poly = this.pts.slice();
        this.end();
        this.onPicked(f, poly);
        return;
      }
    } else {
      if (this.pts.length < 2) { this.pts.push([x, z]); this.refresh(); return; }
      const piece = this.land.cutPiece(f, this.pts[0], this.pts[1], [x, z]);
      const why = piece.length >= 3 ? this.land.check(f, piece) : '선이 밭을 가로지르지 않음';
      if (why) { this.flash(why); return; }
      this.end();
      this.onPicked(f, piece);
      return;
    }
    this.refresh();
  }

  private flashText = '';
  private flashUntil = 0;
  private flash(t: string) { this.flashText = t; this.flashUntil = performance.now() + 1800; this.refresh(); }

  private refresh() {
    if (!this.active || !this.field) return;
    const f = this.field;
    const shape = this.shape();
    const line: P2[] = this.mode === 'cut' && this.pts.length >= 1 ? [...this.pts, ...(this.pts.length === 1 && this.hover ? [this.hover] : [])] : [];
    const why = shape ? this.land.check(f, shape) : null;
    const ok = !!shape && !why;
    const col = ok ? 0x9fe07a : shape ? 0xff6a5a : 0xffe27a;
    // 선
    const ring = shape ? [...shape, shape[0]] : this.mode === 'poly' ? [...this.pts, ...(this.hover ? [this.hover] : [])] : line;
    const pos: number[] = [];
    for (const [x, z] of ring) pos.push(x, this.terrain.heightAt(x, z) + 0.25, z);
    if (shape && this.mode === 'cut') for (const [x, z] of this.pts) pos.push(x, this.terrain.heightAt(x, z) + 0.25, z);
    this.line.geometry.dispose();
    this.line.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    (this.line.material as THREE.LineBasicMaterial).color.setHex(col);
    this.line.visible = pos.length >= 6;
    // 채움 (부채꼴 삼각형 — 볼록에 가까운 모양이면 충분)
    if (shape) {
      const v: number[] = [];
      const h = (x: number, z: number) => this.terrain.heightAt(x, z) + 0.2;
      for (let i = 1; i + 1 < shape.length; i++) for (const [x, z] of [shape[0], shape[i], shape[i + 1]]) v.push(x, h(x, z), z);
      this.fill.geometry.dispose();
      this.fill.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      (this.fill.material as THREE.MeshBasicMaterial).color.setHex(col);
      this.fill.visible = true;
    } else this.fill.visible = false;
    // 넓이 · 까닭
    const area = shape ? Math.abs(polyArea(shape)) : 0;
    const hint = this.mode === 'poly' ? `밭 안을 ${4 - this.pts.length}번 더 누른다` : this.pts.length < 2 ? `자를 선의 ${this.pts.length ? '끝' : '시작'} 점` : '가질 쪽을 누른다';
    const flash = performance.now() < this.flashUntil ? `<br><b class="warn">${this.flashText}</b>` : '';
    this.tip.innerHTML = `${shape ? `<b>${Math.round(area)}㎡</b> · ` : ''}${why ? `<span class="warn">${why}</span>` : hint}${flash}<br><span class="muted">우클릭: 점 취소 · Esc: 끄기 · 나라 땅 ${Math.round(this.land.stateArea(f))}㎡</span>`;
    this.tip.style.left = `${this.mx + 16}px`;
    this.tip.style.top = `${this.my + 14}px`;
    this.tip.classList.remove('hidden');
  }
}
