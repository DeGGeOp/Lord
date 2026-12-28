import * as THREE from 'three';
import { PLOT_RULES, plotType } from '../data/plots';
import type { P2, PlotState } from '../entities/Plot';
import type { PlotDraft, PlotHandle, PlotSystem } from '../systems/PlotSystem';
import type { Terrain } from '../world/Terrain';
import { fillGeo, PolyOverlay, type OverlayPiece, type OverlayShape } from './PolyOverlay';

interface PlotPiece { type: string; poly: P2[]; verts: P2[]; ys: number[]; pos: number[]; col: number[]; fill?: OverlayPiece }
const samePoly = (a: readonly P2[], b: readonly P2[]) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);

/** 표시 고리 종류 */
export type DrawMark = 'start' | 'vertex' | 'edge' | 'road' | 'bad';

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
  /** 표시 점: 시작점 강조·스냅 대상·문제 위치 */
  private markMesh: THREE.InstancedMesh;
  /** 그리기 미리보기 (점선 닫는 변 포함) */
  private draw: PolyOverlay;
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
    this.markMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.18, 6, 20).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }), 16);
    this.markMesh.count = 0;
    this.markMesh.renderOrder = 8;
    this.markMesh.frustumCulled = false;
    this.group.add(this.markMesh);
    this.draw = new PolyOverlay(terrain, PLOT_RULES.lineLift + 0.02, 0.3, false);
    this.group.add(this.draw.group);
  }

  /**
   * 클릭 꼭짓점 그리기 미리보기.
   * line: 찍은 점 + 커서까지 (길 맞춤 변은 길 곡선), close: 커서 → 시작점 (점선), fill: 닫았다고 가정한 모양
   * bad: 막힌 변 (빨강), marks: 시작점 강조·스냅 표시·문제 위치
   */
  showDraw(o: { line: P2[]; close: P2[]; fill: P2[] | null; ok: boolean; bad?: P2[] | null; verts: P2[]; marks: { x: number; z: number; kind: DrawMark }[] }) {
    const ok = o.ok ? 0x9be08a : 0xe0604a;
    const shapes: OverlayShape[] = [];
    if (o.fill && o.fill.length >= 3) shapes.push({ pts: o.fill, color: ok, fill: true });
    if (o.line.length >= 2) shapes.push({ pts: o.line, color: ok, fill: false, open: true });
    // 점선: 0.6m 긋고 0.4m 띄움
    for (let i = 0; i < o.close.length - 1; i++) {
      const a = o.close[i], b = o.close[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t < L; t += 1) {
        const t1 = Math.min(L, t + 0.6);
        shapes.push({ pts: [[a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L], [a[0] + ((b[0] - a[0]) * t1) / L, a[1] + ((b[1] - a[1]) * t1) / L]], color: 0xf4ecd8, fill: false, open: true });
      }
    }
    if (o.bad && o.bad.length >= 2) shapes.push({ pts: o.bad, color: 0xff3020, fill: false, open: true });
    this.draw.set(shapes);
    this.draw.group.visible = true;
    this.drafts.group.visible = false;
    this.showHandles(o.verts.map(([x, z], i) => ({ kind: 'v' as const, i, x, z })));
    this.showMarks(o.marks);
  }

  hideDraw() { this.draw.group.visible = false; this.showMarks([]); }

  /** 표시 고리: 시작점(노랑·큼), 꼭짓점 스냅(주황), 변 스냅(하늘), 길 가장자리(초록), 문제(빨강·큼) */
  showMarks(ms: { x: number; z: number; kind: DrawMark }[]) {
    const col = new THREE.Color();
    const look: Record<DrawMark, [number, number]> = { start: [0.75, 0xffd34a], vertex: [0.45, 0xf0a040], edge: [0.45, 0x7fd8ff], road: [0.45, 0x8fe07a], bad: [0.9, 0xff3020] };
    let n = 0;
    for (const m of ms) {
      if (n >= 16) break;
      const [r, c] = look[m.kind];
      this.m.makeScale(r, r, r).setPosition(m.x, this.y(m.x, m.z) + 0.2, m.z);
      this.markMesh.setMatrixAt(n, this.m);
      this.markMesh.setColorAt(n, col.setHex(c));
      n++;
    }
    this.markMesh.count = n;
    this.markMesh.instanceMatrix.needsUpdate = true;
    if (this.markMesh.instanceColor) this.markMesh.instanceColor.needsUpdate = true;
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

  /** 부지마다 만들어 둔 조각 (모양이나 종류, 밑의 땅이 바뀐 부지만 다시 만든다) */
  private made = new Map<number, PlotPiece>();
  /** 마지막 갱신에서 다시 만든 부지 수 · 바닥 표시를 다시 만든 부지 수 (성능 예산 시험) */
  readonly rebuilt = { line: 0, fill: 0 };

  /** 부지가 바뀜 (id = 바뀐 부지, 0·없음 = 모두 살펴본다) */
  changed(id = 0) {
    if (id) this.made.delete(id);
    this.rebuilt.line = this.rebuilt.fill = 0;
    const c = new THREE.Color(), white = new THREE.Color(0xffffff), live = new Set<number>(), list: PlotPiece[] = [];
    let ns = 0;
    for (const p of this.plots.plots) {
      live.add(p.id);
      let q = this.made.get(p.id);
      if (!q || q.type !== p.type || !samePoly(q.poly, p.poly) || !samePoly(q.verts, p.verts)) {
        q = { type: p.type, poly: p.poly.map((v) => [v[0], v[1]]), verts: p.verts.map((v) => [v[0], v[1]]), ys: p.verts.map(([x, z]) => this.terrain.heightAt(x, z)), pos: [], col: [] };
        this.outline(p.poly, c.set(plotType(p.type).color).lerp(white, 0.35), q.pos, q.col);
        this.made.set(p.id, q);
        this.rebuilt.line++;
      }
      list.push(q);
      for (let i = 0; i < q.verts.length && ns < this.stakes.instanceMatrix.count; i++) {
        this.m.makeScale(1, PLOT_RULES.stakeHeight, 1).setPosition(q.verts[i][0], q.ys[i], q.verts[i][1]);
        this.stakes.setMatrixAt(ns++, this.m);
      }
    }
    for (const k of this.made.keys()) if (!live.has(k)) this.made.delete(k);
    this.lines.geometry.dispose();
    this.lines.geometry = new THREE.BufferGeometry();
    fillGeo(this.lines.geometry, list, 'pos', 'col');
    this.stakes.count = ns;
    this.stakes.instanceMatrix.needsUpdate = true;
    if (this.overlayOn) this.fill();
    this.select(this.selected);
  }

  /** 바닥 표시 (켜져 있을 때만): 새로 만든 조각만 땅에 붙이고 나머지는 이어 쓴다 */
  private fill() {
    this.overlay.put(this.plots.plots.map((p) => {
      const q = this.made.get(p.id)!;
      if (!q.fill) { q.fill = this.overlay.piece([{ pts: q.poly, color: plotType(p.type).color, fill: true }]); this.rebuilt.fill++; }
      return q.fill;
    }));
  }

  /** 땅이 바뀜: 그 범위에 걸친 부지는 다음에 다시 땅에 붙인다 */
  terrainChanged(x0: number, z0: number, x1: number, z1: number) {
    for (const [k, q] of this.made) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, z] of q.poly) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); }
      if (c >= x0 && a <= x1 && d >= z0 && b <= z1) this.made.delete(k);
    }
  }

  setOverlay(on: boolean) {
    if (on && !this.overlayOn) { this.overlayOn = true; this.changed(); }
    this.overlayOn = on; this.overlay.group.visible = on; this.sel.group.visible = !on;
  }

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
