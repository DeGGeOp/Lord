import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { siteSize } from '../data/buildings/types';
import type { BuildingState } from '../entities/Building';
import type { ConstructionSystem } from '../systems/ConstructionSystem';
import { RESOURCES } from '../data/resources';
import type { WorldLabels } from '../ui/WorldLabels';
import { Terrain } from '../world/Terrain';
import { BuildingVisual } from './BuildingVisual';
import { generateHanok } from './hanok/HanokGenerator';
import { Smoke } from './Smoke';

const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<string, string>;

/** 게임 상태의 건물 목록을 3D 장면과 맞춘다. */
export class BuildingRenderer {
  readonly group = new THREE.Group();
  readonly smoke = new Smoke();
  private visuals = new Map<number, BuildingVisual>();
  private selection: THREE.Group;
  selected: number | null = null;

  constructor(
    private terrain: Terrain,
    private construction: ConstructionSystem,
    private labels: WorldLabels,
  ) {
    this.group.add(this.smoke.points);
    this.selection = new THREE.Group();
    this.selection.visible = false;
    this.group.add(this.selection);
  }

  /** 터 아래 흙더미가 지면까지 닿을 깊이 */
  private padDepth(b: BuildingState): number {
    const def = Registry.building(b.defId);
    const { w, d } = siteSize(def);
    const swap = b.rot % 2 === 1;
    const hw = (swap ? d : w) / 2, hd = (swap ? w : d) / 2;
    let min = Infinity;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      min = Math.min(min, this.terrain.heightAt(b.x - hw + (2 * hw * i) / 4, b.z - hd + (2 * hd * j) / 4));
    }
    return Math.max(0.4, b.baseY - min + 0.4);
  }

  private create(b: BuildingState): BuildingVisual {
    const def = Registry.building(b.defId);
    const model = generateHanok(def, { seed: b.uid, padDepth: this.padDepth(b) });
    const v = new BuildingVisual(def, model);
    v.group.position.set(b.x, b.baseY, b.z);
    v.group.rotation.y = (b.rot * Math.PI) / 2;
    v.onSangryang = () => {
      this.labels.flash('<b>上樑</b><span>상량 — 종도리를 올렸다</span>', 'sangryang', v.group.localToWorld(model.ridge.clone()), 3.2);
    };
    this.group.add(v.group);
    this.visuals.set(b.uid, v);
    return v;
  }

  frame(dt: number, buildings: BuildingState[]) {
    const alive = new Set<number>();
    for (const b of buildings) {
      alive.add(b.uid);
      const v = this.visuals.get(b.uid) ?? this.create(b);
      v.sync(b.stageIndex, this.construction.stageFraction(b), this.construction.siteStock(b));
      v.frame(dt);
      // 자재 부족 표시
      const key = `stall${b.uid}`;
      if (b.status === 'stalled') {
        const miss = Object.entries(this.construction.missing(b))
          .map(([k, n]) => `${resName[k] ?? k} ${Math.ceil(n ?? 0)}`).join(' · ');
        this.labels.set(key, `<b>자재 부족</b><span>${miss}</span>`, 'stall', () => v.group.localToWorld(v.model.top.clone()));
      } else this.labels.remove(key);
      if (b.status === 'complete' && v.model.smoke) {
        this.smoke.emit(b.uid, v.group.localToWorld(v.model.smoke.clone()), dt);
      }
    }
    for (const [uid, v] of this.visuals) {
      if (!alive.has(uid)) {
        this.group.remove(v.group);
        v.dispose();
        this.visuals.delete(uid);
        this.labels.remove(`stall${uid}`);
        if (this.selected === uid) this.select(null, buildings);
      }
    }
    this.smoke.update(dt);
  }

  /** 완공 연출 */
  celebrate(uid: number) {
    const v = this.visuals.get(uid);
    if (!v) return;
    this.labels.flash('<b>落成</b><span>완공</span>', 'complete', v.group.localToWorld(v.model.top.clone()), 3);
  }

  /** 지면 좌표에 있는 건물 */
  pick(x: number, z: number, buildings: BuildingState[]): number | null {
    for (const b of buildings) {
      const { w, d } = siteSize(Registry.building(b.defId));
      const a = (-b.rot * Math.PI) / 2;
      const dx = x - b.x, dz = z - b.z;
      const lx = dx * Math.cos(a) + dz * Math.sin(a);
      const lz = -dx * Math.sin(a) + dz * Math.cos(a);
      if (Math.abs(lx) <= w / 2 && Math.abs(lz) <= d / 2) return b.uid;
    }
    return null;
  }

  select(uid: number | null, buildings: BuildingState[]) {
    this.selected = uid;
    this.selection.clear();
    const b = uid != null ? buildings.find((x) => x.uid === uid) : undefined;
    if (!b) { this.selection.visible = false; return; }
    const { w, d } = siteSize(Registry.building(b.defId));
    const mat = new THREE.MeshBasicMaterial({ color: 0x9c2f26, transparent: true, opacity: 0.85, depthWrite: false });
    const t = 0.12;
    for (const [cx, cz, sx, sz] of [[0, d / 2, w + t, t], [0, -d / 2, w + t, t], [w / 2, 0, t, d], [-w / 2, 0, t, d]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.06, sz), mat);
      m.position.set(cx, 0.06, cz);
      this.selection.add(m);
    }
    this.selection.position.set(b.x, b.baseY, b.z);
    this.selection.rotation.y = (b.rot * Math.PI) / 2;
    this.selection.visible = true;
  }

  stats() {
    let calls = 0, parts = 0, baked = 0;
    for (const v of this.visuals.values()) { calls += v.drawCalls; parts += v.partCount; if (v.isBaked) baked++; }
    return { count: this.visuals.size, calls, parts, baked };
  }
}
