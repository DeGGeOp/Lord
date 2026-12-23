import * as THREE from 'three';
import { FOREST } from '../data/forestry';
import type { ResourceNode } from '../entities/ResourceNode';
import { AreaRing } from '../render/AreaRing';
import { mature } from '../systems/Forest';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/**
 * 벌목 구역 설정: 원 안을 끌면 가운데가, 가장자리 핸들을 끌면 반지름이 바뀐다 (최소 FOREST.area.minRadius, 최대 없음).
 * 편집 중엔 원 안의 벨 수 있는 나무를 강조하고 수를 보인다. 벌목장에서 멀면 경고.
 * Enter 또는 원 바깥 클릭 = 확정, Esc = 취소.
 */
export class AreaTool {
  active = false;
  private uid = -1;
  private home: [number, number] = [0, 0];
  private c: [number, number] = [0, 0];
  private r = 10;
  private drag: { kind: 'move' | 'edge'; dx: number; dz: number } | null = null;
  private ring: AreaRing;
  private handle: THREE.Mesh;
  onConfirm: (uid: number, center: [number, number], r: number) => void = () => {};
  onEnd: () => void = () => {};
  /** 강조할 나무 (null = 끔) */
  highlight: (list: ResourceNode[] | null) => void = () => {};
  /** 구역 종류: 벌목(나무) / 흙채취(칸) */
  mode: 'tree' | 'soil' = 'tree';
  /** 흙채취 구역 칸: 팔 수 있는 칸 수·남은 흙, 칸 표시 목록 (main이 GatherSystem.soilCells로 잇는다) */
  soilCells: (uid: number, c: [number, number], r: number) => { cells: number; left: number; bad: number; marks: { x: number; z: number; color: number; hatch: boolean }[] } = () => ({ cells: 0, left: 0, bad: 0, marks: [] });

  constructor(private terrain: Terrain, private nodes: ResourceNode[], private labels: WorldLabels, scene: THREE.Object3D) {
    this.ring = new AreaRing(terrain, 0xffe27a);
    this.handle = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 }));
    this.handle.renderOrder = 6;
    this.handle.visible = false;
    scene.add(this.ring.group, this.handle);
  }

  start(uid: number, home: [number, number], center: [number, number], r: number, mode: 'tree' | 'soil' = 'tree') {
    this.uid = uid;
    this.mode = mode;
    this.home = home;
    this.c = [center[0], center[1]];
    this.r = r;
    this.active = true;
    this.drag = null;
    this.refresh();
  }

  get dragging() { return !!this.drag; }

  key(e: KeyboardEvent): boolean {
    if (!this.active) return false;
    if (e.code === 'Escape') { this.end(); return true; }
    if (e.code === 'Enter') { this.confirm(); return true; }
    return false;
  }

  /** 핸들 집는 거리: 화면 픽셀 → 대략의 m (카메라 거리) */
  pickTol = () => 1.2;

  press(x: number, z: number): boolean {
    if (!this.active) return false;
    const [hx, hz] = this.handlePos();
    const d = Math.hypot(x - this.c[0], z - this.c[1]);
    if (Math.hypot(x - hx, z - hz) < this.pickTol() * 1.4 || Math.abs(d - this.r) < this.pickTol()) {
      this.drag = { kind: 'edge', dx: 0, dz: 0 };
      return true;
    }
    if (d < this.r) { this.drag = { kind: 'move', dx: x - this.c[0], dz: z - this.c[1] }; return true; }
    return false;
  }

  move(p: THREE.Vector3 | null) {
    if (!this.active || !this.drag || !p) return;
    if (this.drag.kind === 'move') this.c = [p.x - this.drag.dx, p.z - this.drag.dz];
    else this.r = Math.max(FOREST.area.minRadius, Math.round(Math.hypot(p.x - this.c[0], p.z - this.c[1]) * 2) / 2);
    this.refresh();
  }

  release() { if (this.drag) { this.drag = null; this.refresh(); } }

  /** 끌지 않은 클릭: 원 바깥이면 확정 */
  click(x: number, z: number) {
    if (!this.active) return;
    if (Math.hypot(x - this.c[0], z - this.c[1]) > this.r + this.pickTol()) this.confirm();
  }

  private confirm() {
    if (!this.active) return;
    this.onConfirm(this.uid, [this.c[0], this.c[1]], this.r);
    this.end();
  }

  /** 구역 편집 끝 (Esc · 입력 모드 초기화) */
  cancel() { if (this.active) this.end(); }

  private end() {
    this.active = false;
    this.drag = null;
    this.ring.hide();
    this.handle.visible = false;
    this.highlight(null);
    this.labels.remove('areaedit');
    this.onEnd();
  }

  private handlePos(): [number, number] {
    // 벌목장 반대쪽 가장자리 (보기 쉬운 곳)
    let a = Math.atan2(this.c[1] - this.home[1], this.c[0] - this.home[0]);
    if (Math.hypot(this.c[0] - this.home[0], this.c[1] - this.home[1]) < 0.5) a = 0;
    return [this.c[0] + Math.cos(a) * this.r, this.c[1] + Math.sin(a) * this.r];
  }

  /** 원 안 벨 수 있는 나무 */
  trees(): ResourceNode[] {
    const [cx, cz] = this.c, r = this.r;
    return this.nodes.filter((n) => mature(n) && Math.abs(n.x - cx) <= r && Math.abs(n.z - cz) <= r && Math.hypot(n.x - cx, n.z - cz) <= r);
  }

  private refresh() {
    if (this.mode === 'soil') { this.refreshSoil(); return; }
    const list = this.trees();
    this.ring.show(this.c[0], this.c[1], this.r, []);
    this.highlight(list);
    const [hx, hz] = this.handlePos();
    this.handle.position.set(hx, this.terrain.heightAt(hx, hz) + 0.45, hz);
    this.handle.visible = true;
    const far = Math.hypot(this.c[0] - this.home[0], this.c[1] - this.home[1]) - this.r > FOREST.area.farDist;
    const html = `<b>벌목 구역</b> 반경 ${this.r}m · 벨 나무 ${list.length}그루${far ? '<br><b class="bp-full">멀어서 운반 시간이 깁니다</b>' : ''}${list.length ? '' : '<br><b class="bp-full">구역에 벨 나무가 없음</b>'}<br><span class="muted">안쪽 끌기: 옮기기 · 가장자리 끌기: 크기 · Enter/바깥 클릭: 확정 · Esc: 취소</span>`;
    const pos = new THREE.Vector3(this.c[0], this.terrain.heightAt(this.c[0], this.c[1]) + 3, this.c[1]);
    this.labels.set('areaedit', html, far || !list.length ? 'ghost warn' : 'ghost', () => pos);
  }

  /** 흙채취 구역: 제외 칸(길·건물·부지·물·구덩이)을 빗금으로, 팔 칸 수와 남은 흙 */
  private refreshSoil() {
    const s = this.soilCells(this.uid, this.c, this.r);
    this.ring.show(this.c[0], this.c[1], this.r, []);
    this.ring.cells(s.marks);
    this.highlight(null);
    const [hx, hz] = this.handlePos();
    this.handle.position.set(hx, this.terrain.heightAt(hx, hz) + 0.45, hz);
    this.handle.visible = true;
    const far = Math.hypot(this.c[0] - this.home[0], this.c[1] - this.home[1]) - this.r > FOREST.area.farDist;
    const html = `<b>채취 구역</b> 반경 ${this.r}m · 팔 수 있는 칸 ${s.cells} · 남은 흙 ${Math.floor(s.left)}${s.bad ? `<br><span class="muted">빗금 칸 ${s.bad}: 길·건물·부지·물가라 파지 않음</span>` : ''}${far ? '<br><b class="bp-full">멀어서 운반 시간이 깁니다</b>' : ''}${s.cells ? '' : '<br><b class="bp-full">채취 구역의 흙이 다했음</b>'}<br><span class="muted">안쪽 끌기: 옮기기 · 가장자리 끌기: 크기 · Enter/바깥 클릭: 확정 · Esc: 취소</span>`;
    const pos = new THREE.Vector3(this.c[0], this.terrain.heightAt(this.c[0], this.c[1]) + 3, this.c[1]);
    this.labels.set('areaedit', html, far || !s.cells ? 'ghost warn' : 'ghost', () => pos);
  }
}
