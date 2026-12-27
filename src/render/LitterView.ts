import * as THREE from 'three';
import { FORT_LOOK } from '../data/walls';
import type { Litter } from '../systems/FortCrew';
import type { Terrain } from '../world/Terrain';

/** 들것: 긴 장대 둘 + 널 + 짐 (성돌 / 흙) — 성벽 공사장 */
export class LitterView {
  readonly group = new THREE.Group();
  private pool: { g: THREE.Group; stone: THREE.Mesh; earth: THREE.Mesh }[] = [];
  /** 땅보다 높은 바닥 (짓는 다리 위) */
  floor: (x: number, z: number) => number | null = () => null;
  constructor(private terrain: Terrain) {}
  private make() {
    const g = new THREE.Group(), C = FORT_LOOK.colors, lam = (c: number) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    const wood = lam(C.wood), plank = lam(C.plank);
    for (const x of [-0.27, 0.27]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6).rotateX(Math.PI / 2), wood); m.position.x = x; g.add(m); }
    for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.17), plank); m.position.set(0, 0.03, -0.4 + i * 0.2); g.add(m); }
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0).scale(1, 0.72, 1.25), lam(C.stone)); stone.position.y = 0.26;
    const earth = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.34, 9), lam(C.earthDark)); earth.position.y = 0.2;
    g.add(stone, earth);
    g.traverse((o) => { o.castShadow = true; });
    this.group.add(g);
    return { g, stone, earth };
  }
  frame(list: Litter[]) {
    while (this.pool.length < list.length) this.pool.push(this.make());
    this.pool.forEach((p, i) => {
      const l = list[i];
      p.g.visible = !!l;
      if (!l) return;
      p.g.position.set(l.x, (this.floor(l.x, l.z) ?? this.terrain.heightAt(l.x, l.z)) + 0.62, l.z);
      p.g.rotation.y = l.rot;
      p.stone.visible = l.load === 'stone'; p.earth.visible = l.load === 'earth';
    });
  }
}
