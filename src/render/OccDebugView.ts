import * as THREE from 'three';
import type { Occupancy } from '../systems/Occupancy';
import type { Pathfinder } from '../systems/Pathfinder';
import type { Terrain } from '../world/Terrain';
import { PolyOverlay } from './PolyOverlay';

const OCC_COLORS = { core: 0xd9442e, eave: 0xe8d27a, clear: 0x6aa8e8, wall: 0x8a5a2e, road: 0xc8b89a };
const BLOCK_COLORS = [0, 0x3a7ad9, 0xd9442e, 0x8a5a2e];

/**
 * 디버그: 점유 다각형(몸채·처마·출입·담장)과 길찾기 격자의 막힌 칸(물·급경사 파랑 / 건물 빨강 / 담장 갈색).
 * 격자는 화면 가운데 반경 radius m만, 0.5초마다 다시.
 */
export class OccDebugView {
  readonly group = new THREE.Group();
  private occ: PolyOverlay;
  private cells: THREE.InstancedMesh;
  occOn = false;
  gridOn = false;
  private acc = 1;
  private m = new THREE.Matrix4();
  private c = new THREE.Color();

  constructor(private terrain: Terrain, private occupancy: Occupancy, private path: Pathfinder, private radius = 60) {
    this.occ = new PolyOverlay(terrain, 0.18, 0.25, false);
    this.group.add(this.occ.group);
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.cells = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }), 40000);
    this.cells.count = 0;
    this.cells.frustumCulled = false;
    this.cells.renderOrder = 3;
    this.group.add(this.cells);
  }

  setOcc(on: boolean) { this.occOn = on; this.acc = 1; if (!on) this.occ.clear(); }
  setGrid(on: boolean) { this.gridOn = on; this.acc = 1; if (!on) this.cells.count = 0; }

  frame(dt: number, cx: number, cz: number) {
    if (!this.occOn && !this.gridOn) return;
    if ((this.acc += dt) < 0.5) return;
    this.acc = 0;
    if (this.occOn) {
      const shapes = this.occupancy.index.all()
        .filter((s) => s.kind in OCC_COLORS && s.kind !== 'road' && Math.hypot(s.box.x0 - cx, s.box.z0 - cz) < this.radius * 2)
        .map((s) => ({ pts: s.pts, color: OCC_COLORS[s.kind as keyof typeof OCC_COLORS], fill: s.kind !== 'eave' && s.kind !== 'wall', open: s.kind === 'wall' && !s.closed }));
      this.occ.set(shapes);
    }
    if (this.gridOn) {
      const cs = this.occupancy.cell, n = this.occupancy.n, half = this.terrain.half;
      const i0 = Math.max(0, Math.floor((cx - this.radius + half) / cs)), i1 = Math.min(n - 1, Math.floor((cx + this.radius + half) / cs));
      const j0 = Math.max(0, Math.floor((cz - this.radius + half) / cs)), j1 = Math.min(n - 1, Math.floor((cz + this.radius + half) / cs));
      let k = 0;
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const c = j * n + i, b = this.path.blockKind(c);
          if (!b || k >= this.cells.instanceMatrix.count) continue;
          const x = -half + (i + 0.5) * cs, z = -half + (j + 0.5) * cs;
          this.m.makeScale(cs * 0.9, 1, cs * 0.9).setPosition(x, Math.max(this.terrain.heightAt(x, z), 0.05) + 0.1, z);
          this.cells.setMatrixAt(k, this.m);
          this.cells.setColorAt(k++, this.c.setHex(BLOCK_COLORS[b]));
        }
      this.cells.count = k;
      this.cells.instanceMatrix.needsUpdate = true;
      if (this.cells.instanceColor) this.cells.instanceColor.needsUpdate = true;
    }
  }
}
