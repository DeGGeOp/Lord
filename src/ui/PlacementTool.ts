import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { pickVariant, resolveVariant, variantsOf, type BuildingDef } from '../data/buildings/types';
import type { Ghost } from '../render/Ghost';
import type { Evaluation, Footprint, Occupancy } from '../systems/Occupancy';
import type { WorldLabels } from './WorldLabels';
import { localToWorld } from '../entities/BuildingLayout';
import { RoadLink, type LinkInfo } from '../systems/RoadLink';
import type { PlotFit } from '../systems/PlotSystem';

export interface Placement {
  defId: string;
  variantId: string;
  seed: number;
  fp: Footprint;
  baseY: number;
  /** 부지 판정 (들어갈 부지 / 자동으로 만들 생산 부지) */
  fit?: PlotFit;
}

/**
 * 건물 배치 모드.
 * - 고스트를 띄울 때 가중치에 따라 변형을 무작위로 고른다
 * - R 회전, Tab 변형 바꾸기, Esc / 우클릭 취소, 좌클릭 짓기 (Shift를 누르고 있으면 계속 짓기)
 */
export class PlacementTool {
  active = false;
  private def: BuildingDef | null = null;
  private variantId = '';
  private seed = 1;
  private rot = 0;
  private at: { x: number; z: number } | null = null;
  private last: { fp: Footprint; ev: Evaluation; fit?: PlotFit } | null = null;
  /** R로 직접 돌렸는가 (아니면 부지 정면 쪽으로 입구를 자동으로 돌린다) */
  private manualRot = false;
  private lastPlot = 0;
  /** 부지 규칙 (main이 PlotSystem에 잇는다) */
  plotFit: ((fp: Footprint) => PlotFit) | null = null;
  /** 이 자리 부지 id와 그 부지에서 입구가 길을 향하는 회전 (부지 밖이면 0) */
  plotRot: ((x: number, z: number, fp: Footprint) => { plot: number; rot: number }) | null = null;
  /** 자동 생산 부지 미리보기 */
  onFit: (fit: PlotFit | null) => void = () => {};
  onPlace: (p: Placement) => void = () => {};
  onChange: (active: boolean) => void = () => {};

  /** 입구 앞에서 본 길 연결 (RoadLink.probe) */
  linkProbe: ((x: number, z: number) => LinkInfo) | null = null;
  heightAt: (x: number, z: number) => number = () => 0;
  private link: THREE.Line;

  constructor(private ghost: Ghost, private occ: Occupancy, private labels: WorldLabels) {
    this.link = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.5, gapSize: 0.3, depthTest: false, transparent: true }));
    this.link.renderOrder = 6;
    this.link.frustumCulled = false;
    ghost.group.add(this.link);
  }

  /** 입구 앞 길 연결 표시 → 라벨 문구 */
  private showLink(fp: Footprint): string {
    if (!this.linkProbe || this.def?.requiresRoad === false) { this.link.visible = false; return ''; }
    const e = fp.layout.entrance;
    const own = new Set(fp.cells);
    const [dx, dz] = RoadLink.front(
      localToWorld(e.p[0] + e.n[0], e.p[1] + e.n[1], fp.x, fp.z, fp.rot),
      localToWorld(e.p[0] + e.n[0] * 2, e.p[1] + e.n[1] * 2, fp.x, fp.z, fp.rot),
      (x, z) => own.has(this.occ.cellOf(x, z)));
    const info = this.linkProbe(dx, dz);
    if (!info.near) { this.link.visible = false; return ' · <i class="nolink">길 없음</i>'; }
    const y = (x: number, z: number) => this.heightAt(x, z) + 0.3;
    this.link.geometry.setFromPoints([new THREE.Vector3(dx, y(dx, dz), dz), new THREE.Vector3(info.near[0], y(info.near[0], info.near[1]), info.near[1])]);
    this.link.computeLineDistances();
    (this.link.material as THREE.LineDashedMaterial).color.set(info.connected ? 0x9be08a : 0xe8a060);
    this.link.visible = true;
    return info.connected ? ' · 길과 연결됨' : ` · <i class="nolink">길과 연결되지 않음 (${info.dist.toFixed(0)}m)</i>`;
  }

  start(defId: string) {
    this.def = Registry.building(defId);
    this.manualRot = false;
    this.lastPlot = 0;
    this.newRoll();
    this.active = true;
    this.onChange(true);
    this.refresh();
  }

  cancel() {
    if (!this.active) return;
    this.active = false;
    this.ghost.hide();
    this.labels.remove('ghost');
    this.last = null;
    this.onFit(null);
    this.onChange(false);
  }

  private newRoll() {
    if (!this.def) return;
    this.seed = (Math.random() * 1e9) | 0;
    this.variantId = pickVariant(this.def, Math.random()).id;
  }

  /** true면 처리한 키 */
  key(e: KeyboardEvent): boolean {
    if (!this.active || !this.def) return false;
    if (e.code === 'KeyR') {
      this.rot = (this.rot + (e.shiftKey ? 3 : 1)) % 4;
      this.manualRot = true;
      this.refresh();
      return true;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      const list = variantsOf(this.def);
      const i = list.findIndex((v) => v.id === this.variantId);
      this.variantId = list[(i + (e.shiftKey ? list.length - 1 : 1)) % list.length].id;
      this.refresh();
      return true;
    }
    if (e.code === 'Escape') {
      this.cancel();
      return true;
    }
    return false;
  }

  move(p: THREE.Vector3 | null) {
    if (!this.active) return;
    this.at = p ? { x: Math.round(p.x * 2) / 2, z: Math.round(p.z * 2) / 2 } : null;
    this.refresh();
  }

  click(shift: boolean) {
    if (!this.active || !this.def || !this.last) return;
    if (!this.last.ev.ok) return;
    this.onPlace({ defId: this.def.id, variantId: this.variantId, seed: this.seed, fp: this.last.fp, baseY: this.last.ev.baseY, fit: this.last.fit });
    if (shift) {
      this.newRoll();
      this.refresh();
    } else this.cancel();
  }

  private refresh() {
    if (!this.active || !this.def) return;
    this.ghost.setModel(this.def, this.variantId, this.seed);
    if (!this.at) { this.ghost.hide(); return; }
    let fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
    // 부지에 들어서면 입구가 길(부지 정면)을 향하게 돌린다 (R로 직접 돌리기 전까지)
    if (this.plotRot) {
      const pr = this.plotRot(this.at.x, this.at.z, fp);
      if (pr.plot !== this.lastPlot) {
        this.lastPlot = pr.plot;
        if (pr.plot && !this.manualRot && pr.rot !== this.rot) {
          this.rot = pr.rot;
          fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
        }
      }
    }
    let ev = this.occ.evaluate(fp);
    const fit = this.plotFit ? this.plotFit(fp) : undefined;
    if (ev.ok && fit && !fit.ok) ev = { ...ev, ok: false, reason: fit.reason };
    this.onFit(ev.ok && fit?.auto ? fit : null);
    this.last = { fp, ev, fit };
    this.ghost.update(fp, ev);
    const v = resolveVariant(this.def, this.variantId);
    const many = variantsOf(this.def).length > 1;
    const html = `<b>${this.def.name}${many ? ` · ${v.name}` : ''}</b>`
      + `<span>${ev.ok ? (fit?.auto ? '클릭해서 짓기 · 생산 부지 자동' : '클릭해서 짓기') : ev.reason}${this.showLink(fp)}${many ? ' · Tab 변형' : ''} · R 회전 · Esc 취소</span>`;
    const pos = new THREE.Vector3(fp.x, ev.baseY + 6, fp.z);
    this.labels.set('ghost', html, ev.ok ? 'ghost' : 'ghost bad', () => pos);
  }
}
