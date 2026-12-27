import * as THREE from 'three';
import { isFerry } from '../campaign/cross';
import type { CampaignState, CrossSim } from '../campaign/types';
import { bridgeDef, type BridgeId } from '../data/bridges';
import { BOATS, FERRY, type BoatId } from '../data/ferries';
import { WATERWAYS } from '../data/waterways';
import { WORLD } from '../data/world';
import { bankEnds, bridgeParts, finished, ruinParts, shapeOf, wearLevel, wornParts, type BridgeShape, type P2 } from '../entities/BridgeGeom';
import { bridgeMaterial, partsGeometry } from '../render/BridgeRenderer';
import type { BuildingVisual } from '../render/BuildingVisual';
import { dockParts, hullParts } from '../render/FerryRenderer';
import { ferryShape, FerrySystem, type FerryShape } from '../systems/FerrySystem';
import type { OpenWorld } from './OpenWorld';
import { raiseHouse } from './TownView';

interface Item { key: string; mesh: THREE.Mesh; boat?: { m: THREE.Mesh; S: FerryShape }; hut?: BuildingVisual }
const FLAT = { a: [0, 0], dir: [1, 0] } as unknown as BridgeShape;

/**
 * 내가 다스리지 않는 땅의 다리와 나루 (간추린 셈 CampaignState.cross): 가까이 가면 지도 위 제자리에 세운다.
 * 짓는 만큼만, 낡으면 낡은 모습, 무너지면 남은 자취. 다스리는 고을 안의 것은 render/BridgeRenderer가 그린다. 좌표는 내 고을 좌표.
 */
export class CrossView {
  readonly group = new THREE.Group();
  private items = new Map<number, Item>();
  private rise = { value: 0 };
  private mat = bridgeMaterial(this.rise);
  private hulls = new Map<BoatId, THREE.BufferGeometry>();
  private t = 0;
  /** 다리가 서면 그 자리 숲을 치운다 (main이 잇는다) */
  onRaise: (x: number, z: number, r: number) => void = () => {};
  constructor(private w: OpenWorld, private state: () => CampaignState | null) {}

  /** 양쪽 다리머리(나루는 물가) */
  private ends(q: CrossSim): [P2, P2] { const { ox, oz } = this.w.home; return bankEnds(this.w.terrain, [q.x - ox, q.z - oz], [q.dx, q.dz], q.w, isFerry(q) ? 0 : bridgeDef(q.kind as BridgeId).head); }
  private keyOf(q: CrossSim) { return `${q.kind}|${q.p !== undefined ? `p${Math.floor(q.p * 16)}` : q.down ? q.down.why : wearLevel(q.hp)}`; }

  update(dt: number, target: THREE.Vector3, distance: number, map: boolean) {
    const c = this.state(), T = WORLD.towns, { ox, oz } = this.w.home, seen = new Set<number>(); let built = false;
    this.t += dt; this.rise.value = this.w.terrain.swell * WATERWAYS.swell.up.big;
    if (c && !map && distance < T.maxZoom) for (const q of c.cross ?? []) {
      if (q.region === c.active && q.sid != null) continue;
      const it = this.items.get(q.id), d = Math.hypot(target.x - q.x + ox, target.z - q.z + oz);
      if (d > (it ? T.drop : T.show)) continue;
      seen.add(q.id);
      const key = this.keyOf(q);
      if (it?.key !== key && !built) { built = true; this.raise(q, key); } else if (it?.boat) this.row(it.boat, q.id);
    }
    for (const id of this.items.keys()) if (!seen.has(id)) this.drop(id);
  }
  private raise(q: CrossSim, key: string) {
    this.drop(q.id);
    const [a, b] = this.ends(q), t = this.w.terrain, fresh = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, this.mat); m.castShadow = m.receiveShadow = true; this.group.add(m); return m; };
    this.onRaise((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + 3);
    if (!isFerry(q)) {
      const S = shapeOf(t, q.kind as BridgeId, a, b), parts = q.p !== undefined ? finished(bridgeParts(S, q.id)) : q.down ? ruinParts(S, q.id, q.down.why, q.kept?.wood ?? 0) : wornParts(S, q.id, wearLevel(q.hp));
      const g = partsGeometry(S, parts, q.id);
      if (q.p !== undefined) g.setDrawRange(0, (g.userData.starts as number[])[Math.floor(parts.length * q.p)]);
      this.items.set(q.id, { key, mesh: fresh(g) });
      return;
    }
    const B = BOATS[q.kind === 'ferry_large' ? 'large' : 'small'], S = ferryShape(t, B, a, b), parts = dockParts(S, (s, v) => t.groundAt(...FerrySystem.world(S, s, v))), g = partsGeometry(S as unknown as BridgeShape, parts, q.id), it: Item = { key, mesh: fresh(g) };
    if (q.p !== undefined) g.setDrawRange(0, (g.userData.starts as number[])[Math.floor(parts.length * q.p)]);
    else {
      let h = this.hulls.get(B.id); if (!h) this.hulls.set(B.id, (h = partsGeometry(FLAT, hullParts(B), 3)));
      it.boat = { m: fresh(h), S }; this.row(it.boat, q.id);
      const H = FERRY.hut, r = S.ends[0].root;
      for (const o of H.back) { const [x, z] = FerrySystem.world(S, r - o, H.side[0]); if (t.isWater(x, z) || t.slopeAt(x, z) > 0.5) continue; it.hut = raiseHouse(t, FerrySystem.defOf(B.id), x, z, Math.atan2(S.ends[0].at[0] - x, S.ends[0].at[1] - z), q.id); this.group.add(it.hut.group); break; }
    }
    this.items.set(q.id, it);
  }
  /** 배가 양쪽 선착장을 오간다 (보이는 것만 — 건너는 셈은 campaign/cross) */
  private row({ m, S }: NonNullable<Item['boat']>, id: number) {
    const a = S.ends[0].berth, b = S.ends[1].berth, go = Math.max(4, Math.abs(b - a) / S.boat.speed), rest = FERRY.home, k = (this.t + id * 13) % (2 * (go + rest)), f = k < rest ? 0 : k < rest + go ? (k - rest) / go : k < 2 * rest + go ? 1 : 1 - (k - 2 * rest - go) / go;
    const [x, z] = FerrySystem.world(S, a + (b - a) * f, 0);
    m.position.set(x, S.water + 0.04 + this.rise.value + Math.sin(this.t * 1.3 + id) * 0.02, z); m.rotation.y = Math.atan2(-S.dir[1], S.dir[0]);
  }
  private drop(id: number) {
    const it = this.items.get(id); if (!it) return;
    this.group.remove(it.mesh); it.mesh.geometry.dispose();
    if (it.boat) this.group.remove(it.boat.m);
    if (it.hut) { this.group.remove(it.hut.group); it.hut.dispose(); }
    this.items.delete(id);
  }
  /** 화면용 숲을 비울 자리인가 (내 고을 좌표) */
  blocks(x: number, z: number): boolean {
    const c = this.state(), { ox, oz } = this.w.home;
    for (const q of c?.cross ?? []) {
      const u = x + ox - q.x, v = z + oz - q.z, r = q.w / 2 + 5; if (Math.abs(u) > r || Math.abs(v) > r) continue;
      if (Math.abs(u * q.dx + v * q.dz) < r && Math.abs(-u * q.dz + v * q.dx) < 4) return true;
    }
    return false;
  }
  /** 관찰용 */
  get stats() { return [...this.items.entries()].map(([id, t]) => ({ id, key: t.key, boat: !!t.boat, hut: !!t.hut })); }
}
