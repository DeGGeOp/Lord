import * as THREE from 'three';
import { pointInPoly } from '../core/geom';
import { ECOLOGY } from '../data/species';
import type { EcologySystem } from '../systems/EcologySystem';
import type { Terrain } from '../world/Terrain';

interface Ring { mesh: THREE.Mesh; t: number; life: number; size: number }
interface Jump { mesh: THREE.Mesh; t: number; x: number; z: number; dir: number }

/**
 * 물고기는 안 보인다: 물 구역마다 개체 수 비율 × ripplesPerMin 꼴로 가끔 물결 고리가 퍼지고,
 * jumpChance 확률로 작은 물고기가 튀어 올랐다 떨어진다. 카메라 가까운 구역만.
 */
export class FishRipples {
  readonly group = new THREE.Group();
  private rings: Ring[] = [];
  private jumps: Jump[] = [];
  private ringGeo = new THREE.RingGeometry(0.85, 1, 28).rotateX(-Math.PI / 2);
  private fishGeo = new THREE.SphereGeometry(0.1, 8, 6).scale(0.7, 0.8, 2.2);
  private fishMat = new THREE.MeshLambertMaterial({ color: 0x8a8f78 });

  constructor(private terrain: Terrain, private eco: EcologySystem) {}

  ring(x: number, z: number, size: number) {
    let r = this.rings.find((q) => !q.mesh.visible);
    if (!r) {
      const mesh = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: 0xe9f1ef, transparent: true, depthWrite: false }));
      mesh.renderOrder = 2;
      this.group.add(mesh);
      r = { mesh, t: 0, life: 0, size };
      this.rings.push(r);
    }
    r.mesh.visible = true; r.t = 0; r.life = 2.2; r.size = size;
    r.mesh.position.set(x, this.terrain.waterY(x, z) + 0.04, z);
  }

  update(dt: number, cam: THREE.Vector3) {
    const E = ECOLOGY;
    for (const z of this.eco.zones) {
      if (z.kind !== 'water' || this.eco.zoneExtinct(z)) continue;
      if (Math.hypot(z.cx - cam.x, z.cz - cam.z) > E.activeDist) continue;
      const rate = (this.eco.zoneRatio(z) * E.ripplesPerMin) / 60;
      if (Math.random() > rate * dt) continue;
      // 구역 안 물 위 한 점
      for (let k = 0; k < 10; k++) {
        // 구역 다각형 둘레 상자 안 한 점 (강·개울·바다 모두)
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [px, pz] of z.poly) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
        const x = x0 + Math.random() * (x1 - x0), zz = z0 + Math.random() * (z1 - z0);
        if (!this.terrain.isWater(x, zz) || !pointInPoly(x, zz, z.poly)) continue;
        if (Math.random() < E.jumpChance) {
          const mesh = new THREE.Mesh(this.fishGeo, this.fishMat);
          this.group.add(mesh);
          this.jumps.push({ mesh, t: 0, x, z: zz, dir: Math.random() * Math.PI * 2 });
          this.ring(x, zz, 0.5);
        } else this.ring(x, zz, 0.8 + Math.random() * 0.6);
        break;
      }
    }
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const k = r.t / r.life;
      if (k >= 1) { r.mesh.visible = false; continue; }
      const s = r.size * (0.3 + k * 2.2);
      r.mesh.scale.set(s, 1, s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
    }
    for (let i = this.jumps.length - 1; i >= 0; i--) {
      const j = this.jumps[i];
      j.t += dt;
      const k = j.t / 0.7;
      if (k >= 1) { this.ring(j.x + Math.sin(j.dir) * 0.8, j.z + Math.cos(j.dir) * 0.8, 0.6); this.group.remove(j.mesh); this.jumps.splice(i, 1); continue; }
      const d = k * 0.8;
      j.mesh.position.set(j.x + Math.sin(j.dir) * d, this.terrain.waterY(j.x, j.z) + Math.sin(k * Math.PI) * 0.55, j.z + Math.cos(j.dir) * d);
      j.mesh.rotation.set(-Math.cos(k * Math.PI) * 1.1, j.dir, 0, 'YXZ');
    }
  }
}
