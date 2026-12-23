import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { bboxOf, pointInPoly } from '../core/geom';
import { ORES } from '../data/ores';
import type { VeinState } from '../entities/Vein';
import type { Terrain } from '../world/Terrain';

/** 둥글둥글 찌그러진 바위 (단서) */
function cueRock(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(0.5, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 7.1 + z * 4.3) * 0.12 + Math.cos(y * 6 + x * 3) * 0.08;
    p.setXYZ(i, x * k, Math.max(-0.2, y) * 0.75 * k, z * k);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/**
 * 광맥 단서: 광맥 영역 산 표면에 종류별 색 바위 (구리 푸르스름한 녹색 · 철 붉은 녹빛 · 금 회색 바위 틈 노란 반짝임).
 * 멀리서 대충 알아볼 수 있을 정도로만. 바위는 광맥마다 시드로 같은 자리에 (InstancedMesh 하나 + 반짝임 하나).
 * 지형이 바뀌면(광산 깎기) 그 광맥만 높이를 다시 맞추고, 광산 마당 안 바위는 뺀다 (blocked).
 */
export class VeinCues {
  readonly group = new THREE.Group();
  private rocks: THREE.InstancedMesh | null = null;
  private sparks: THREE.InstancedMesh | null = null;
  private sparkBase: { x: number; y: number; z: number; s: number; ph: number }[] = [];
  private t = 0;
  /** 이 점에 단서를 두지 않는다 (광산 마당·벽) */
  blocked: (x: number, z: number) => boolean = () => false;

  constructor(private terrain: Terrain) {}

  build(veins: VeinState[]) {
    for (const m of [this.rocks, this.sparks]) if (m) { this.group.remove(m); m.geometry.dispose(); }
    const rockList: { m: THREE.Matrix4; c: number }[] = [];
    this.sparkBase = [];
    const q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (const v of veins) {
      const o = ORES[v.ore];
      const rand = mulberry32(v.id * 7919 + Math.round(v.cx * 13 + v.cz * 7));
      const b = bboxOf(v.poly);
      let placed = 0;
      for (let t = 0; t < o.cue.count * 8 && placed < o.cue.count; t++) {
        const x = b.x0 + rand() * (b.x1 - b.x0), z = b.z0 + rand() * (b.z1 - b.z0);
        if (!pointInPoly(x, z, v.poly) || this.blocked(x, z) || this.terrain.isWater(x, z)) continue;
        placed++;
        const sz = o.cue.size[0] + rand() * (o.cue.size[1] - o.cue.size[0]);
        const y = this.terrain.heightAt(x, z) - sz * 0.15;
        e.set((rand() - 0.5) * 0.4, rand() * 6.28, (rand() - 0.5) * 0.4);
        q.setFromEuler(e);
        s.set(sz * (1 + rand() * 0.5), sz, sz * (0.9 + rand() * 0.4));
        p.set(x, y, z);
        const shade = 0.85 + rand() * 0.3;
        const col = new THREE.Color(o.cue.color).multiplyScalar(shade);
        rockList.push({ m: new THREE.Matrix4().compose(p, q, s), c: col.getHex() });
        // 금: 바위 틈에 드문드문 노란 반짝임
        if (o.cue.sparkle) for (let k = 0; k < 3; k++) {
          const a = rand() * 6.28, r = sz * 0.45;
          this.sparkBase.push({ x: x + Math.cos(a) * r, y: y + sz * (0.35 + rand() * 0.3), z: z + Math.sin(a) * r, s: 0.06 + rand() * 0.05, ph: rand() * 6.28 });
        }
      }
    }
    if (rockList.length) {
      const m = new THREE.InstancedMesh(cueRock(), new THREE.MeshLambertMaterial({ flatShading: true }), rockList.length);
      rockList.forEach((r, i) => { m.setMatrixAt(i, r.m); m.setColorAt(i, new THREE.Color(r.c)); });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.castShadow = true; m.receiveShadow = true;
      m.computeBoundingSphere();
      this.rocks = m;
      this.group.add(m);
    }
    if (this.sparkBase.length) {
      const col = veins.map((v) => ORES[v.ore].cue.sparkle).find((c) => c !== undefined) ?? 0xf2cf4a;
      const m = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: col }), this.sparkBase.length);
      m.frustumCulled = false;
      this.sparks = m;
      this.group.add(m);
      this.frame(0);
    }
  }

  /** 반짝임: 천천히 커졌다 작아진다 */
  frame(dt: number) {
    if (!this.sparks) return;
    this.t += dt;
    const mm = new THREE.Matrix4();
    this.sparkBase.forEach((b, i) => {
      const k = Math.max(0, Math.sin(this.t * 1.7 + b.ph)) ** 3;
      const s = b.s * (0.35 + 0.65 * k);
      mm.makeScale(s, s * 1.4, s).setPosition(b.x, b.y, b.z);
      this.sparks!.setMatrixAt(i, mm);
    });
    this.sparks.instanceMatrix.needsUpdate = true;
  }
}
