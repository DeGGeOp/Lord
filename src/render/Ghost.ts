import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gatherOf, type BuildingDef } from '../data/buildings/types';
import { AreaRing } from './AreaRing';
import type { Evaluation, Footprint, Occupancy } from '../systems/Occupancy';
import type { Terrain } from '../world/Terrain';
import { primitives } from './hanok/geometry';
import { generateHanok } from './hanok/HanokGenerator';

/** 배치 고스트: 완공된 모습을 반투명하게 + 점유 칸을 초록/빨강으로 */
export class Ghost {
  readonly group = new THREE.Group();
  private model = new THREE.Group();
  private mat = new THREE.MeshLambertMaterial({ color: 0x7fd18b, transparent: true, opacity: 0.5, depthWrite: false, flatShading: true });
  private cells: THREE.InstancedMesh;
  private key = '';
  private def: BuildingDef | null = null;
  /** 채집 건물: 기본 채집 반경 원 + 그 안의 노드 표식 */
  readonly area: AreaRing;

  constructor(private terrain: Terrain, private occ: Occupancy) {
    this.group.add(this.model);
    const plane = new THREE.PlaneGeometry(occ.cell * 0.92, occ.cell * 0.92).rotateX(-Math.PI / 2);
    this.cells = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }), 900);
    this.cells.count = 0;
    this.cells.frustumCulled = false;
    this.cells.renderOrder = 2;
    this.group.add(this.cells);
    this.area = new AreaRing(terrain);
    this.group.add(this.area.group);
    this.group.visible = false;
  }

  /** 건물·변형·시드가 바뀌면 모델을 다시 만든다 */
  setModel(def: BuildingDef, variantId: string, seed: number) {
    const key = `${def.id}|${variantId}|${seed}`;
    if (key === this.key) return;
    this.key = key;
    this.def = def;
    this.model.clear();
    const m = generateHanok(def, { seed, padDepth: 0.3, variantId });
    const prims = primitives();
    const list: THREE.BufferGeometry[] = [];
    for (const p of m.parts) {
      if (p.removeAt || p.buried || p.stage === 'site' || p.stock) continue;
      const src = m.geoms.get(p.geom) ?? prims[p.geom];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', src.attributes.position.clone());
      g.setAttribute('normal', src.attributes.normal.clone());
      g.applyMatrix4(p.matrix);
      list.push(g);
    }
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    for (const g of m.geoms.values()) g.dispose();
    if (merged) this.model.add(new THREE.Mesh(merged, this.mat));
  }

  update(fp: Footprint, ev: Evaluation) {
    this.group.visible = true;
    this.model.position.set(fp.x, ev.baseY, fp.z);
    this.model.rotation.y = (fp.rot * Math.PI) / 2;
    this.mat.color.setHex(ev.ok ? 0x7fd18b : 0xe0604c);
    const g = this.def && gatherOf(this.def);
    if (g) {
      const r = g.workArea.defaultRadius;
      this.area.show(fp.x, fp.z, r, this.occ.nodesIn(g.node, fp.x, fp.z, r));
    } else this.area.hide();
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    let k = 0;
    const put = (c: number, color: number) => {
      if (k >= 900) return;
      const [x, z] = this.occ.center(c);
      m.makeTranslation(x, this.terrain.heightAt(x, z) + 0.12, z);
      this.cells.setMatrixAt(k, m);
      this.cells.setColorAt(k, col.setHex(color));
      k++;
    };
    for (const c of fp.cells) put(c, ev.cellOk.get(c) === false ? 0xd9442e : 0x58c26a);
    for (const c of fp.clear) put(c, ev.cellOk.get(c) === false ? 0xd9442e : 0xe8c75a);
    this.cells.count = k;
    this.cells.instanceMatrix.needsUpdate = true;
    if (this.cells.instanceColor) this.cells.instanceColor.needsUpdate = true;
  }

  hide() {
    this.group.visible = false;
  }
}
