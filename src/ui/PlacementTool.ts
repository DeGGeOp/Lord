import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { pickVariant, resolveVariant, variantsOf, type BuildingDef } from '../data/buildings/types';
import type { Ghost } from '../render/Ghost';
import type { Evaluation, Footprint, Occupancy } from '../systems/Occupancy';
import type { WorldLabels } from './WorldLabels';

export interface Placement {
  defId: string;
  variantId: string;
  seed: number;
  fp: Footprint;
  baseY: number;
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
  /** R로 직접 돌렸으면 자동 방향(작업 터 → 가장 가까운 바위)을 끈다 */
  private manualRot = false;
  private at: { x: number; z: number } | null = null;
  private last: { fp: Footprint; ev: Evaluation } | null = null;
  onPlace: (p: Placement) => void = () => {};
  onChange: (active: boolean) => void = () => {};

  constructor(private ghost: Ghost, private occ: Occupancy, private labels: WorldLabels) {}

  start(defId: string) {
    this.def = Registry.building(defId);
    this.manualRot = false;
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
    this.onPlace({ defId: this.def.id, variantId: this.variantId, seed: this.seed, fp: this.last.fp, baseY: this.last.ev.baseY });
    if (shift) {
      this.newRoll();
      this.refresh();
    } else this.cancel();
  }

  private refresh() {
    if (!this.active || !this.def) return;
    this.ghost.setModel(this.def, this.variantId, this.seed);
    if (!this.at) { this.ghost.hide(); return; }
    if (!this.manualRot && this.def.placement?.faceNearest) {
      this.rot = this.occ.faceRotation(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
    }
    const fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
    const ev = this.occ.evaluate(fp);
    this.last = { fp, ev };
    this.ghost.update(fp, ev);
    const v = resolveVariant(this.def, this.variantId);
    const many = variantsOf(this.def).length > 1;
    const html = `<b>${this.def.name}${many ? ` · ${v.name}` : ''}</b>`
      + `<span>${ev.ok ? '클릭해서 짓기' : ev.reason}${many ? ' · Tab 변형' : ''} · R 회전 · Esc 취소</span>`;
    const pos = new THREE.Vector3(fp.x, ev.baseY + 6, fp.z);
    this.labels.set('ghost', html, ev.ok ? 'ghost' : 'ghost bad', () => pos);
  }
}
