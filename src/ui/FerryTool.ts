import * as THREE from 'three';
import { isKey } from '../core/Keys';
import { Registry } from '../core/Registry';
import { BOATS, type BoatId } from '../data/ferries';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import type { FerryRenderer } from '../render/FerryRenderer';
import type { Ghost } from '../render/Ghost';
import type { FactionController } from '../systems/FactionController';
import { FerrySystem, type FerryPlan } from '../systems/FerrySystem';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

/** 배 크기마다 드는 자재 한 줄 */
const costs = new Map<BoatId, string>();
function cost(boat: BoatId): string {
  let c = costs.get(boat);
  if (c === undefined) {
    const sum: Partial<Record<ResourceId, number>> = {};
    for (const s of Registry.building(FerrySystem.defOf(boat)).stages) for (const [k, v] of Object.entries(s.materials) as [ResourceId, number][]) sum[k] = (sum[k] ?? 0) + v;
    costs.set(boat, (c = Object.entries(sum).map(([k, v]) => `${RES_BY_ID[k as ResourceId].name} ${v}`).join(' · ')));
  }
  return c;
}

/** 나루 도구: 사공 움막을 둘 쪽 물가를 찍고, 건너편 물가를 찍으면 짓는다. Tab으로 배 크기를 바꾼다 */
export class FerryTool {
  boat: BoatId | null = null;
  private a: [number, number] | null = null;
  private hover: [number, number] | null = null;
  private now: FerryPlan | null = null;
  onChange: (b: BoatId | null) => void = () => {};
  onBuilt: (uid: number) => void = () => {};

  constructor(private cmd: FactionController, private sys: FerrySystem, private view: FerryRenderer, private ghost: Ghost, private terrain: Terrain, private labels: WorldLabels) {}

  get active() { return this.boat !== null; }
  start(b: BoatId) { this.boat = b; this.a = null; this.onChange(b); this.refresh(); }
  cancel() {
    if (!this.boat) return;
    this.boat = null; this.a = null; this.now = null;
    this.view.preview(null); this.ghost.hide(); this.labels.remove('ferry');
    this.onChange(null);
  }
  key(e: KeyboardEvent): boolean {
    if (!this.boat) return false;
    if (isKey(e, 'variant')) { e.preventDefault(); this.boat = this.boat === 'small' ? 'large' : 'small'; this.onChange(this.boat); this.refresh(); return true; }
    if (isKey(e, 'confirm')) { this.click(); return true; }
    if (isKey(e, 'undo')) { this.a = null; this.refresh(); return true; }
    return false;
  }
  move(p: THREE.Vector3 | null) { if (!this.boat) return; this.hover = p ? [p.x, p.z] : null; this.refresh(); }
  click() {
    if (!this.boat || !this.hover) return;
    if (!this.a) { this.a = this.hover; this.refresh(); return; }
    if (!this.now?.ok) { const h = this.hover; this.labels.flash(`<b>${this.now?.why || '건너편 물가를 클릭하세요'}</b>`, 'warn', new THREE.Vector3(h[0], this.terrain.heightAt(...h) + 3, h[1]), 1.6); return; }
    const uid = this.cmd.buildFerry(this.boat, this.now.shape!.a, this.now.shape!.b);
    if (typeof uid === 'string') return;
    this.cancel();
    this.onBuilt(uid);
  }
  private refresh() {
    const h = this.hover, B = this.boat && BOATS[this.boat];
    this.now = null;
    if (!B || !h) { this.view.preview(null); this.ghost.hide(); this.labels.remove('ferry'); return; }
    const pos = new THREE.Vector3(h[0], Math.max(this.terrain.heightAt(...h), this.terrain.waterY(...h)) + 3.2, h[1]);
    const say = (text: string, bad = false) => this.labels.set('ferry', `<b>${Registry.building(FerrySystem.defOf(B.id)).name} · ${B.name}</b><span>${B.seats}명${B.cart ? '이나 달구지 한 대' : ' · 달구지는 못 탐'} · ${cost(B.id)}</span><span>${text} · Tab 배 크기</span>`, bad ? 'ghost bad' : 'ghost', () => pos);
    if (!this.a) { this.view.preview(null); this.ghost.hide(); say('사공 움막을 둘 쪽 물가를 클릭'); return; }
    const p = this.sys.between(B.id, this.a, h);
    if (typeof p === 'string') { this.view.preview(null); this.ghost.hide(); say(`${p} · Backspace 되돌리기`, true); return; }
    this.now = p;
    this.view.preview(p);
    if (p.hut) {
      const def = Registry.building(FerrySystem.defOf(B.id));
      this.ghost.setModel(def, p.hut.fp.layout.variant.id, 1);
      this.ghost.update(p.hut.fp, { ok: p.ok, baseY: p.hut.baseY, reason: '', bad: { core: [], eave: false, clear: false } });
    } else this.ghost.hide();
    say(p.ok ? `물 폭 ${p.cross.wet.toFixed(0)}m · 클릭해서 짓기` : `${p.why} · Backspace 되돌리기`, !p.ok);
  }
}
