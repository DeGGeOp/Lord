import * as THREE from 'three';
import { COMMON_COLORS, type AppearanceDef, type ColorSlot } from '../../data/appearance/types';
import { mulberry32 } from '../../core/rng';
import type { CarryStyle, ToolKind } from './anim';
import { addJige, addLoad, addTool, dress, type LoadKind } from './garments';
import type { Pose } from './Pose';
import { FIXED_COLORS, Rig, type FixedSlot, type PartSlot } from './Rig';

/** 한 사람을 그리는 데 필요한 것 (시뮬레이션과 무관한 렌더 입력) */
export interface PersonView {
  look: AppearanceDef;
  colors: PersonColors;
  x: number;
  y: number;
  z: number;
  heading: number;
  pose: Pose;
  tool?: ToolKind;
  /** 빈 지게라도 등에 지고 있는가 */
  jige?: boolean;
  load?: LoadKind;
  carry?: CarryStyle;
}

export type PersonColors = Record<PartSlot, THREE.Color>;

const SLOTS = Object.keys(COMMON_COLORS) as ColorSlot[];

/** 사람마다 시드로 슬롯 색을 고른다 (조금씩 밝기도 흔든다) */
export function pickColors(look: AppearanceDef, seed: number): PersonColors {
  const rand = mulberry32(seed * 7919 + 13);
  const out = {} as PersonColors;
  for (const s of SLOTS) {
    const list = look.palette[s] ?? COMMON_COLORS[s];
    const c = new THREE.Color(list[Math.floor(rand() * list.length)]);
    const k = s === 'skin' || s === 'hair' ? 1 : 0.95 + rand() * 0.08;
    out[s] = c.multiplyScalar(k);
  }
  for (const [s, v] of Object.entries(FIXED_COLORS) as [FixedSlot, number][]) out[s] = new THREE.Color(v);
  return out;
}

interface Batch { mesh: THREE.InstancedMesh; capacity: number; count: number }
interface TPart { obj: THREE.Mesh; batch: Batch; slot: PartSlot; lod: boolean }
interface Template { rig: Rig; parts: TPart[] }

/**
 * 사람 렌더러 (InstancedMesh).
 * 외형×연장×짐 조합마다 '견본 골격'을 하나만 만들고, 매 프레임 사람마다 견본에 자세를 적용한 뒤
 * 부위 행렬을 같은 (지오메트리, 재질) 묶음의 InstancedMesh 칸에 복사한다.
 * → 드로우콜은 사람 수와 무관하게 부위 종류 수로 고정. 색은 인스턴스 컬러 (재질은 직물·매끈 두 개).
 * 멀리 있는 사람은 고름·대님·비녀 같은 작은 장식을 생략한다.
 */
export class PeopleRenderer {
  readonly group = new THREE.Group();
  /** 이 거리(m)보다 멀면 작은 장식 생략 */
  detailDist = 45;
  drawn = 0;
  private batches = new Map<string, Batch>();
  private templates = new Map<string, Template>();
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sphere = new THREE.Sphere(new THREE.Vector3(), 1.3);
  private cam = new THREE.Vector3();

  constructor() {
    this.group.name = 'people';
  }

  private batch(geo: THREE.BufferGeometry, mat: THREE.Material): Batch {
    const key = geo.uuid + '|' + mat.uuid;
    let b = this.batches.get(key);
    if (!b) {
      b = { mesh: this.makeMesh(geo, mat, 64), capacity: 64, count: 0 };
      this.batches.set(key, b);
    }
    return b;
  }

  private makeMesh(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number) {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    this.group.add(m);
    return m;
  }

  private ensure(b: Batch, need: number) {
    if (need <= b.capacity) return;
    let cap = b.capacity;
    while (cap < need) cap *= 2;
    const old = b.mesh;
    const m = this.makeMesh(old.geometry, old.material as THREE.Material, cap);
    (m.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    (m.instanceColor!.array as Float32Array).set(old.instanceColor!.array as Float32Array);
    old.removeFromParent();
    old.dispose();
    b.mesh = m;
    b.capacity = cap;
  }

  private template(v: PersonView): Template {
    const key = `${v.look.id}|${v.tool ?? ''}|${v.jige ? 1 : 0}|${v.load ?? ''}|${v.carry ?? ''}`;
    let t = this.templates.get(key);
    if (!t) {
      const rig = new Rig();
      dress(rig, v.look);
      if (v.tool) addTool(rig, v.tool);
      if (v.jige) addJige(rig);
      if (v.load && v.carry) addLoad(rig, v.load, v.carry);
      t = {
        rig,
        parts: rig.parts.map((p) => ({ obj: p.mesh, batch: this.batch(p.mesh.geometry, p.mesh.material as THREE.Material), slot: p.slot, lod: p.lod })),
      };
      this.templates.set(key, t);
    }
    return t;
  }

  update(views: Iterable<PersonView>, camera: THREE.Camera) {
    for (const b of this.batches.values()) b.count = 0;
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    const d2 = this.detailDist * this.detailDist;
    this.drawn = 0;
    for (const v of views) {
      this.sphere.center.set(v.x, v.y + 0.8, v.z);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      this.drawn++;
      const far = this.cam.distanceToSquared(this.sphere.center) > d2;
      const t = this.template(v);
      const r = t.rig;
      r.root.position.set(v.x, v.y, v.z);
      r.root.rotation.set(0, v.heading, 0);
      r.root.scale.setScalar(v.look.scale ?? 1);
      r.applyPose(v.pose);
      r.root.updateMatrixWorld(true);
      for (const p of t.parts) {
        if (far && p.lod) continue;
        const b = p.batch;
        this.ensure(b, b.count + 1);
        b.mesh.setColorAt(b.count, v.colors[p.slot]);
        b.mesh.setMatrixAt(b.count++, p.obj.matrixWorld);
      }
    }
    for (const b of this.batches.values()) {
      b.mesh.count = b.count;
      if (b.count) {
        b.mesh.instanceMatrix.needsUpdate = true;
        b.mesh.instanceColor!.needsUpdate = true;
      }
    }
  }

  /** 묶음(드로우콜) 수 */
  get batchCount() { return [...this.batches.values()].filter((b) => b.count > 0).length; }
}
