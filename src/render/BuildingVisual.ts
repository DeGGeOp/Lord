import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingDef, MatKey } from '../data/buildings/types';
import { BUILDING_LOD } from '../data/renderLod';
import type { ResourceId, StockKey } from '../data/resources';
import { STAGES, type StageId } from '../data/stages';
import { primitives } from './hanok/geometry';
import { visibleOnly } from './hanok/farShape';
import type { FarTris } from './FarBuildings';
import { BASE_COLORS, bakedMaterial, farTileMaterial, latticeMaterial, latticeUvScale, partMaterial, type LatticePattern } from './hanok/materials';
import type { Appear, HanokModel, PartSpec } from './hanok/types';

/** 지붕 감추기에서 함께 감추는 단계 (서까래 + 지붕) */
import { ease } from './Tween';

/** 부재 상자 (건물 로컬 축 정렬) */
export interface PartBox { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; aux?: boolean }

interface Batch {
  mesh: THREE.InstancedMesh;
  fade: THREE.InstancedBufferAttribute;
  color: number;
  geomKey: string;
  /** 재고 연동 부재 묶음 (병합하지 않고 남긴다) */
  stock: boolean;
  /** 여닫이 문짝 묶음 (병합하지 않고 남겨 여닫는다) */
  door: boolean;
}

/** 완공 모습을 병합한 형상 (같은 생김새의 건물이 함께 쓴다) */
export interface BakedSet {
  list: { name: string; geo: THREE.BufferGeometry; mat: () => THREE.Material }[];
  /** 멀리서 볼 간단한 모양: 몸체 · 기와 판 */
  /** 먼 모양 만들기 (여러 장에 나눠 한다 — render/BuildingRenderer) */
  far: (() => Generator<void, FarTris>) | null;
}
export const disposeBaked = (s: BakedSet) => { for (const m of s.list) m.geo.dispose(); };

interface PartRT {
  spec: PartSpec;
  batch: Batch;
  index: number;
  /** 소속 단계 인덱스 (건물 단계 목록 기준, 완공 = 단계 수) */
  sIdx: number;
  rank: number;
  showIdx: number;
  removeIdx: number;
  a: number;
  target: 0 | 1;
  /** 로컬 상자 (shownBoxes가 채운다) */
  box?: PartBox;
  delay: number;
  dur: number;
}

const DUR: Record<Appear, number> = { drop: 0.45, rise: 0.5, slide: 0.5, tilt: 0.95, grow: 0.6, fade: 0.45 };
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _c = new THREE.Color();

/**
 * 한 건물의 3D 표현. 생성기가 만든 부재를 InstancedMesh 묶음으로 올리고,
 * 건설 진행도에 맞춰 부재를 하나씩 등장시킨다 (로직은 모른다 — sync로 상태만 받는다).
 * 완공 후 애니메이션이 끝나면 재질별로 병합(bake)해 드로우콜을 줄인다.
 */
const _v = new THREE.Vector3();

/** 부재가 나타나는 단계 번호: 정의에 없는 단계의 부재는 그 이전의 가장 가까운 단계에 붙인다 */
export function stageAt(ids: StageId[], id: StageId): number {
  const direct = ids.indexOf(id);
  if (direct >= 0) return direct;
  const canon = (q: StageId) => STAGES.findIndex((s) => s.id === q), c = canon(id);
  let best = 0;
  ids.forEach((sid, i) => { if (canon(sid) <= c) best = i; });
  return best;
}

export class BuildingVisual {
  readonly group = new THREE.Group();
  private parts: PartRT[] = [];
  private batches: Batch[] = [];
  private stageCount: number[] = [];
  private active = new Set<PartRT>();
  private stageIds: StageId[];
  private syncKey = '';
  private baked: THREE.Group | null = null;
  private bakeTimer = 0;
  private piles: MaterialPiles;
  /** 자원별 재고 연동 부재 수 */
  private stockCount = new Map<StockKey, number>();
  private stockFrac = new Map<StockKey, number>();
  /** 상량(종도리) 부재가 올라가는 순간 호출 */
  onSangryang: (() => void) | null = null;
  /** 진행 중에 부재 하나가 나타날 때 (로컬 위치, 단계, 등장 시간) — 옆 일꾼의 마무리 동작 */
  onReveal: ((local: THREE.Vector3, stage: StageId, dur: number) => void) | null = null;
  private byStage: PartRT[][] = [];
  private curStage = 0;
  private curReveal = 0;
  /** 충돌체 부재가 바뀐 횟수 (ColliderSystem이 보고 다시 만든다) */
  colVer = 0;
  /** 문짝 열린 각 (문 번호 → 라디안) */
  private doorAng = new Map<number, number>();

  /** 같은 생김새의 병합 형상을 얻는다 (없으면 make로 만들어 둔다). 비면 혼자 쓴다 */
  share: ((make: () => BakedSet) => BakedSet) | null = null;
  /** 모델을 다른 건물과 함께 쓴다 (버릴 때 형상을 지우지 않는다) */
  sharedModel = false;
  bakedSet: BakedSet | null = null;

  constructor(readonly def: BuildingDef, readonly model: HanokModel) {
    this.stageIds = [...def.stages.map((s) => s.id as StageId), 'complete'];
    const palette = model.palette;
    const prims = primitives();

    const stageIndexOf = (id: StageId) => stageAt(this.stageIds, id);

    // 묶음(지오메트리 × 색) 단위로 인스턴스 배정
    const groups = new Map<string, PartSpec[]>();
    for (const p of model.parts) {
      const color = palette[p.mat] ?? BASE_COLORS[p.mat];
      const key = `${p.geom}|${color}|${p.stock ? 's' : ''}|${p.door ? 'd' : ''}|${p.pattern ?? ''}`;
      if (p.stock) this.stockCount.set(p.stock, Math.max(this.stockCount.get(p.stock) ?? 0, (p.stockRank ?? 0) + 1));
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(p);
    }
    for (const [key, list] of groups) {
      const [geomKey, colorStr, stockFlag, doorFlag, pat] = key.split('|');
      const src = model.geoms.get(geomKey) ?? prims[geomKey];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', src.attributes.position);
      geo.setAttribute('normal', src.attributes.normal);
      if (src.attributes.shade) geo.setAttribute('shade', src.attributes.shade);
      if (pat && src.attributes.uv) geo.setAttribute('uv', src.attributes.uv);
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1);
      geo.setAttribute('instFade', fade);
      geo.boundingSphere = null;
      const color = Number(colorStr);
      const mesh = new THREE.InstancedMesh(geo, pat ? latticeMaterial(pat as LatticePattern) : partMaterial(color, !!src.attributes.shade), list.length);
      mesh.castShadow = !pat;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const batch: Batch = { mesh, fade, color, geomKey, stock: stockFlag === 's', door: doorFlag === 'd' };
      this.batches.push(batch);
      this.group.add(mesh);
      list.forEach((spec, index) => {
        mesh.setMatrixAt(index, ZERO);
        const t = spec.tint ?? 1;
        mesh.setColorAt(index, _c.setRGB(t, t, t));
        this.parts.push({
          spec, batch, index,
          sIdx: stageIndexOf(spec.stage),
          rank: 0,
          showIdx: stageIndexOf(spec.stage),
          removeIdx: spec.removeAt ? stageIndexOf(spec.removeAt) : -1,
          a: 0, target: 0, delay: 0, dur: DUR[spec.appear],
        });
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // 단계별 등장 순위
    this.stageCount = this.stageIds.map(() => 0);
    const byStage = this.stageIds.map(() => [] as PartRT[]);
    for (const p of this.parts) if (!p.spec.timed) byStage[p.sIdx].push(p);
    byStage.forEach((list, i) => {
      list.sort((a, b) => a.spec.order - b.spec.order);
      list.forEach((p, r) => (p.rank = r));
      this.stageCount[i] = list.length;
    });
    this.byStage = byStage;

    this.piles = new MaterialPiles(model.pileOrigin);
    this.group.add(this.piles.group);
  }

  /** 건설 상태 반영. stageIndex = 진행 중 단계 (완공이면 단계 수), frac = 그 단계 진행률 */
  sync(stageIndex: number, frac: number, stock: Partial<Record<ResourceId, number>>) {
    const cur = Math.min(stageIndex, this.stageIds.length - 1);
    const count = this.stageCount[cur] ?? 0;
    const reveal = cur === this.stageIds.length - 1 ? count : Math.floor(frac * count + 1e-6);
    this.curStage = cur;
    this.curReveal = reveal;
    this.piles.update(cur === this.stageIds.length - 1 ? {} : stock);
    let sk = '';
    for (const [r, f] of this.stockFrac) sk += `${r}${Math.round(f * 100)}`;
    const key = `${cur}:${reveal}:${sk}`;
    if (key === this.syncKey) return;
    const prevCur = Number(this.syncKey.split(':')[0] ?? -1);
    const first = this.syncKey === '';
    this.syncKey = key;

    const changes: PartRT[] = [];
    for (const p of this.parts) {
      let vis: boolean;
      if (p.spec.timed) vis = cur >= p.showIdx;
      else vis = p.sIdx < cur || (p.sIdx === cur && p.rank < reveal);
      if (p.removeIdx >= 0 && cur >= p.removeIdx) vis = false;
      if (vis && p.spec.stock) {
        const n = this.stockCount.get(p.spec.stock) ?? 0;
        vis = (p.spec.stockRank ?? 0) < Math.round((this.stockFrac.get(p.spec.stock) ?? 1) * n);
      }
      const t: 0 | 1 = vis ? 1 : 0;
      if (t !== p.target) {
        changes.push(p);
        p.target = t;
        if (p.spec.collide) this.colVer++;
      }
    }
    if (!changes.length) return;

    // 단계를 건너뛰었거나 처음 불러온 경우는 즉시 반영
    const progressive = changes.filter((p) => !p.spec.timed && !(p.removeIdx >= 0 && p.target === 0));
    const stockOnly = !first && cur === prevCur && changes.every((p) => p.spec.stock);
    const instant = first || progressive.length > 80 || Math.abs(cur - prevCur) > 1;
    let showDelay = 0, hideDelay = 0;
    for (const p of changes) {
      const timedLike = p.spec.timed || (p.removeIdx >= 0 && p.target === 0);
      if (instant && !(timedLike && !first && Math.abs(cur - prevCur) <= 1)) {
        p.a = p.target;
        p.delay = 0;
        this.write(p);
        this.active.delete(p);
        continue;
      }
      if (p.target === 0 && !timedLike) {
        p.a = 0;
        this.write(p);
        this.active.delete(p);
        continue;
      }
      if (timedLike) {
        // 재고 더미는 한꺼번에 많이 바뀔 수 있어 간격을 짧게 (저장량이 크게 바뀌어도 금방 다 보이게)
        p.delay = p.target ? (showDelay += p.spec.stock ? 0.012 : p.spec.stagger ?? 0.035) : (hideDelay += 0.025);
      } else {
        p.delay = 0;
        if (p.spec.tag === 'sangryang' && p.target === 1) this.onSangryang?.();
        if (p.target === 1 && this.onReveal) this.onReveal(_v.setFromMatrixPosition(p.spec.matrix), p.spec.stage, p.dur);
      }
      this.active.add(p);
    }
    if (this.baked && !stockOnly) this.unbake();
    // 처음부터 다 지은 건물(불러오기)은 부재를 화면 카드에 올리지 않고 바로 병합한다
    this.bakeTimer = first && instant ? 9 : 0;
  }

  /** 지금 단계에서 아직 안 나타난 부재 n개의 로컬 위치 (다음에 올라갈 순서대로) */
  upcoming(n: number): THREE.Vector3[] {
    const list = this.byStage[this.curStage] ?? [];
    const out: THREE.Vector3[] = [];
    // 위치는 지오메트리 가운데 (지붕면처럼 변환 원점이 바닥에 있는 부재도 실제 높이로)
    for (let i = this.curReveal; i < list.length && out.length < n; i++) {
      const g = list[i].batch.mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      out.push(g.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(list[i].spec.matrix));
    }
    return out;
  }

  /** 지금 켜진 충돌체 id (보일 부재 = target 1) */
  colliderIds(): Set<string> {
    const out = new Set<string>();
    for (const p of this.parts) if (p.target === 1 && p.spec.collide) out.add(p.spec.collide);
    return out;
  }

  /** 문짝 각 (렌더만) */
  setDoor(id: number, ang: number) {
    if (Math.abs((this.doorAng.get(id) ?? 0) - ang) < 1e-3) return;
    this.doorAng.set(id, ang);
    for (const p of this.parts) if (p.spec.door?.id === id && p.a > 0) this.write(p);
  }

  /**
   * 지금 보이는 부재의 상자 (건물 로컬, y는 기단 바닥 기준) — 망치질 일꾼이 칠 면을 찾는다.
   * 자재 더미(재고 부재)는 뺀다. 상자는 처음 물을 때 한 번 계산해 둔다.
   */
  shownBoxes(): PartBox[] {
    const out: PartBox[] = [];
    for (const p of this.parts) {
      if (p.target !== 1 || p.a < 0.6 || p.batch.stock) continue;
      if (!p.box) {
        const g = p.batch.mesh.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const bb = g.boundingBox!.clone().applyMatrix4(p.spec.matrix);
        // aux = 비계·깃발처럼 시간으로 나타나는 보조 부재 (칠 곳으로는 실제 부재 다음)
        p.box = { x0: bb.min.x, y0: bb.min.y, z0: bb.min.z, x1: bb.max.x, y1: bb.max.y, z1: bb.max.z, aux: !!p.spec.timed };
      }
      out.push(p.box);
    }
    return out;
  }

  /** 재고 비율 (0~1) — 장작더미·돌더미 양이 따라 변한다 */
  setStock(res: StockKey, frac: number) {
    if (!this.stockCount.has(res)) return;
    this.stockFrac.set(res, THREE.MathUtils.clamp(frac, 0, 1));
  }

  /** 움직이는 부재가 없고 굽기도 끝났는가 */
  get settled() { return !!this.baked && !this.active.size && (this.loose <= 0 || !this.group.visible); }

  /** 재고 더미·문짝을 한 장으로 합친 것. 바뀌면 풀고, 잠잠해지면 다시 합친다 */
  private props: THREE.Group | null = null;
  private loose = 0;
  /** 이번 장에 더 합쳐도 되는 건물 수 (BuildingRenderer가 장마다 채운다) */
  static quota = 0;
  private loosen() {
    this.loose = BUILDING_LOD.propsQuiet;
    if (!this.props) return;
    this.group.remove(this.props);
    for (const m of this.props.children as THREE.Mesh[]) m.geometry.dispose();
    this.props = null;
    for (const b of this.batches) b.mesh.visible = true;
  }
  private joinProps() {
    this.loose = 0;
    const g = new THREE.Group();
    for (const m of this.collect((p) => p.a >= 1 && !!(p.spec.stock || p.spec.door), (p) => this.matrixOf(p), true)) {
      const mesh = new THREE.Mesh(m.geo, m.mat());
      mesh.castShadow = m.name !== 'lattice'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
      g.add(mesh);
    }
    this.props = g;
    this.group.add(g);
    for (const b of this.batches) if (b.stock || b.door) b.mesh.visible = false;
  }

  /** 그림자를 간단한 모양이 대신 드리우는가 (render/FarBuildings) */
  private soft = false;
  setSoft(on: boolean) {
    if (on === this.soft || !this.baked) return;
    this.soft = on;
    for (const m of this.baked.children) if (m.name === 'main' || m.name === 'slab') m.castShadow = !on;
  }

  frame(dt: number) {
    if (this.active.size) {
      for (const p of this.active) {
        if (p.delay > 0) { p.delay -= dt; continue; }
        const dir = p.target ? 1 : -1;
        p.a = THREE.MathUtils.clamp(p.a + (dt / p.dur) * dir, 0, 1);
        this.write(p);
        if (p.a === p.target) this.active.delete(p);
      }
      for (const b of this.batches) {
        b.mesh.instanceMatrix.needsUpdate = true;
        b.fade.needsUpdate = true;
      }
    } else if (!this.baked && this.syncKey.startsWith(`${this.stageIds.length - 1}:`)) {
      this.bakeTimer += dt;
      if (this.bakeTimer > 0.8) this.bake();
    } else if (this.loose > 0 && this.group.visible) {
      this.loose -= dt;
      if (this.loose <= 0) { if (BuildingVisual.quota > 0) { BuildingVisual.quota--; this.joinProps(); } else this.loose = 1e-3; }
    }
  }

  /** 부재의 지금 자리 (등장 움직임·문 연 각) */
  private matrixOf(p: PartRT): THREE.Matrix4 {
    const m = animMatrix(p.spec, p.a, _m);
    const d = p.spec.door;
    const ang = d ? this.doorAng.get(d.id) ?? 0 : 0;
    if (d && ang) {
      // 경첩 축(세로)으로 돌린다
      _t.makeTranslation(-d.hx, 0, -d.hz);
      m.premultiply(_t);
      _t.makeRotationY(ang * d.sign);
      m.premultiply(_t);
      _t.makeTranslation(d.hx, 0, d.hz);
      m.premultiply(_t);
    }
    return m;
  }

  private write(p: PartRT) {
    const { mesh, fade } = p.batch;
    if (this.baked && (p.batch.stock || p.batch.door)) this.loosen();
    if (p.a <= 0) {
      mesh.setMatrixAt(p.index, ZERO);
      fade.setX(p.index, 0);
    } else {
      const m = this.matrixOf(p);
      mesh.setMatrixAt(p.index, m);
      fade.setX(p.index, Math.min(1, p.a * 1.6));
    }
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
  }

  /** 완공: 보이는 부재를 정점색으로 구워 병합 (건물당 드로우콜 1~3: 몸체 · 기와 한 장씩 · 기와 바탕 판) */
  private bake() {
    const set = (this.bakedSet = this.share ? this.share(() => this.makeBaked()) : this.makeBaked());
    const grp = new THREE.Group();
    for (const m of set.list) {
      const mesh = new THREE.Mesh(m.geo, m.mat());
      mesh.castShadow = m.name === 'main' || m.name === 'slab';
      mesh.receiveShadow = true;
      mesh.name = m.name;
      mesh.matrixAutoUpdate = false;
      grp.add(mesh);
    }
    this.baked = grp;
    this.group.add(grp);
    for (const b of this.batches) {
      if (b.stock || b.door) continue;
      // 화면 카드 메모리를 비운다. 함께 쓰는 기본 형상(position 등)은 지우지 않게 떼어 놓고 버린다
      this.group.remove(b.mesh);
      const g = b.mesh.geometry, keep: [string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute][] = [];
      for (const k of ['position', 'normal', 'shade', 'uv']) if (g.attributes[k]) { keep.push([k, g.attributes[k] as THREE.BufferAttribute]); g.deleteAttribute(k); }
      g.dispose(); b.mesh.dispose();
      for (const [k, a] of keep) g.setAttribute(k, a);
    }
    this.piles.group.visible = false;
    this.soft = false;
    this.loose = this.batches.some((b) => b.stock || b.door) ? 1e-3 : 0;
    this.lodFar = !this.lodFar;
    this.setLod(!this.lodFar);
  }

  /** 멀리서 볼 모양: 작은 부재·안 보이는 부재를 빼고 둥근 나무는 네모로 */
  private makeFar(): BakedSet['far'] {
    const L = BUILDING_LOD, list = this.parts.filter((p) => p.target === 1 && !p.spec.buried && !p.spec.stock && p.spec.lod !== 'detail' && !L.hiddenMats.includes(p.spec.mat)).map((p) => ({ spec: p.spec, color: p.batch.color }));
    return () => farTris(this.def.id, this.model, list);
  }

  private makeBaked(): BakedSet {
    return { list: this.collect((p) => p.target === 1 && !p.spec.buried && !p.spec.stock && !p.spec.door, (p) => p.spec.matrix), far: this.makeFar() };
  }

  /** 고른 부재를 정점색으로 구워 합친다. whole = 자세한 부재도 몸체에 */
  private collect(pick: (p: PartRT) => boolean, at: (p: PartRT) => THREE.Matrix4, whole = false): BakedSet['list'] {
    const prims = primitives();
    const lists: Record<'main' | 'detail' | 'slab', THREE.BufferGeometry[]> = { main: [], detail: [], slab: [] };
    const pats = new Map<LatticePattern, THREE.BufferGeometry[]>();
    const _s = new THREE.Vector3();
    const col = new THREE.Color();
    for (const p of this.parts) {
      if (!pick(p)) continue;
      const mx = at(p);
      const src = this.model.geoms.get(p.spec.geom) ?? prims[p.spec.geom];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', src.attributes.position.clone());
      g.setAttribute('normal', src.attributes.normal.clone());
      if (p.spec.pattern && src.attributes.uv) {
        // 살 판: 판 크기만큼 uv를 늘려 무늬 반복 크기를 지킨다
        const uv = src.attributes.uv.clone();
        const m = p.spec.matrix.elements;
        _s.set(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), 0);
        const [ku, kv] = latticeUvScale(p.spec.pattern, _s.x, _s.y);
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ku, uv.getY(i) * kv);
        g.setAttribute('uv', uv);
        g.applyMatrix4(mx);
        let l = pats.get(p.spec.pattern);
        if (!l) pats.set(p.spec.pattern, (l = []));
        l.push(g);
        continue;
      }
      const slab = !whole && p.spec.lod === 'slab' && !!src.attributes.uv;
      if (slab) g.setAttribute('uv', src.attributes.uv.clone());
      g.applyMatrix4(mx);
      col.setHex(p.batch.color).multiplyScalar(p.spec.tint ?? 1);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      const sh = src.attributes.shade;
      for (let i = 0; i < n; i++) {
        const k = sh ? sh.getX(i) : 1;
        arr[i * 3] = col.r * k; arr[i * 3 + 1] = col.g * k; arr[i * 3 + 2] = col.b * k;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      lists[slab ? 'slab' : !whole && p.spec.lod === 'detail' ? 'detail' : 'main'].push(g);
    }
    const out: BakedSet['list'] = [];
    for (const key of ['main', 'detail', 'slab'] as const) {
      const list = lists[key];
      const merged = list.length ? mergeGeometries(list, false) : null;
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      out.push({ name: key, geo: merged, mat: bakedMaterial });
    }
    for (const [pat, list] of pats) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      out.push({ name: 'lattice', geo: merged, mat: () => latticeMaterial(pat, true) });
    }
    return out;
  }

  /** 기와 LOD: 멀면 기와 한 장씩을 숨기고 바탕 판에 기와 줄 텍스처를 입힌다 (완공·병합 후에만) */
  private lodFar = false;
  setLod(far: boolean) {
    if (far === this.lodFar) return;
    this.lodFar = far;
    if (!this.baked) return;
    for (const m of this.baked.children as THREE.Mesh[]) {
      if (m.name === 'detail') m.visible = !far;
      if (m.name === 'slab') m.material = far ? farTileMaterial() : bakedMaterial();
    }
  }

  private unbake() {
    if (!this.baked) return;
    this.loosen();
    this.loose = 0;
    this.group.remove(this.baked);
    if (this.bakedSet && !this.share) disposeBaked(this.bakedSet);
    this.baked = null; this.bakedSet = null;
    for (const b of this.batches) this.group.add(b.mesh);
    this.piles.group.visible = true;
  }

  get isBaked() { return !!this.baked; }
  get partCount() { return this.parts.length; }
  get drawCalls() {
    return this.baked
      ? this.baked.children.length + (this.props ? this.props.children.length : this.batches.filter((b) => b.stock || b.door).length)
      : this.batches.length + this.piles.group.children.length;
  }

  dispose() {
    this.unbake();
    for (const b of this.batches) { b.mesh.geometry.dispose(); b.mesh.dispose(); }
    if (!this.sharedModel) for (const g of this.model.geoms.values()) g.dispose();
    this.piles.dispose();
  }
}

const keepCache = new Map<string, Uint32Array>();
/** 멀리서 볼 모양 */
function* farTris(id: string, model: HanokModel, parts: { spec: PartSpec; color: number }[]): Generator<void, FarTris> {
  const prims = primitives(), L = BUILDING_LOD, main: THREE.BufferGeometry[] = [], slab: THREE.BufferGeometry[] = [];
  const col = new THREE.Color(), v = [0, 0, 0];
  let hash = 7, turn = 0;
  for (const p of parts) {
    if (++turn % 40 === 0) yield;
    const own = model.geoms.get(p.spec.geom);
    const isSlab = p.spec.lod === 'slab' && !!own?.attributes.uv, e = p.spec.matrix.elements;
    let src = own ?? prims[p.spec.geom];
    if (!own) {
      for (let i = 0; i < 3; i++) v[i] = Math.hypot(e[i * 4], e[i * 4 + 1], e[i * 4 + 2]);
      const [a, b] = [...v].sort((x, y) => y - x);
      if (a < L.dropLong || b < L.dropMid) continue;
      if (/^(log|cyl|post|sukiwa|plinth)/.test(p.spec.geom)) src = prims.box;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    g.setAttribute('normal', src.attributes.normal.clone());
    if (isSlab) g.setAttribute('uv', src.attributes.uv.clone());
    g.applyMatrix4(p.spec.matrix);
    col.setHex(p.color).multiplyScalar(p.spec.tint ?? 1);
    const n = g.attributes.position.count, arr = new Float32Array(n * 3), sh = src.attributes.shade;
    for (let i = 0; i < n; i++) { const k = sh ? sh.getX(i) : 1; arr[i * 3] = col.r * k; arr[i * 3 + 1] = col.g * k; arr[i * 3 + 2] = col.b * k; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    hash = (Math.imul(hash, 31) + n * 2 + +isSlab) | 0;
    (isSlab ? slab : main).push(g);
  }
  const flat = (list: THREE.BufferGeometry[], key: string) => {
    const g = list.map((q) => (q.index ? q.toNonIndexed() : q).attributes[key].array as Float32Array), out = new Float32Array(g.reduce((n, q) => n + q.length, 0));
    let o = 0; for (const q of g) { out.set(q, o); o += q.length; }
    return out;
  };
  const mp = flat(main, 'position'), mc = flat(main, 'color'), sp = flat(slab, 'position'), sc = flat(slab, 'color'), su = flat(slab, 'uv');
  [...main, ...slab].forEach((g) => g.dispose());
  const all = new Float32Array(mp.length + sp.length); all.set(mp); all.set(sp, mp.length);
  const T = L.farTris, nm = mp.length / 9;
  // 짜임이 같은 집은 보이는 면도 같다 (나무 굵기·빛깔만 조금씩 다르다)
  const key = `${id}|${all.length}|${nm}|${hash}`;
  let keep = keepCache.get(key);
  if (!keep) { yield; keepCache.set(key, (keep = yield* visibleOnly(all, model.roofs?.length ? (model.roofCheck ? T.tile : T.straw) : T.other))); }
  yield;
  const take = (src: Float32Array, ids: number[], w: number) => { const o = new Float32Array(ids.length * w); ids.forEach((t, i) => o.set(src.subarray(t * w, t * w + w), i * w)); return o; };
  const a = [...keep].filter((t) => t < nm), b = [...keep].filter((t) => t >= nm).map((t) => t - nm);
  return { body: { pos: take(mp, a, 9), col: take(mc, a, 9) }, tile: b.length ? { pos: take(sp, b, 9), col: take(sc, b, 9), uv: take(su, b, 6) } : null };
}

/** 등장 연출이 적용된 행렬 */
const _gp = new THREE.Vector3();
function animMatrix(spec: PartSpec, a: number, out: THREE.Matrix4): THREE.Matrix4 {
  out.copy(spec.matrix);
  switch (spec.appear) {
    case 'drop': {
      const e = ease.outCubic(a);
      out.premultiply(_t.makeTranslation(0, (1 - e) * (spec.dropH ?? 1), 0));
      break;
    }
    case 'rise': {
      const e = ease.outCubic(a);
      out.premultiply(_t.makeTranslation(0, -(1 - e) * (spec.dropH ?? 0.4), 0));
      break;
    }
    case 'slide': {
      const e = ease.outCubic(a);
      const s = spec.slide;
      if (s) out.premultiply(_t.makeTranslation(s.x * (1 - e), s.y * (1 - e), s.z * (1 - e)));
      break;
    }
    case 'tilt': {
      const e = ease.inOutCubic(a);
      const p = spec.pivot!, ax = spec.axis!;
      const r = new THREE.Matrix4().makeRotationAxis(ax, (spec.angle ?? 1.2) * (1 - e));
      out.premultiply(_t.makeTranslation(-p.x, -p.y, -p.z)).premultiply(r).premultiply(_t.makeTranslation(p.x, p.y, p.z));
      break;
    }
    case 'grow': {
      const e = Math.max(0.02, ease.outQuad(a));
      // 기준점이 없으면 부재 자리(행렬 위치)에서 자란다
      const p = spec.pivot ?? _gp.setFromMatrixPosition(spec.matrix);
      const sx = spec.growAxis === 'x' ? e : 1, sy = spec.growAxis === 'y' ? e : 1, sz = spec.growAxis === 'z' ? e : 1;
      out.premultiply(_t.makeTranslation(-p.x, -p.y, -p.z)).premultiply(new THREE.Matrix4().makeScale(sx, sy, sz)).premultiply(_t.makeTranslation(p.x, p.y, p.z));
      break;
    }
    case 'fade':
      break;
  }
  return out;
}

/** 현장 자재 더미: 반입됐지만 아직 쓰지 않은 자재를 쌓아 보여준다 */
class MaterialPiles {
  readonly group = new THREE.Group();
  private meshes = new Map<ResourceId, THREE.InstancedMesh>();
  private last = '';
  private origin: THREE.Vector3;

  private static spec: Partial<Record<ResourceId, { geom: string; mat: MatKey; per: number; size: [number, number, number]; lying?: boolean }>> = {
    wood:  { geom: 'log', mat: 'wood', per: 1, size: [0.22, 1.1, 0.22], lying: true },
    stone: { geom: 'box', mat: 'stone', per: 1, size: [0.42, 0.26, 0.32] },
    clay:  { geom: 'cone', mat: 'clay', per: 2, size: [0.55, 0.35, 0.55] },
    straw: { geom: 'cyl6', mat: 'thatch', per: 2, size: [0.3, 0.65, 0.3] },
    tile:  { geom: 'box', mat: 'tileDark', per: 4, size: [0.36, 0.14, 0.3] },
  };

  constructor(origin: THREE.Vector3) {
    this.origin = origin.clone();
    const prims = primitives();
    let k = 0;
    for (const [res, sp] of Object.entries(MaterialPiles.spec) as [ResourceId, NonNullable<(typeof MaterialPiles.spec)[ResourceId]>][]) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', prims[sp.geom].attributes.position);
      geo.setAttribute('normal', prims[sp.geom].attributes.normal);
      geo.setAttribute('instFade', new THREE.InstancedBufferAttribute(new Float32Array(12).fill(1), 1));
      const mesh = new THREE.InstancedMesh(geo, partMaterial(BASE_COLORS[sp.mat]), 12);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.slot = k++;
      this.meshes.set(res, mesh);
      this.group.add(mesh);
    }
  }

  update(stock: Partial<Record<ResourceId, number>>) {
    const key = Object.entries(stock).map(([k, v]) => `${k}${Math.ceil(v ?? 0)}`).join();
    if (key === this.last) return;
    this.last = key;
    const m = new THREE.Matrix4();
    for (const [res, mesh] of this.meshes) {
      const sp = MaterialPiles.spec[res]!;
      const n = Math.min(12, Math.ceil((stock[res] ?? 0) / sp.per));
      mesh.count = n;
      const slot = mesh.userData.slot as number;
      const bx = this.origin.x, bz = this.origin.z - slot * 1.15;
      for (let i = 0; i < n; i++) {
        const layer = Math.floor(i / 4), col = i % 4;
        const [sx, sy, sz] = sp.size;
        if (sp.lying) {
          m.makeRotationX(Math.PI / 2);
          m.scale(new THREE.Vector3(sx, sy, sz));
          m.setPosition(bx + (col - 1.5) * 0.18 + layer * 0.09, 0.11 + layer * 0.19, bz);
        } else {
          m.makeRotationY(i * 0.7);
          m.scale(new THREE.Vector3(sx, sy, sz));
          const gx = (col % 2) * 0.36 - 0.18, gz = Math.floor(col / 2) * 0.36 - 0.18;
          m.setPosition(bx + gx, sy / 2 + layer * sy * 0.95, bz + gz);
        }
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const m of this.meshes.values()) { m.geometry.dispose(); m.dispose(); }
  }
}
