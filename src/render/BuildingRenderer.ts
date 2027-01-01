import type { StockKey } from '../data/resources';
import * as THREE from 'three';
import { Registry } from '../core/Registry';
import type { BuildingState } from '../entities/Building';
import { getLayout, polyToWorld } from '../entities/BuildingLayout';
import { pointInPoly, samplesIn, unxform } from '../core/geom';
import type { ResourceId } from '../data/resources';
import type { ConstructionSystem } from '../systems/ConstructionSystem';
import { categoryOf, PACKAGING_ORDER, RESOURCES, resourcesOfPackaging } from '../data/resources';
import { bufferOf, storageOf } from '../data/buildings/types';
import type { WorldLabels } from '../ui/WorldLabels';
import { Terrain } from '../world/Terrain';
import { BUILDING_LOD, FAR_SHAPE, SHADOW } from '../data/renderLod';
import { FarBuildings, type FarShape, type FarTris } from './FarBuildings';
import { veryFar } from './hanok/farShape';
import { BASE_COLORS } from './hanok/materials';
import { BuildingVisual, disposeBaked, type BakedSet } from './BuildingVisual';
import type { HanokModel } from './hanok/types';
import { generateHanok } from './hanok/HanokGenerator';
import { Smoke } from './Smoke';

const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<string, string>;

/** 게임 상태의 건물 목록을 3D 장면과 맞춘다. */

/** 한 생김새 (건물 종류·변형·시드·터 깊이): 모델과 병합 형상을 함께 쓰고, 먼 것은 한 번에 그린다 */
interface Look { model: HanokModel; baked: BakedSet | null; far: FarShape | null; very: FarShape | null; job: Generator<void, void> | null; kind: string; users: number; radius: number }
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere();

export class BuildingRenderer {
  readonly group = new THREE.Group();
  readonly smoke = new Smoke();
  private visuals = new Map<number, BuildingVisual>();
  /** 개발자 옵션: 소품 재고 비율 (장작더미·돌더미) */
  readonly stock = new Map<ResourceId, number>();
  private selection: THREE.Group;
  selected: number | null = null;
  /** 공사 중 부재 하나가 나타남 (월드 위치) — 옆 일꾼의 마무리 동작 */
  /** 이 자원을 받을 창고(맞는 분류의 창고·관아)에 자리가 하나도 없는가 (main이 Stockpile로 잇는다) */
  noStore: (res: ResourceId) => boolean = () => false;
  /** 카메라 위치 (기와 LOD) — main이 넣는다 */
  camPos: THREE.Vector3 | null = null;
  /** 카메라 (화면 밖 건물은 그리지 않는다) — main이 넣는다 */
  camera: THREE.Camera | null = null;
  private looks = new Map<string, Look>();
  private lookOf = new Map<number, string>();
  /** 먼 건물 묶음 · 건물 종류·변형마다 하나인 아주 먼 모양 */
  readonly far = new FarBuildings();
  /** 아주 먼 모양으로 바꾸는 거리 (자동 화질이 줄인다) */
  veryFar = BUILDING_LOD.veryFar;
  private kinds = new Map<string, FarShape>();
  onPartShown: ((uid: number, p: THREE.Vector3, stage: import('../data/stages').StageId, dur: number) => void) | null = null;

  constructor(
    private terrain: Terrain,
    private construction: ConstructionSystem,
    private labels: WorldLabels,
  ) {
    this.group.add(this.smoke.points, this.far.group);
    this.selection = new THREE.Group();
    this.selection.visible = false;
    this.group.add(this.selection);
  }

  /** 터 아래 흙더미가 지면까지 닿을 깊이 */
  private layout(b: BuildingState) {
    return getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
  }

  padDepth(b: BuildingState): number {
    let min = Infinity;
    // 몸채 다각형 안·둘레 샘플 (돌린 건물도 실제 모양대로)
    for (const lp of this.layout(b).core) {
      const p = polyToWorld(lp, b.x, b.z, b.rot);
      for (const [x, z] of [...samplesIn(p, 1), ...p]) min = Math.min(min, this.terrain.heightAt(x, z));
    }
    const k = BUILDING_LOD.padStep;
    return Math.ceil(Math.max(0.4, b.baseY - min + 0.4) / k) * k;
  }

  visual(uid: number) {
    return this.visuals.get(uid);
  }

  private create(b: BuildingState): BuildingVisual {
    const def = Registry.building(b.defId);
    const o = { seed: b.seed ?? b.uid, padDepth: def.structure === 'mine' ? 0 : this.padDepth(b), variantId: b.variantId, mineWall: b.mine?.wall, podium: b.podium };
    const key = `${def.id}|${JSON.stringify(o)}`;
    let look = this.looks.get(key);
    if (!look) {
      const model = generateHanok(def, o);
      const L = this.layout(b); let radius = 4;
      for (const p of [L.eave, ...L.core]) for (const [x, z] of p) radius = Math.max(radius, Math.hypot(x, z));
      this.looks.set(key, (look = { model, baked: null, far: null, very: null, job: null, kind: `${def.id}|${b.variantId}|${o.mineWall ?? ''}|${o.podium ? JSON.stringify(o.podium) : ''}`, users: 0, radius: radius + model.top.y }));
    }
    look.users++;
    this.lookOf.set(b.uid, key);
    const model = look.model, v = new BuildingVisual(def, model), lk = look;
    v.sharedModel = true;
    v.share = (make) => (lk.baked ??= make());
    v.group.position.set(b.x, b.baseY, b.z);
    v.group.rotation.y = b.rot;
    v.onSangryang = () => {
      this.labels.flash('<b>상량</b><span>종도리를 올렸다</span>', 'sangryang', v.group.localToWorld(model.ridge.clone()), 3.2);
    };
    v.onReveal = (local, stage, dur) => { if (b.status !== 'complete') this.onPartShown?.(b.uid, v.group.localToWorld(local.clone()), stage, dur); };
    this.group.add(v.group);
    this.visuals.set(b.uid, v);
    return v;
  }

  /** 건물별 더미 비율 (main: 가구 곳간 · 계절) */
  extraStock: ((b: BuildingState, set: (k: StockKey, frac: number) => void) => void) | null = null;

  /** 건물을 치울 때: 그 생김새를 쓰는 집이 더 없으면 형상을 버린다 */
  private release(uid: number) {
    const key = this.lookOf.get(uid), l = key != null ? this.looks.get(key) : undefined;
    this.lookOf.delete(uid); this.far.remove(uid);
    if (!l || --l.users > 0) return;
    for (const g of l.model.geoms.values()) g.dispose();
    if (l.baked) disposeBaked(l.baked);
    if (l.far) this.far.dropShape(l.far);
    this.looks.delete(key!);
  }

  /** 화면 밖은 끄고, 먼 완공 건물은 생김새마다 한 번에 그린다 */
  private cull(buildings: BuildingState[]) {
    const cam = this.camera, at = this.camPos;
    if (!cam || !at) return;
    cam.updateMatrixWorld();
    _fr.setFromProjectionMatrix(_pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const L = BUILDING_LOD;
    for (const b of buildings) {
      const v = this.visuals.get(b.uid), l = this.looks.get(this.lookOf.get(b.uid) ?? '');
      if (!v || !l) continue;
      _sp.center.copy(v.group.position); _sp.radius = l.radius + L.shadowPad;
      const d = at.distanceTo(v.group.position), was = this.far.level(b.uid);
      let level: 0 | 1 | 2 = 0;
      const own = v.isBaked && this.shapes(l) && d > SHADOW.simple;
      if (own && !this.far.has(b.uid)) { v.group.updateMatrix(); this.far.add(b.uid, l.far!, l.very!, v.group.matrix); }
      if (own && d > L.far + (was ? -1 : 1) * L.band) level = d > this.veryFar + (was === 2 ? -1 : 1) * L.veryBand ? 2 : 1;
      // 아주 가깝지 않으면 그림자는 간단한 모양이 드리운다
      v.setSoft(own);
      this.far.setSoft(b.uid, own);
      // 먼 것은 묶음이 낱개로 화면 밖을 거른다 (그림자는 빛 쪽에서 따로 거른다)
      this.far.setLevel(b.uid, level);
      v.group.visible = !level && _fr.intersectsSphere(_sp);
    }
  }

  /** 이 생김새의 먼 모양이 다 되었는가 (아니면 만들 차례에 넣는다. 될 때까지는 가까운 모양 그대로) */
  private shapes(l: Look): boolean {
    if (l.far) return true;
    if (!l.job && l.baked?.far) { l.job = this.build(l, l.baked.far); this.jobs.push(l); }
    return false;
  }
  private *build(l: Look, make: () => Generator<void, FarTris>): Generator<void, void> {
    const t = yield* make();
    yield;
    let very = this.kinds.get(l.kind);
    if (!very) {
      const all = { pos: new Float32Array(t.body.pos.length + (t.tile?.pos.length ?? 0)), col: new Float32Array(t.body.pos.length + (t.tile?.pos.length ?? 0)) };
      all.pos.set(t.body.pos); all.col.set(t.body.col);
      if (t.tile) { all.pos.set(t.tile.pos, t.body.pos.length); all.col.set(t.tile.col, t.body.pos.length); }
      const straw = !l.model.roofCheck, c = new THREE.Color(l.model.palette[straw ? 'thatch' : 'tile'] ?? BASE_COLORS[straw ? 'thatch' : 'tile']);
      very = this.far.shape(yield* veryFar(l.model, all, { straw, color: [c.r, c.g, c.b], uv: FAR_SHAPE.tileUv }));
      this.kinds.set(l.kind, very);
      yield;
    }
    l.very = very; l.far = this.far.shape(t);
  }
  /** 먼 모양 만들기를 ms만큼만 잇는다 (불러오기 화면 뒤에서는 Infinity로 끝까지) */
  makeFar(ms: number) {
    const t0 = performance.now();
    while (this.jobs.length && performance.now() - t0 < ms) {
      const l = this.jobs[0];
      if (!l.users || l.job!.next().done) { this.jobs.shift(); l.job = null; }
    }
  }
  private jobs: Look[] = [];
  /** 다음 장에 먼 모양을 끝까지 만든다 (마을을 한꺼번에 세운 시험 장면) */
  rush = false;

  private frameNo = 0;
  private alive = new Set<number>();
  /** 놀이가 한 번이라도 흘렀는가 (흐른 뒤로는 저장량을 틱에서만 맞춘다) */
  private live = false;
  private ticks = 0;
  private done = new Set<number>();
  /**
   * 틱마다: 짓는 건물의 나온 부재와 창고 더미를 맞춘다.
   * 벽·기둥·더미의 충돌체가 여기서 나오므로, 화면 장수나 배속과 상관없이 같은 틱에 바뀌어야 한다
   */
  tick(buildings: BuildingState[]) {
    this.live = true;
    const turn = ++this.ticks;
    for (const b of buildings) {
      const v = this.visuals.get(b.uid) ?? this.create(b), complete = b.status === 'complete';
      if (!complete) this.done.delete(b.uid);
      else if (this.done.has(b.uid) && (turn + b.uid) % BUILDING_LOD.stockTicks !== 0) continue;
      else this.done.add(b.uid);
      this.fit(b, v);
    }
  }
  /** 저장량만큼의 더미와 지은 만큼의 부재 */
  private fit(b: BuildingState, v: BuildingVisual) {
    for (const [res, f] of this.stock) v.setStock(res, f);
    // 임시 저장이 있는 건물: 그 자원 더미는 이 건물의 저장량을 따른다 (비면 받침목만)
    const buf = bufferOf(v.def, b.variantId);
    if (buf) {
      const amt = b.buffer?.[buf.resource] ?? 0;
      v.setStock(buf.resource, amt / buf.capacity);
      if (buf.byproduct) v.setStock(buf.byproduct.resource, (b.buffer?.[buf.byproduct.resource] ?? 0) / buf.byproduct.capacity);
    }
    // 건물마다 따로 정하는 더미 (가구 곳간 볏섬 = 가구 곳간 쌀 · 계절 나무·박·멍석)
    this.extraStock?.(b, (k, f) => v.setStock(k, f));
    // 창고: 마당 더미는 자원별 저장량(자원별 상한 대비)을 따른다
    const role = storageOf(v.def);
    if (role && b.status === 'complete') {
      for (const r of RESOURCES) v.setStock(r.id, (b.store?.[r.id] ?? 0) / (role.caps?.[r.id] ?? role.capacity));
      // 포장 구역 더미: 그 포장을 쓰는 자원들의 저장량 합 / 상한 합
      for (const pk of PACKAGING_ORDER) {
        let have = 0, cap = 0;
        for (const id of resourcesOfPackaging(pk)) {
          const c = role.caps?.[id];
          if (c === undefined) continue;
          have += b.store?.[id] ?? 0; cap += c;
        }
        if (cap > 0) v.setStock(`pack:${pk}`, have / cap);
      }
    }
    v.sync(b.stageIndex, this.construction.stageFraction(b), this.construction.siteStock(b));
  }

  frame(dt: number, buildings: BuildingState[]) {
    const alive = this.alive, turn = ++this.frameNo;
    alive.clear();
    BuildingVisual.quota = BUILDING_LOD.propsPerFrame;
    this.makeFar(BUILDING_LOD.farMs);
    for (const b of buildings) {
      alive.add(b.uid);
      const v = this.visuals.get(b.uid) ?? this.create(b);
      if (b.status === 'complete' && v.model.smoke) {
        this.smoke.emit(b.uid, v.group.localToWorld(v.model.smoke.clone()), dt);
      }
      // 다 지어 굽기까지 끝난 건물은 몇 장에 한 번만 저장량·모습을 맞춘다 (건물마다 차례를 흩는다)
      if (b.status === 'complete' && v.settled && (turn + b.uid) % BUILDING_LOD.settledEvery !== 0) continue;
      const buf = bufferOf(v.def, b.variantId);
      if (buf) {
        const amt = b.buffer?.[buf.resource] ?? 0;
        const fk = `full${b.uid}`;
        if (b.status === 'complete' && amt >= buf.capacity - 1e-6) {
          const none = this.noStore(buf.resource);
          this.labels.set(fk, none
            ? `<b>보관할 곳이 없음</b><span>${resName[buf.resource]} ${Math.floor(amt)}/${buf.capacity} · ${categoryOf(buf.resource) === 'food' ? '식량 창고' : '자재 창고'}를 지어야 함</span>`
            : `<b>저장 공간 가득 참</b><span>${resName[buf.resource]} ${Math.floor(amt)}/${buf.capacity} · 창고로 날라야 함</span>`, 'stall', () => v.group.localToWorld(v.model.top.clone()));
        } else this.labels.remove(fk);
      }
      if (!this.live || b.status !== 'complete') this.fit(b, v);
      v.frame(dt);
      // 자재 부족 표시
      const key = `stall${b.uid}`;
      if (b.status === 'stalled') {
        const miss = Object.entries(this.construction.missing(b))
          .map(([k, n]) => `${resName[k] ?? k} ${Math.ceil(n ?? 0)}`).join(' · ');
        this.labels.set(key, `<b>자재 부족</b><span>${miss}</span>`, 'stall', () => v.group.localToWorld(v.model.top.clone()));
      } else this.labels.remove(key);
    }
    for (const [uid, v] of this.visuals) {
      if (!alive.has(uid)) {
        this.group.remove(v.group);
        v.dispose();
        this.release(uid);
        this.visuals.delete(uid);
        this.labels.remove(`stall${uid}`);
        this.labels.remove(`full${uid}`);
        if (this.selected === uid) this.select(null, buildings);
      }
    }
    this.cull(buildings);
    if (this.rush) { this.rush = false; this.makeFar(Infinity); }
    this.smoke.update(dt);
  }

  /** 완공 연출 */
  celebrate(uid: number) {
    const v = this.visuals.get(uid);
    if (!v) return;
    this.labels.flash('<b>완공</b><span>건물이 다 지어졌다</span>', 'complete', v.group.localToWorld(v.model.top.clone()), 3);
  }

  /** 지면 좌표에 있는 건물 */
  pick(x: number, z: number, buildings: BuildingState[]): number | null {
    for (const b of buildings) {
      const L = this.layout(b);
      const [lx, lz] = unxform(x, z, b.x, b.z, b.rot);
      if (pointInPoly(lx, lz, L.eave) || L.core.some((p) => pointInPoly(lx, lz, p))) return b.uid;
    }
    return null;
  }

  select(uid: number | null, buildings: BuildingState[]) {
    this.selected = uid;
    this.selection.clear();
    const b = uid != null ? buildings.find((x) => x.uid === uid) : undefined;
    if (!b) { this.selection.visible = false; return; }
    // 실제 점유 영역(ㄱ자 등)의 테두리
    const mat = new THREE.MeshBasicMaterial({ color: 0x9c2f26, transparent: true, opacity: 0.85, depthWrite: false });
    const t = 0.12;
    // 몸채 외곽(ㄱ자 등)을 따라 — 각 변을 그 방향으로 돌린 얇은 띠
    const L = this.layout(b);
    for (const poly of L.core.slice(0, 1)) {
      poly.forEach((a, i) => {
        const c = poly[(i + 1) % poly.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 1e-4) return;
        const m = new THREE.Mesh(new THREE.BoxGeometry(len + t, 0.06, t), mat);
        m.position.set((a[0] + c[0]) / 2, 0.06, (a[1] + c[1]) / 2);
        m.rotation.y = -Math.atan2(c[1] - a[1], c[0] - a[0]);
        this.selection.add(m);
      });
    }
    this.selection.position.set(b.x, b.baseY, b.z);
    this.selection.rotation.y = b.rot;
    this.selection.visible = true;
  }

  stats() {
    let calls = 0, parts = 0, baked = 0;
    for (const v of this.visuals.values()) { calls += v.drawCalls; parts += v.partCount; if (v.isBaked) baked++; }
    return { count: this.visuals.size, calls, parts, baked };
  }
}
