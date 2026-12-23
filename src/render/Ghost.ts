import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gatherOf, type BuildingDef } from '../data/buildings/types';
import { AreaRing } from './AreaRing';
import type { Evaluation, Footprint, Occupancy } from '../systems/Occupancy';
import type { Terrain } from '../world/Terrain';
import { primitives } from './hanok/geometry';
import { generateHanok } from './hanok/HanokGenerator';
import { PolyOverlay } from './PolyOverlay';
import type { P2 } from '../core/geom';

const GHOST_COLORS = { core: 0x58c26a, eave: 0xe8d27a, clear: 0x6aa8e8, bad: 0xd9442e };

/** 배치 고스트: 완공된 모습을 반투명하게 + 점유 다각형(몸채·처마·출입로)을 초록/빨강으로 */
export class Ghost {
  readonly group = new THREE.Group();
  private model = new THREE.Group();
  private mat = new THREE.MeshLambertMaterial({ color: 0x7fd18b, transparent: true, opacity: 0.5, depthWrite: false, flatShading: true });
  private polys: PolyOverlay;
  private key = '';
  private def: BuildingDef | null = null;
  /** 채집 건물: 기본 채집 반경 원 + 그 안의 노드 표식 */
  readonly area: AreaRing;
  /** 우물: 사용 반경 (main이 수정자를 거쳐 채운다) */
  wellRadius: (def: BuildingDef) => number = () => 40;
  /** 우물: 반경 안에 드는 가구 부지 다각형 */
  wellPlots: (x: number, z: number, r: number) => P2[][] = () => [];
  private zone: PolyOverlay;

  constructor(terrain: Terrain, private occ: Occupancy) {
    this.group.add(this.model);
    this.polys = new PolyOverlay(terrain);
    this.group.add(this.polys.group);
    this.area = new AreaRing(terrain);
    this.group.add(this.area.group);
    this.zone = new PolyOverlay(terrain, 0.16, 0.22);
    this.group.add(this.zone.group);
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
      if (p.removeAt || p.buried || p.stage === 'site' || p.stage === 'well_mark' || p.stage === 'mine_mark' || p.stock) continue;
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
    this.model.rotation.y = fp.rot;
    this.mat.color.setHex(ev.ok ? 0x7fd18b : 0xe0604c);
    const g = this.def && gatherOf(this.def);
    if (g?.workArea) {
      const r = g.workArea.defaultRadius;
      this.area.show(fp.x, fp.z, r, this.occ.nodesIn(g.node, fp.x, fp.z, r));
    } else if (this.def?.role.type === 'well') {
      // 우물: 사용 반경 옅은 원 + 그 안에 드는 가구 부지 강조
      const r = this.wellRadius(this.def);
      this.area.show(fp.x, fp.z, r, []);
      this.zone.set(this.wellPlots(fp.x, fp.z, r).map((pts) => ({ pts, color: 0x8fc8ee, fill: true })));
    } else this.area.hide();
    if (this.def?.role.type !== 'well') this.zone.set([]);
    // 점유 다각형: 몸채 초록(겹침 불가), 처마 노랑 윤곽(겹침 허용), 출입로 파랑 — 막힌 부분은 빨강
    const C = GHOST_COLORS;
    const shapes: { pts: P2[]; color: number; fill: boolean }[] = [
      { pts: fp.eave, color: ev.bad.eave ? C.bad : C.eave, fill: false },
      ...fp.core.map((p, i) => ({ pts: p, color: ev.bad.core[i] ? C.bad : C.core, fill: true })),
      { pts: fp.clear, color: ev.bad.clear ? C.bad : C.clear, fill: true },
    ];
    this.polys.set(shapes);
  }

  hide() {
    this.group.visible = false;
  }
}
