import * as THREE from 'three';
import { PLOT_RULES, plotType } from '../data/plots';
import type { P2, PlotState } from '../entities/Plot';
import type { PlotDraft, PlotSystem } from '../systems/PlotSystem';
import type { Occupancy } from '../systems/Occupancy';
import type { Terrain } from '../world/Terrain';

/**
 * 부지 그리기.
 * - 경계: 바닥에 옅은 선 (지형을 따라) + 모서리 말뚝
 * - 오버레이(켜기/끄기): 종류별 색 칸
 * - 고른 부지는 칸을 옅게 칠한다
 * - 그리는 중인 부지 후보 (초록 = 가능, 빨강 = 불가)
 */
export class PlotRenderer {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private stakes: THREE.InstancedMesh;
  private overlay: THREE.Mesh;
  private sel: THREE.Mesh;
  private draftLines: THREE.LineSegments;
  private draftCells: THREE.Mesh;
  private m = new THREE.Matrix4();
  overlayOn = false;
  selected: number | null = null;

  constructor(private terrain: Terrain, private plots: PlotSystem, private occ: Occupancy) {
    const lineMat = () => new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false });
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat());
    this.lines.renderOrder = 4;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.stakes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x7a5a3a }), 4096);
    this.stakes.count = 0;
    this.stakes.castShadow = true;
    this.stakes.frustumCulled = false;
    this.group.add(this.stakes);
    const cellMat = (op: number) => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: op, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    this.overlay = new THREE.Mesh(new THREE.BufferGeometry(), cellMat(PLOT_RULES.overlayOpacity));
    this.overlay.renderOrder = 3;
    this.overlay.visible = false;
    this.overlay.frustumCulled = false;
    this.group.add(this.overlay);
    this.sel = new THREE.Mesh(new THREE.BufferGeometry(), cellMat(0.22));
    this.sel.renderOrder = 3;
    this.sel.frustumCulled = false;
    this.group.add(this.sel);
    this.draftLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
    this.draftLines.renderOrder = 6;
    this.draftLines.frustumCulled = false;
    this.group.add(this.draftLines);
    this.draftCells = new THREE.Mesh(new THREE.BufferGeometry(), cellMat(0.35));
    this.draftCells.renderOrder = 3;
    this.draftCells.frustumCulled = false;
    this.group.add(this.draftCells);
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

  /** 칸 사각형들 */
  private cells(list: { cells: number[]; color: THREE.Color }[]): THREE.BufferGeometry {
    const pos: number[] = [], col: number[] = [];
    const h = this.occ.cell / 2 - 0.05;
    for (const { cells, color } of list)
      for (const c of cells) {
        const [x, z] = this.occ.center(c);
        const p = [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]].map(([a, b]) => [a, this.y(a, b) - 0.06, b]);
        pos.push(...p[0], ...p[2], ...p[1], ...p[0], ...p[3], ...p[2]);
        for (let k = 0; k < 6; k++) col.push(color.r, color.g, color.b);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  }

  /** 모서리: 많이 꺾이는 꼭짓점 */
  private corners(poly: P2[]): P2[] {
    const out: P2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[(i + poly.length - 1) % poly.length], b = poly[i], c = poly[(i + 1) % poly.length];
      const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
      const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
      if (lu < 1e-3 || lv < 1e-3) continue;
      if ((ux * vx + uz * vz) / (lu * lv) < Math.cos(Math.PI / 6)) out.push(b);
    }
    return out;
  }

  /** 부지가 바뀜 */
  changed() {
    const pos: number[] = [], col: number[] = [];
    const c = new THREE.Color();
    let ns = 0;
    for (const p of this.plots.plots) {
      c.set(plotType(p.type).color).lerp(new THREE.Color(0xffffff), 0.35);
      this.outline(p.poly, c, pos, col);
      for (const [x, z] of this.corners(p.poly)) {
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
    this.overlay.geometry.dispose();
    this.overlay.geometry = this.cells(this.plots.plots.map((p) => ({ cells: this.plots.cellsOf(p.id), color: new THREE.Color(plotType(p.type).color) })));
    this.select(this.selected);
  }

  setOverlay(on: boolean) { this.overlayOn = on; this.overlay.visible = on; }

  select(id: number | null) {
    this.selected = id;
    const p = id ? this.plots.plot(id) : undefined;
    this.sel.geometry.dispose();
    this.sel.geometry = p ? this.cells([{ cells: this.plots.cellsOf(p.id), color: new THREE.Color(plotType(p.type).color) }]) : new THREE.BufferGeometry();
    this.sel.visible = !!p && !this.overlayOn;
  }

  /** 그리는 중인 부지 후보 */
  showDrafts(drafts: PlotDraft[]) {
    const pos: number[] = [], col: number[] = [];
    const ok = new THREE.Color(0x9be08a), bad = new THREE.Color(0xe0604a);
    for (const d of drafts) this.outline(d.poly, d.ok ? ok : bad, pos, col);
    this.draftLines.geometry.dispose();
    this.draftLines.geometry = new THREE.BufferGeometry();
    this.draftLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.draftLines.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.draftCells.geometry.dispose();
    this.draftCells.geometry = this.cells(drafts.map((d) => ({ cells: d.cells, color: d.ok ? ok : bad })));
    this.draftLines.visible = this.draftCells.visible = drafts.length > 0;
  }

  hideDrafts() { this.draftLines.visible = this.draftCells.visible = false; }

  /** 부지 가운데 (라벨 위치) */
  static center(p: PlotState): P2 {
    let x = 0, z = 0;
    for (const q of p.poly) { x += q[0]; z += q[1]; }
    return [x / p.poly.length, z / p.poly.length];
  }
}
