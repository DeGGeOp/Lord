import * as THREE from 'three';
import { PLOT_RULES, plotType } from '../data/plots';
import type { P2, PlotState } from '../entities/Plot';
import type { PlotDraft, PlotHandle, PlotSystem } from '../systems/PlotSystem';
import type { Terrain } from '../world/Terrain';
import { PolyOverlay } from './PolyOverlay';

/**
 * 부지 그리기.
 * - 경계: 바닥에 옅은 선 (지형을 따라) + 꼭짓점 말뚝
 * - 오버레이(켜기/끄기): 종류별 색 다각형
 * - 고른 부지는 옅게 칠하고, 고칠 수 있으면 꼭짓점(큰)·변 가운데(작은) 핸들
 * - 그리는 중인 부지 후보 (초록 = 가능, 빨강 = 불가), 자유 그리기 꺾은선
 */
export class PlotRenderer {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private stakes: THREE.InstancedMesh;
  private overlay: PolyOverlay;
  private sel: PolyOverlay;
  private drafts: PolyOverlay;
  private handleMesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  overlayOn = false;
  selected: number | null = null;

  constructor(private terrain: Terrain, private plots: PlotSystem) {
    const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false });
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat);
    this.lines.renderOrder = 4;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.stakes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x7a5a3a }), 4096);
    this.stakes.count = 0;
    this.stakes.castShadow = true;
    this.stakes.frustumCulled = false;
    this.group.add(this.stakes);
    this.overlay = new PolyOverlay(terrain, PLOT_RULES.lineLift - 0.06, PLOT_RULES.overlayOpacity, true);
    this.overlay.group.visible = false;
    this.sel = new PolyOverlay(terrain, PLOT_RULES.lineLift - 0.06, 0.22, true);
    this.drafts = new PolyOverlay(terrain, PLOT_RULES.lineLift, 0.3, false);
    this.group.add(this.overlay.group, this.sel.group, this.drafts.group);
    const hm = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true });
    this.handleMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), hm, 512);
    this.handleMesh.count = 0;
    this.handleMesh.renderOrder = 7;
    this.handleMesh.frustumCulled = false;
    this.group.add(this.handleMesh);
  }

  private y(x: number, z: number) { return Math.max(this.terrain.heightAt(x, z), 0.05) + PLOT_RULES.lineLift; }

  /** 경계 꺾은선을 1m 간격으로 지형에 붙여 선분으로 */
  private outline(poly: P2[], color: THREE.Color, pos: number[], col: number[]) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let k = 0; k < n; k++) {
        const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n;
        const x1 = ax + ((bx - ax) * (k + 1)) / n, z1 = az + ((bz - az) * (k + 1)) / n;
        pos.push(x0, this.y(x0, z0), z0, x1, this.y(x1, z1), z1);
        col.push(color.r, color.g, color.b, color.r, color.g, color.b);
      }
    }
  }

  /** 부지가 바뀜 */
  changed() {
    const pos: number[] = [], col: number[] = [];
    const c = new THREE.Color();
    let ns = 0;
    for (const p of this.plots.plots) {
      c.set(plotType(p.type).color).lerp(new THREE.Color(0xffffff), 0.35);
      this.outline(p.poly, c, pos, col);
      for (const [x, z] of p.verts) {
        if (ns >= this.stakes.instanceMatrix.count) break;
        this.m.makeScale(1, PLOT_RULES.stakeHeight, 1).setPosition(x, this.terrain.heightAt(x, z), z);
        this.stakes.setMatrixAt(ns++, this.m);
      }
    }
    this.lines.geometry.dispose();
    this.lines.geometry = new THREE.BufferGeometry();
    this.lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.lines.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.stakes.count = ns;
    this.stakes.instanceMatrix.needsUpdate = true;
    this.overlay.set(this.plots.plots.map((p) => ({ pts: p.poly, color: plotType(p.type).color, fill: true })));
    this.select(this.selected);
  }

  setOverlay(on: boolean) { this.overlayOn = on; this.overlay.group.visible = on; this.sel.group.visible = !on; }

  select(id: number | null) {
    this.selected = id;
    const p = id ? this.plots.plot(id) : undefined;
    this.sel.set(p ? [{ pts: p.poly, color: plotType(p.type).color, fill: true }] : []);
    this.sel.group.visible = !this.overlayOn;
    this.showHandles(p && !p.auto ? this.plots.handles(p) : []);
  }

  /** 편집 핸들 (꼭짓점은 크게, 변 가운데는 작게; active = 잡고 있는 것) */
  showHandles(hs: PlotHandle[], active?: PlotHandle | null) {
    const col = new THREE.Color();
    let n = 0;
    for (const h of hs) {
      if (n >= 512) break;
      const r = h.kind === 'v' ? 0.32 : 0.22;
      this.m.makeScale(r, r, r).setPosition(h.x, this.y(h.x, h.z) + 0.15, h.z);
      this.handleMesh.setMatrixAt(n, this.m);
      const on = active && active.kind === h.kind && active.i === h.i;
      this.handleMesh.setColorAt(n, col.setHex(on ? 0xffd34a : h.kind === 'v' ? 0xf4ecd8 : 0x9fd0ff));
      n++;
    }
    this.handleMesh.count = n;
    this.handleMesh.instanceMatrix.needsUpdate = true;
    if (this.handleMesh.instanceColor) this.handleMesh.instanceColor.needsUpdate = true;
  }

  /** 그리는 중인 부지 후보 */
  showDrafts(drafts: (Pick<PlotDraft, 'poly' | 'ok'>)[]) {
    this.drafts.set(drafts.map((d) => ({ pts: d.poly, color: d.ok ? 0x9be08a : 0xe0604a, fill: true })));
    this.drafts.group.visible = drafts.length > 0;
  }

  /** 자유 그리기: 찍은 점들 + 커서까지 (닫히면 채움) */
  showFree(pts: P2[], ok: boolean, closed: boolean) {
    this.drafts.set(pts.length ? [{ pts, color: ok ? 0x9be08a : 0xe0604a, fill: closed && pts.length >= 3, open: !closed }] : []);
    this.drafts.group.visible = pts.length > 0;
    this.showHandles(pts.map(([x, z], i) => ({ kind: 'v' as const, i, x, z })));
  }

  hideDrafts() { this.drafts.group.visible = false; }

  /** 부지 가운데 (라벨 위치) */
  static center(p: PlotState): P2 {
    let x = 0, z = 0;
    for (const q of p.poly) { x += q[0]; z += q[1]; }
    return [x / p.poly.length, z / p.poly.length];
  }
}
