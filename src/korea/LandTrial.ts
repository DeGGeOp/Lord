import * as THREE from 'three';
import { distToEdges, pointInPoly, type P2 } from '../core/geom';
import { EventBus } from '../core/EventBus';
import { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { mulberry32 } from '../core/rng';
import { POPULATION } from '../data/population';
import { KOREA } from '../data/koreaWorld';
import { LAND_TRIAL as T } from '../data/world';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { BuildingVisual } from '../render/BuildingVisual';
import { generateHanok } from '../render/hanok/HanokGenerator';
import { idlePose, walkPose } from '../render/people/anim';
import { PeopleRenderer, pickColors, type PersonView } from '../render/people/PeopleRenderer';
import { createPose } from '../render/people/Pose';
import { RoadRenderer } from '../render/RoadRenderer';
import { ColliderSystem } from '../systems/ColliderSystem';
import { Mover, walk } from '../systems/Movement';
import { Occupancy, type Footprint } from '../systems/Occupancy';
import { ROAD_RULES, roadGrade } from '../data/roads';
import { Pathfinder } from '../systems/Pathfinder';
import { RoadNetwork } from '../systems/RoadNetwork';
import { WorldTerrain } from '../world/WorldTerrain';
import type { KoreaRaw, KoreaTerrain } from './KoreaTerrain';
import type { NatureView } from './NatureView';
import type { TileTree } from './TileTree';
import { tryVillage } from './villageTrial';

export type LandTool = 'choga_house' | 'gwana' | 'lumber_camp' | 'road' | 'erase';
interface Built { b: BuildingState; fp: Footprint; ids: Set<string>; front: P2; group: number; v: BuildingVisual | null }
interface Folk { u: UnitStateData; group: number; to: number; rest: number; px: number; pz: number; view: PersonView; ph: number }

/**
 * 새 지도에 건물·길을 놓고 백성이 걷는 시험 (이전 1단계). 지금 게임의 점유·길·길찾기·충돌·이동을 그대로 한반도 땅 위에서 돌린다.
 * 살림(자재·일·저장)은 아직 없다: 놓으면 바로 완공되고, 다시 열면 사라진다.
 */
export class LandTrial {
  readonly terrain: WorldTerrain;
  readonly state: GameState;
  readonly bus = new EventBus();
  readonly occ: Occupancy;
  readonly roads: RoadNetwork;
  readonly pf: Pathfinder;
  readonly colliders: ColliderSystem;
  readonly people = new PeopleRenderer();
  readonly group = new THREE.Group();
  readonly folk: Folk[] = [];
  readonly built = new Map<number, Built>();
  speed = T.speeds[0];
  tool: LandTool | null = null;
  rot = 0;
  /** 마지막으로 못 놓은 까닭 · 한 틱 셈 (ms) */
  why = '';
  ms = 0;
  private mover: Mover;
  private view: RoadRenderer;
  private ghost: THREE.LineSegments;
  private from: P2 | null = null;
  private groups = 0;
  private rand: () => number;
  private time = 0;

  constructor(private t: KoreaTerrain, private raw: KoreaRaw, private tiles: TileTree, private nature: NatureView, seed: number = KOREA.seed) {
    this.rand = mulberry32(seed ^ 0x51a7);
    this.terrain = new WorldTerrain(t, seed);
    this.state = new GameState(seed); this.state.mapSize = this.terrain.size;
    this.occ = new Occupancy(this.terrain);
    this.roads = new RoadNetwork(this.state, this.terrain, this.occ, this.bus);
    this.pf = new Pathfinder(this.terrain, this.occ, this.roads);
    this.colliders = new ColliderSystem(this.state, this.occ);
    this.mover = new Mover(this.state, this.roads, this.pf);
    this.occ.onDirty = this.colliders.onDirty = (b) => this.pf.invalidateRect(b);
    this.pf.colliders = this.mover.colliders = this.colliders;
    this.colliders.groundAt = (x, z) => this.terrain.heightAt(x, z);
    this.colliders.idsOf = (b) => { const e = this.built.get(b.uid); return e ? { ver: 1, ids: () => e.ids } : null; };
    this.view = new RoadRenderer(this.terrain, this.roads);
    this.bus.on('roads:changed', () => this.view.changed());
    this.bus.on('terrain:changed', (b) => { this.view.terrainChanged(b.x0, b.z0, b.x1, b.z1); this.pf.refreshTerrain(b.x0, b.z0, b.x1, b.z1); this.tiles.changed(b.x0, b.z0, b.x1, b.z1); });
    tiles.ground = this.terrain;
    nature.hidden = (x, z) => this.occ.blockedNear(x, z, 1.2, ['core', 'eave', 'clear', 'road']);
    this.ghost = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x3f7a4a, depthTest: false }));
    this.ghost.renderOrder = 6; this.ghost.visible = false; this.ghost.frustumCulled = false;
    this.group.add(this.view.group, this.ghost);
  }

  // ── 놓기 ─────────────────────────

  private check(id: string, variant: string | undefined, x: number, z: number, rot: number, uid = this.state.nextUid) {
    const fp = this.occ.footprint(Registry.building(id), variant, uid, x, z, rot);
    return { fp, e: this.occ.evaluate(fp, -1, { podium: true }) };
  }
  /** 건물 하나 (바로 완공). 못 놓으면 null, 까닭은 why */
  place(id: string, variant: string | undefined, x: number, z: number, rot: number, group = -1): Built | null {
    const uid = this.state.nextUid, def = Registry.building(id), { fp, e } = this.check(id, variant, x, z, rot, uid);
    this.why = e.ok ? '' : `${def.name}: ${e.reason}`;
    if (!e.ok) return null;
    this.state.newUid();
    const b: BuildingState = { uid, defId: id, owner: 'player', x: fp.x, z: fp.z, rot: fp.rot, baseY: e.baseY, stageIndex: def.stages.length, stageWork: 0, delivered: {}, workers: [], crew: 0, status: 'complete', stallTime: 0, variantId: variant, seed: uid, podium: e.podium };
    const v = this.visual(b, fp), ids = v.colliderIds(), n = fp.clear.length || 1;
    v.dispose();
    const front: P2 = fp.clear.length ? [fp.clear.reduce((s, p) => s + p[0], 0) / n, fp.clear.reduce((s, p) => s + p[1], 0) / n] : [fp.x, fp.z];
    this.occ.occupy(uid, fp); this.state.buildings.push(b);
    const out: Built = { b, fp, ids, front, group: group < 0 ? this.nearGroup(fp.x, fp.z) : group, v: null };
    this.built.set(uid, out);
    this.nature.rehide(fp.box.x0 - 2, fp.box.z0 - 2, fp.box.x1 + 2, fp.box.z1 + 2);
    this.colliders.sync.update(0);
    return out;
  }
  private nearGroup(x: number, z: number) {
    let best = -1, d = 400;
    for (const e of this.built.values()) { const q = Math.hypot(e.b.x - x, e.b.z - z); if (q < d) { d = q; best = e.group; } }
    return best >= 0 ? best : this.groups++;
  }
  /** 길 (꺾인 점들). 놓은 간선 수 */
  road(ctrl: P2[], grade: 'small' | 'medium' | 'large' = 'medium'): number {
    const p = this.roads.plan(ctrl, grade);
    this.why = p.ok ? '' : `길: ${p.reason}`;
    if (!p.ok) return 0;
    const n = this.roads.commit(ctrl, grade).length, xs = p.pts.map((q) => q[0]), zs = p.pts.map((q) => q[1]);
    this.nature.rehide(Math.min(...xs) - 5, Math.min(...zs) - 5, Math.max(...xs) + 5, Math.max(...zs) + 5);
    return n;
  }
  /** 이 자리의 건물이나 길을 지운다 */
  erase(x: number, z: number): boolean {
    for (const e of this.built.values()) if (e.fp.core.some((p) => pointInPoly(x, z, p) || distToEdges(x, z, p) < 1)) { this.drop(e); return true; }
    const r = this.roads.pick(x, z); if (!r) return false;
    const xs = r.pts.map((q) => q[0]), zs = r.pts.map((q) => q[1]);
    this.roads.remove(r.id);
    this.nature.reload(Math.min(...xs) - 5, Math.min(...zs) - 5, Math.max(...xs) + 5, Math.max(...zs) + 5);
    return true;
  }
  private drop(e: Built) {
    this.occ.release(e.b.uid); this.built.delete(e.b.uid); this.state.buildings = this.state.buildings.filter((b) => b !== e.b);
    if (e.v) { this.group.remove(e.v.group); e.v.dispose(); }
    this.colliders.sync.update(0);
    this.nature.reload(e.fp.box.x0 - 2, e.fp.box.z0 - 2, e.fp.box.x1 + 2, e.fp.box.z1 + 2);
  }
  /** 모두 지우기 (고른 땅은 남는다) */
  clear() { this.folk.length = 0; this.state.units = []; for (const e of [...this.built.values()]) this.drop(e); for (const e of [...this.roads.roads.edges]) if (this.roads.edge(e.id)) this.roads.remove(e.id); this.nature.reload(); this.from = null; }

  /** 마을 하나: 관아·초가집 다섯·벌목장을 놓고 관아 앞에서 집집마다 길을 낸 뒤 백성을 들인다 */
  village(x: number, z: number): { group: number; built: number; roads: number; fails: string[] } {
    const plan = tryVillage(this.t, this.raw, Math.max(0, this.t.zoneAt(x, z) - 1), { x, z }), fails: string[] = [], group = this.groups++, mine: Built[] = [];
    for (const q of plan.buildings) {
      // 미리 본 격자와 실제 격자가 어긋나 안 맞으면 바로 옆 자리로
      let got: Built | null = null;
      for (const [a, b] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 0], [-4, 0], [0, 4], [0, -4]]) if ((got = this.place(q.id, q.variant, x + q.x + a, z + q.z + b, q.rot, group))) break;
      if (got) mine.push(got); else fails.push(this.why);
    }
    let roads = 0;
    this.pf.sync();
    for (const h of mine.slice(1)) {
      if (this.lane(h, mine[0])) roads++; else fails.push(this.why);
      this.pf.sync();
    }
    this.settle(group, T.folk);
    return { group, built: mine.length, roads, fails: [...plan.buildings.length ? [] : plan.fails, ...fails] };
  }
  /** 집 앞에서 관아 앞까지 길 하나. 이미 난 길을 만나면 거기서 끝난다 */
  private lane(from: Built, to: Built): boolean {
    const path = this.lanePath(from.front, to.front);
    if (!path) { this.why = '길을 낼 틈이 없음'; return false; }
    // 점을 성기게 이으면 부드럽고, 벽에 걸리면 촘촘히
    return [3, 1].some((n) => this.laneAlong(path.filter((_, i) => i % n === 0 || i === path.length - 1)));
  }
  private laneAlong(all: P2[]): boolean {
    // 길을 만나는 첫 자리부터 하나씩 뒤로 미뤄 본다 (너무 비스듬하면 다음 자리)
    const hits = all.map((p, i) => [i, this.roads.nearest(p[0], p[1], 2.5)] as const).filter(([i, r]) => i > 0 && r);
    for (const [i, r] of hits.slice(0, 12)) if (this.road([...all.slice(0, i), [r!.x, r!.z]], 'small')) return true;
    return this.road(all, 'small') > 0;
  }
  /** 길 폭이 벽에 닿지 않는 2m 칸만 지나는 가장 짧은 줄 */
  private lanePath(a: P2, b: P2): P2[] | null {
    const g = 2, pad = 30, w = roadGrade('small').width / 2 + 0.8, x0 = Math.min(a[0], b[0]) - pad, z0 = Math.min(a[1], b[1]) - pad;
    const nx = Math.ceil((Math.abs(a[0] - b[0]) + pad * 2) / g), nz = Math.ceil((Math.abs(a[1] - b[1]) + pad * 2) / g);
    const at = (k: number): P2 => [x0 + (k % nx) * g, z0 + Math.floor(k / nx) * g], free = new Int8Array(nx * nz);
    const ok = (k: number) => (free[k] ||= ((x, z) => !this.occ.coreNear(x, z, w) && !this.terrain.isWater(x, z) && this.terrain.slopeAt(x, z) < ROAD_RULES.maxSlope ? 1 : -1)(...at(k))) > 0;
    const near = (p: P2) => { let best = -1, d = 12; for (let k = 0; k < nx * nz; k++) { const [x, z] = at(k), q = Math.hypot(x - p[0], z - p[1]); if (q < d && ok(k)) { d = q; best = k; } } return best; };
    const s = near(a), e = near(b); if (s < 0 || e < 0) return null;
    const cost = new Float32Array(nx * nz).fill(Infinity), prev = new Int32Array(nx * nz).fill(-1), open = new Set([s]), [ex, ez] = at(e); cost[s] = 0;
    const left = (k: number) => { const [x, z] = at(k); return Math.hypot(x - ex, z - ez); };
    while (open.size) {
      let c = -1, f = Infinity; for (const k of open) { const v = cost[k] + left(k); if (v < f) { f = v; c = k; } }
      if (c === e) { const out: P2[] = []; for (let k = e; k >= 0; k = prev[k]) out.unshift(at(k)); return out.length > 1 ? out : null; }
      open.delete(c);
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
        const i = (c % nx) + u, j = Math.floor(c / nx) + v, k = j * nx + i, n = cost[c] + Math.hypot(u, v) * g;
        if (i < 0 || j < 0 || i >= nx || j >= nz || !ok(k) || n >= cost[k] - 1e-4) continue;
        cost[k] = n; prev[k] = c; open.add(k);
      }
    }
    return null;
  }
  /** 백성을 들인다: 자기 마을 건물들 앞을 오간다 */
  settle(group: number, n: number) {
    const homes = [...this.built.values()].filter((e) => e.group === group); if (!homes.length) return;
    const looks = [Registry.appearance(POPULATION.looks.adult.m), Registry.appearance(POPULATION.looks.adult.f)];
    for (let i = 0; i < n; i++) {
      const h = homes[i % homes.length], [x, z] = this.colliders.freePoint(h.front[0] + this.rand() * 2 - 1, h.front[1] + this.rand() * 2 - 1);
      const u: UnitStateData = { id: this.state.nextUnitId++, role: 'villager', home: h.b.uid, x, z, state: 'idle', timer: 0 }, look = looks[i % 2];
      this.state.units.push(u);
      this.folk.push({ u, group, to: h.b.uid, rest: this.rand() * 3, px: x, pz: z, ph: this.rand() * 6, view: { look, colors: pickColors(look, u.id * 31 + 7), x: 0, y: 0, z: 0, heading: 0, pose: createPose() } });
    }
  }

  // ── 매 틱 ────────────────────────

  /** 시뮬레이션 한 걸음 (초) */
  step(dt: number) {
    this.colliders.sync.update(dt); this.mover.update();
    for (const f of this.folk) {
      if (f.rest > 0) { f.rest -= dt; continue; }
      const to = this.built.get(f.to);
      if (!to || walk(f.u, to.front[0], to.front[1], dt)) {
        const all = [...this.built.values()].filter((e) => e.group === f.group && e.b.uid !== f.to);
        if (all.length) f.to = all[Math.floor(this.rand() * all.length)].b.uid;
        f.rest = T.rest[0] + this.rand() * (T.rest[1] - T.rest[0]);
      }
    }
    this.colliders.post.update(dt);
  }
  /** 한 프레임. cam = 지도 좌표 카메라 · target = 보는 곳 */
  update(dt: number, cam: THREE.Vector3, target: THREE.Vector3, camera: THREE.Camera, origin: THREE.Vector3) {
    const a = performance.now();
    this.time += dt; this.colliders.focus = () => [target.x, target.z];
    for (const f of this.folk) { f.px = f.u.x; f.pz = f.u.z; }
    for (let left = Math.min(dt, 0.1) * this.speed; left > 1e-4; left -= 0.1) this.step(Math.min(left, 0.1));
    this.ms += (performance.now() - a - this.ms) * 0.1;
    let made = false;
    for (const e of this.built.values()) {
      const d = Math.hypot(cam.x - e.b.x, cam.y - e.b.baseY, cam.z - e.b.z);
      if (!e.v && d < T.show && !made) { made = true; e.v = this.visual(e.b, e.fp); this.group.add(e.v.group); }
      else if (e.v && d > T.drop) { this.group.remove(e.v.group); e.v.dispose(); e.v = null; }
      e.v?.frame(dt); e.v?.setLod(d > 130);
    }
    this.view.frame(dt);
    const show: PersonView[] = [];
    for (const f of this.folk) {
      const u = f.u, dx = u.x - f.px, dz = u.z - f.pz, go = Math.hypot(dx, dz), v = f.view;
      if (Math.hypot(cam.x - u.x, cam.z - u.z, cam.y - this.t.heightAt(u.x, u.z)) > T.folkShow) continue;
      if (go > 0.002) { v.heading = Math.atan2(dx, dz); f.ph += (go / 1.25) * Math.PI * 2; walkPose(v.pose, f.ph); } else idlePose(v.pose, this.time + u.id);
      v.x = u.x - origin.x; v.z = u.z - origin.z; v.y = this.colliders.floorAt(u.x, u.z, this.terrain.heightAt(u.x, u.z));
      show.push(v);
    }
    this.people.update(show, camera);
  }
  private visual(b: BuildingState, fp: Footprint): BuildingVisual {
    let lo = Infinity;
    for (const p of [...fp.core.flat(), [fp.x, fp.z] as P2]) lo = Math.min(lo, this.terrain.heightAt(p[0], p[1]));
    const def = Registry.building(b.defId), v = new BuildingVisual(def, generateHanok(def, { seed: b.seed ?? b.uid, padDepth: Math.max(0.4, b.baseY - lo + 0.8), variantId: b.variantId, podium: b.podium }));
    v.group.position.set(b.x, b.baseY, b.z); v.group.rotation.y = b.rot; v.sync(999, 1, {});
    return v;
  }

  // ── 손으로 놓기 ──────────────────

  pick(tool: LandTool | null) { this.tool = tool; this.from = null; this.why = ''; this.ghost.visible = false; this.view.showPreview([], [], 'medium'); }
  turn(d: number) { this.rot += d; }
  /** 마우스가 가리키는 곳에 미리보기 */
  hover(x: number, z: number) {
    const k = this.tool; if (!k || k === 'erase') return;
    if (k === 'road') { if (this.from) { const p = this.roads.plan([this.from, [x, z]], 'medium'); this.why = p.reason; this.view.showPreview(p.pts, p.bad, 'medium'); } return; }
    const { fp, e } = this.check(k, k === 'choga_house' ? 'ilja' : undefined, x, z, this.rot), pos: number[] = [];
    this.why = e.reason;
    for (const p of [...fp.core, fp.clear]) p.forEach((a, i) => { const b = p[(i + 1) % p.length]; for (const [u, v] of [a, b]) pos.push(u, this.terrain.heightAt(u, v) + 0.3, v); });
    this.ghost.geometry.dispose(); this.ghost.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    (this.ghost.material as THREE.LineBasicMaterial).color.set(e.ok ? 0x2f7a45 : 0xb3362a); this.ghost.visible = true;
  }
  click(x: number, z: number) {
    const k = this.tool; if (!k) return;
    if (k === 'erase') { this.why = this.erase(x, z) ? '' : '지울 것이 없음'; return; }
    if (k === 'road') { if (!this.from) { this.from = [x, z]; return; } if (this.road([this.from, [x, z]])) this.from = [x, z]; return; }
    const e = this.place(k, k === 'choga_house' ? 'ilja' : undefined, x, z, this.rot);
    // 집이 둘 넘게 모이면 백성이 오간다
    if (e && [...this.built.values()].filter((o) => o.group === e.group).length > 1) this.settle(e.group, 2);
  }

  /** 땅 자료가 쓰는 메모리 (MB) */
  get memory() {
    const mb = (n: number) => Math.round(n / 1e5) / 10, h = this.terrain.memory, c = this.colliders.block.bytes + this.colliders.portal.bytes, p = this.pf.bytes, o = this.occ.bytes, r = this.roads.bytes;
    return { heights: mb(h.bytes), occ: mb(o), roads: mb(r), colliders: mb(c), paths: mb(p), total: mb(h.bytes + o + r + c + p) };
  }
  dispose() {
    for (const e of this.built.values()) e.v?.dispose();
    this.tiles.ground = null; this.nature.hidden = null; this.group.clear(); this.people.group.clear();
  }
}
