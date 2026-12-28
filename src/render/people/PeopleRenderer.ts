import * as THREE from 'three';
import { PEOPLE_LOD, SHADOW } from '../../data/renderLod';
import { farGeo } from './farGeo';
import { COMMON_COLORS, type AppearanceDef, type ColorSlot } from '../../data/appearance/types';
import { mulberry32 } from '../../core/rng';
import type { ToolKind } from './anim';
import { CarryRenderer, type CarryView } from './CarryRenderer';
import { addTool, dress } from './garments';
import { addWeapon, newWeaponFx, poseWithWeapon, weaponCheck, type WeaponFx } from './weapons';
import { newFlapState, solveFlaps, type FlapState } from './flaps';
import { weaponDef } from '../../data/weapons';
import { peopleMaterials } from './fabric';
import { Dust } from './Dust';
import { Instancer } from './Instancer';
import { drawWaterGear, type WaterView } from './waterGear';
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
  /** 지게·짐 (없으면 맨몸) */
  carry?: CarryView;
  /** 물 그릇 (물 긷는 사람) */
  water?: WaterView;
  /** 어둠 속으로 (광부가 갱도에 들어갈 때) 0~1 — 1이면 그리지 않는다 */
  dark?: number;
  /** 젖은 높이 (발에서 m): 그 아래 옷은 짙어진다 */
  wet?: number;
  /** 넘어짐 0~1 (1 = 뒤로 누움) · 땅으로 가라앉음 0~1 (전사자가 사라질 때 — systems/CombatSystem) */
  lie?: number;
  sink?: number;
  /** 손에 든 무기 (data/weapons id) — 자세의 무기 채널로 쥔다 */
  weapon?: string;
  /** 무기 술 흔들림 상태 (렌더러가 채운다) */
  wfx?: WeaponFx;
  parts?: PartCache;
  /** 이번에 자세를 새로 셈했는가 (PeopleView가 켜고 렌더러가 끈다 · 없으면 늘 새로) */
  fresh?: boolean;
  /** 카메라까지 거리 (m) */
  far?: number;
  /** 옷자락 스프링 상태 (렌더러가 채운다) */
  flap?: FlapState;
}
const _dk = new THREE.Color(), _wet = new THREE.Color();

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

/** 먼 사람의 부위 행렬을 적어 둔 것: 자세를 새로 셈하지 않는 프레임에는 자리만 옮겨 다시 쓴다 */
export interface PartCache { lod: number; tool?: ToolKind; weapon?: string; filled: number; water: boolean; x: number; y: number; z: number; heading: number; n: number; geo: THREE.BufferGeometry[]; mat: THREE.Material[]; col: THREE.Color[]; m: Float32Array }
interface TPart { obj: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.Material; slot: PartSlot; lod: boolean }
interface Template { rig: Rig; parts: TPart[] }

/**
 * 사람 렌더러 (InstancedMesh).
 * 외형×연장 조합마다 '견본 골격'을 하나만 만들고, 매 프레임 사람마다 견본에 자세를 적용한 뒤
 * 부위 행렬을 같은 (지오메트리, 재질) 묶음의 InstancedMesh 칸에 복사한다.
 * 지게·짐은 같은 자세의 몸통·머리·손 행렬에 CarryRenderer가 붙인다 (짐 양마다 견본을 만들지 않는다).
 * → 드로우콜은 사람 수와 무관하게 부위·조각 종류 수로 고정. 색은 인스턴스 컬러 (재질은 직물·매끈 두 개).
 * 멀리 있는 사람은 고름·대님·비녀·새끼줄·작은 돌 같은 작은 장식을 생략한다.
 */
export class PeopleRenderer {
  readonly group = new THREE.Group();
  /** 이 거리(m)보다 멀면 작은 장식 생략 */
  detailDist = 45;
  /** 이 거리(m)보다 멀면 부위마다 간단한 통 모양 */
  simpleDist = PEOPLE_LOD.simple;
  drawn = 0;
  /** 모양 검사: 짐 조각을 붙일 때마다 (골격, 형상, 재질, 행렬) */
  carryProbe: ((v: PersonView, rig: Rig, geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4) => void) | null = null;
  private inst = new Instancer(this.group);
  private carry = new CarryRenderer();
  /** 망치 먼지 (같은 인스턴스 묶음으로) */
  readonly dust = new Dust();
  /** 이번 프레임 dt (먼지 움직임) */
  dustDt = 0;
  /** 같은 인스턴스 묶음에 더 그릴 것 (카메라 위치) */
  extra: ((push: (geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, c: THREE.Color) => void, cam: THREE.Vector3) => void) | null = null;
  private templates = new Map<string, Template>();
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  private cam = new THREE.Vector3();
  private pushFn = (geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, c: THREE.Color) => this.inst.push(geo, mat, m, c);

  constructor() {
    this.group.name = 'people';
  }

  private template(v: PersonView): Template {
    const key = `${v.look.id}|${v.tool ?? ''}|${v.weapon ?? ''}`;
    let t = this.templates.get(key);
    if (!t) {
      const rig = new Rig();
      dress(rig, v.look);
      if (v.tool) addTool(rig, v.tool);
      const wd = weaponDef(v.weapon);
      if (wd) addWeapon(rig, wd);
      t = {
        rig,
        parts: rig.parts.map((p) => ({ obj: p.mesh, geo: p.mesh.geometry, mat: p.mesh.material as THREE.Material, slot: p.slot, lod: p.lod })),
      };
      this.templates.set(key, t);
    }
    return t;
  }

  private record(c: PartCache, g: THREE.BufferGeometry, m: THREE.Material, mx: THREE.Matrix4, col: THREE.Color) {
    const i = c.n++;
    if (c.m.length < c.n * 16) { const a = new Float32Array(c.m.length * 2); a.set(c.m); c.m = a; }
    c.geo[i] = g; c.mat[i] = m; (c.col[i] ??= new THREE.Color()).copy(col);
    c.m.set(mx.elements, i * 16);
  }

  /** 화면 안인가 (PeopleView가 자세를 셈할지 정한다 — 부르기 전에 aim) */
  aim(camera: THREE.Camera) {
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
  }
  sees(x: number, y: number, z: number) {
    this.sphere.center.set(x, y + 0.8, z);
    return this.frustum.intersectsSphere(this.sphere);
  }

  update(views: Iterable<PersonView>, camera: THREE.Camera) {
    this.inst.begin();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    const late = this.late;
    late.length = 0;
    this.drawn = 0;
    for (const v of views) {
      if ((v.dark ?? 0) >= 0.999) continue;
      if (!this.sees(v.x, v.y, v.z)) continue;
      const dd = this.cam.distanceToSquared(this.sphere.center);
      if (dd > PEOPLE_LOD.hide * PEOPLE_LOD.hide) continue;
      // 가까운 사람부터 싣는다: 여기까지만 그림자를 드리운다 (먼 사람의 그림자는 한 점도 안 된다)
      if (dd > SHADOW.people * SHADOW.people) { late.push(v); continue; }
      this.one(v, dd);
    }
    // 사람이 아닌 같은 묶음 물건 (우물 수면·두레박·물독 — render/WaterRenderer)
    if (this.extra) this.extra(this.pushFn, this.cam);
    if (this.dust.count) this.dust.draw(this.dustDt, peopleMaterials().smooth, this.pushFn);
    this.inst.castMark();
    for (const v of late) { this.sphere.center.set(v.x, v.y + 0.8, v.z); this.one(v, this.cam.distanceToSquared(this.sphere.center)); }
    this.inst.end();
  }

  private late: PersonView[] = [];
  /** 한 사람을 묶음에 싣는다 (dd = 카메라까지 거리의 제곱) */
  private one(v: PersonView, dd: number) {
    this.drawn++;
    const far = dd > this.detailDist * this.detailDist, simple = dd > this.simpleDist * this.simpleDist;
    const lie = v.lie ?? 0;
    const c = v.parts, lod = simple ? 2 : far ? 1 : 0, keep = v.fresh !== undefined && far && !lie && !v.dark;
    if (keep && !v.fresh && c && c.lod === lod && c.tool === v.tool && c.weapon === v.weapon && c.filled === (v.carry?.filled ?? -1) && c.water === !!v.water && Math.abs(c.heading - v.heading) < (simple ? 0.2 : 0.08)) {
      for (let i = 0; i < c.n; i++) this.inst.pushRaw(c.geo[i], c.mat[i], c.m, i * 16, v.x - c.x, v.y - c.y, v.z - c.z, c.col[i]);
      return;
    }
    let rec: PartCache | null = null;
    if (keep) {
      rec = c ?? { lod, filled: -1, water: false, x: 0, y: 0, z: 0, heading: 0, n: 0, geo: [], mat: [], col: [], m: new Float32Array(16 * 40) };
      v.fresh = false;
      rec.lod = lod; rec.tool = v.tool; rec.weapon = v.weapon; rec.filled = v.carry?.filled ?? -1; rec.water = !!v.water; rec.x = v.x; rec.y = v.y; rec.z = v.z; rec.heading = v.heading; rec.n = 0;
      v.parts = rec;
    } else v.parts = undefined;
    const t = this.template(v);
    const r = t.rig;
    r.root.position.set(v.x, v.y - (v.sink ?? 0) * 0.7 + lie * 0.12, v.z);
    r.root.rotation.set(-lie * 1.42, v.heading, 0, 'YXZ');
    r.root.scale.setScalar(v.look.scale ?? 1);
    if (r.weapon) poseWithWeapon(r, v.pose, (v.wfx ??= newWeaponFx()), this.dustDt, far);
    else {
      r.applyPose(v.pose);
      r.root.updateMatrixWorld(true);
    }
    if (r.flaps.length) {
      const n = r.flaps.reduce((a, f) => a + f.panels.length, 0);
      if (!v.flap || v.flap.a.length !== n * 4) v.flap = newFlapState(n);
      const w = solveFlaps(r, v.pose, v.flap, v.x, v.z, v.heading, this.dustDt, far, weaponCheck.on);
      if (weaponCheck.on && w > 0.02) {
        weaponCheck.flapWarns++;
        weaponCheck.flapWorst = Math.max(weaponCheck.flapWorst, w);
        if (weaponCheck.flapWarns <= 20) console.warn(`[옷자락] ${v.look.id}: 자락이 다리에 ${(w * 0.35 * 100).toFixed(1)}cm 파고듦`);
      }
    }
    // 갱도 어둠: 색을 어둡게 (짐까지)
    const k = 1 - (v.dark ?? 0) * 0.92;
    const push = k < 0.999 ? (g: THREE.BufferGeometry, m: THREE.Material, mx: THREE.Matrix4, c: THREE.Color) => this.inst.push(g, m, mx, _dk.copy(c).multiplyScalar(k)) : rec ? (g: THREE.BufferGeometry, m: THREE.Material, mx: THREE.Matrix4, c: THREE.Color) => { this.record(rec!, g, m, mx, c); this.inst.push(g, m, mx, c); } : this.pushFn;
    for (const p of t.parts) {
      if (far && p.lod) continue;
      const col = v.colors[p.slot], damp = v.wet && p.slot !== 'skin' && p.obj.matrixWorld.elements[13] < v.y + v.wet;
      push(simple ? farGeo(p.geo) : p.geo, p.mat, p.obj.matrixWorld, damp ? _wet.copy(col).multiplyScalar(0.58) : col);
    }
    if (v.carry && this.carryProbe) this.carry.add(v.carry, r, false, (g, m, mx) => this.carryProbe!(v, r, g, m, mx));
    if (v.carry) this.carry.add(v.carry, r, far, simple ? (g, m, mx, c) => push(farGeo(g), m, mx, c) : push);
    if (v.water) drawWaterGear(v.water, r, far, rec ? push : this.pushFn);
  }

  shadowOn() { this.inst.shadowOn(); }
  shadowOff() { this.inst.shadowOff(); }

  /** 묶음(드로우콜) 수 */
  get batchCount() { return this.inst.active; }
}
