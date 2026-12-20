import * as THREE from 'three';
import type { GameState } from '../../core/GameState';
import { Registry } from '../../core/Registry';
import { WATER, WELL } from '../../data/water';
import type { BuildingState } from '../../entities/Building';
import { localToWorld } from '../../entities/BuildingLayout';
import type { Household } from '../../entities/Household';
import { wellSpots } from '../../entities/WellGeom';
import type { ConstructionSystem } from '../../systems/ConstructionSystem';
import { vesselRestOf, type JarSpot, type WaterSystem } from '../../systems/WaterSystem';
import type { Terrain } from '../../world/Terrain';
import { peopleMaterials } from './fabric';
import { WATER_COLORS as COL, drawBucket, drawVessel, tickWater, waterGeoms, waterMaterial } from './waterGear';

type Push = (geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, c: THREE.Color) => void;

/** 두레박이 사람 손·우물 안에 있는 단계 (우물가에 걸린 두레박을 숨긴다) */
const BUCKET_OUT = new Set(['throw', 'lower', 'pull', 'pour']);

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

/**
 * 사람에 붙지 않은 물 것들 (PeopleRenderer.extra로 같은 Instancer에 싣는다):
 * 우물 수면(두레박 걸기 단계에 차오름, 물결 셰이더) · 우물가에 걸어 둔 두레박 · 집집 물독(뚜껑) · 물독 옆 빈 그릇.
 */
export class WaterRenderer {
  private last = performance.now();
  /** 이 거리 밖은 물독·두레박을 그리지 않는다 */
  far = 160;

  constructor(private state: GameState, private terrain: Terrain, private water: WaterSystem, private construction: ConstructionSystem) {}

  draw(push: Push, cam: THREE.Vector3) {
    const now = performance.now();
    tickWater(Math.min(0.1, (now - this.last) / 1000));
    this.last = now;
    // 사람이 쓰는 중인 두레박 (우물 uid → 자리 번호)
    const inUse = new Map<number, Set<number>>();
    const lidOpen = new Set<number>();
    const carried = new Set<number>();
    for (const u of this.state.units) {
      const w = u.role === 'water' ? u.water : undefined;
      if (!w) continue;
      if (w.spot !== undefined && (BUCKET_OUT.has(w.phase) || (w.phase === 'hang' && w.t < w.dur * 0.6) || (w.phase === 'throw'))) {
        let s = inUse.get(w.well);
        if (!s) inUse.set(w.well, (s = new Set()));
        s.add(w.spot);
      }
      if (w.phase === 'jar') lidOpen.add(w.hh);
      if (w.phase !== 'toJar') carried.add(w.hh);
    }
    for (const b of this.state.buildings) {
      if (Registry.building(b.defId).role.type !== 'well') continue;
      if (Math.hypot(b.x - cam.x, b.z - cam.z) > this.far) continue;
      this.drawWell(push, b, inUse.get(b.uid), cam);
    }
    for (const h of this.state.households) {
      const j = this.water.jar(h);
      if (!j || Math.hypot(j.x - cam.x, j.z - cam.z) > this.far) continue;
      this.drawJar(push, h, j, lidOpen.has(h.id), !carried.has(h.id), cam);
    }
  }

  private drawWell(push: Push, b: BuildingState, used: Set<number> | undefined, cam: THREE.Vector3) {
    const def = Registry.building(b.defId);
    const bi = def.stages.findIndex((s) => s.id === 'well_bucket');
    if (bi < 0 || b.stageIndex < bi) return;
    const frac = b.stageIndex > bi ? 1 : this.construction.stageFraction(b);
    const W = WELL, by = b.baseY;
    // 수면: 두레박 걸기 동안 바닥에서 차오른다
    const lvl = Math.min(1, frac * 1.3);
    if (lvl > 0.02) {
      _m.compose(_p.set(b.x, by + 0.02 + (W.waterY - 0.02) * lvl, b.z), _q.identity(), _s.set(W.innerR * 0.98, 1, W.innerR * 0.98));
      push(waterGeoms().disk, waterMaterial(), _m, _c.setHex(COL.wellWater));
    }
    if (frac < 0.6) return;
    // 자리마다 우물가에 걸린 두레박 (쓰는 중이면 숨김)
    const far = Math.hypot(b.x - cam.x, b.z - cam.z) > WATER.detailDist;
    const rimY = by + W.height + W.rimThick;
    const mid = (W.innerR + W.outerR) / 2;
    wellSpots().forEach((s, i) => {
      if (used?.has(i)) return;
      const l = Math.hypot(s.x, s.z) || 1;
      const [x, z] = localToWorld((s.x / l) * mid, (s.z / l) * mid, b.x, b.z, b.rot);
      _q.setFromAxisAngle(UP, b.rot + s.ang);
      _m.compose(_p.set(x, rimY, z), _q, _s.set(1, 1, 1));
      drawBucket(push, _m, 0, far);
    });
  }

  private drawJar(push: Push, h: Household, j: JarSpot, open: boolean, idle: boolean, cam: THREE.Vector3) {
    const g = waterGeoms(), { smooth } = peopleMaterials();
    const y = this.terrain.heightAt(j.x, j.z);
    const heading = Math.atan2(j.ax - j.x, j.az - j.z);
    _q.setFromAxisAngle(UP, heading);
    _m.compose(_p.set(j.x, y, j.z), _q, _s.set(1, 1, 1));
    push(g.jar, smooth, _m, _c.setHex(COL.jar));
    const near = Math.hypot(j.x - cam.x, j.z - cam.z) < WATER.detailDist;
    if (open) {
      // 뚜껑은 물독에 기대 놓는다
      _m2.copy(_m).multiply(new THREE.Matrix4().makeTranslation(-0.36, 0.22, 0)).multiply(new THREE.Matrix4().makeRotationZ(1.35));
      push(g.lid, smooth, _m2, _c.setHex(COL.lid));
      if (near) {
        const lv = this.water.level(h) / this.water.capacity(h);
        if (lv > 0.02) {
          const yy = 0.08 + 0.64 * lv, r = lv > 0.85 ? 0.19 : 0.3;
          _m2.copy(_m).multiply(new THREE.Matrix4().makeTranslation(0, yy, 0)).multiply(new THREE.Matrix4().makeScale(r, 1, r));
          push(g.disk, waterMaterial(), _m2, _c.setHex(COL.wellWater));
        }
      }
    } else {
      _m2.copy(_m).multiply(new THREE.Matrix4().makeTranslation(0, 0.77, 0));
      push(g.lid, smooth, _m2, _c.setHex(COL.lid));
    }
    if (!idle) return;
    // 물독 옆 빈 그릇 (길러 갈 사람이 집어 든다)
    const r = vesselRestOf(j);
    const gy = this.terrain.heightAt(r.x, r.z);
    const vessel = this.water.vesselOfHouse(h);
    _q.setFromAxisAngle(UP, r.heading);
    if (vessel === 'jige') {
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(_q);
      for (const sgn of [-1, 1]) {
        _m.compose(_p.set(r.x, gy, r.z).addScaledVector(right, sgn * 0.42), _q, _s.set(1, 1, 1));
        drawVessel(push, 'pail', _m, 0, 0, !near);
      }
      const q2 = _q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
      _m.compose(_p.set(r.x, gy + 0.04, r.z).addScaledVector(right, 0), q2, _s.set(1, 1.5, 1));
      push(g.pole, smooth, _m, _c.setHex(COL.pole));
    } else {
      _m.compose(_p.set(r.x, gy, r.z), _q, _s.set(1, 1, 1));
      drawVessel(push, vessel, _m, 0, 0, !near);
    }
  }
}
