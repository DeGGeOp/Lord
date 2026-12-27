import * as THREE from 'three';
import { WATERWAYS } from '../data/waterways';
import { PALETTE } from '../render/palette';
import { waterClass } from '../world/Waterways';
import type { KoreaPrep } from './KoreaTerrain';
import type { KoreaUniforms } from './look';

/** 띠의 정점 셈: 화면에서 minPx보다 가늘어지지 않게 (grow배까지만), 먼 지형에 묻히지 않게 카메라 쪽으로 당긴다. 속성 aSide = (옆 방향 x·z, 반폭) */
export function ribbonVertex(src: string, minPx: number, grow: number, lift = 0): string {
  return src.replace('#include <common>', '#include <common>\nattribute vec3 aSide; uniform float uPx, uMap;')
    .replace('#include <begin_vertex>', `vec3 transformed = position;
            float dd = -(modelViewMatrix * vec4(position, 1.0)).z;
            float hw = max(aSide.z, dd * uPx * mix(${(minPx * 0.7).toFixed(2)}, ${minPx.toFixed(2)}, uMap));
            hw = min(hw, aSide.z * ${grow.toFixed(1)} + 1.0);
            transformed.xz += aSide.xy * hw; transformed.y += 3.0 * step(0.5, uMap) + ${lift.toFixed(2)};`)
    .replace('#include <project_vertex>', `#include <project_vertex>
            float pull = clamp((dd - 100.0) / 2600.0, 0.0, 0.06);
            gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - pull), 1.0);`);
}

/**
 * 강과 개울 수면: 줄기를 따라가는 띠. 멀리서는 화면에서 너무 가늘어지지 않게 폭을 지키고(큰 강이 더 굵게),
 * 성긴 먼 지형에 묻히지 않게 깊이만 카메라 쪽으로 당긴다 (화면 자리는 그대로).
 * 큰물이면(uFlood) 물낯이 올라 강가 땅으로 넓어지고 흙빛이 된다 — 얼마나 넓어지는지는 땅 모양이 정한다 (땅보다 낮은 띠는 땅에 가린다).
 */
export class RiverView {
  readonly group = new THREE.Group();
  constructor(prep: KoreaPrep, u: KoreaUniforms) {
    for (const main of [true, false]) {
      const pos: number[] = [], side: number[] = [], up: number[] = [], ix: number[] = [], S = WATERWAYS.swell;
      for (const r of prep.rivers) {
        if (r.main !== main) continue;
        const n = r.pts.length / 4, base = pos.length / 3;
        for (let k = 0; k < n; k++) {
          const a = Math.max(0, k - 1) * 4, b = Math.min(n - 1, k + 1) * 4, q = k * 4;
          let dx = r.pts[b] - r.pts[a], dz = r.pts[b + 1] - r.pts[a + 1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          for (const s of [-1, 1]) { pos.push(r.pts[q], r.pts[q + 3] + 0.02, r.pts[q + 1]); side.push(-dz * s, dx * s, r.pts[q + 2] / 2 + 0.6); up.push(S.up[waterClass(r.pts[q + 2]).id]); }
          if (k) { const v = base + k * 2; ix.push(v - 2, v - 1, v, v - 1, v + 1, v); }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3));
      g.setAttribute('aUp', new THREE.Float32BufferAttribute(up, 1));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      g.setIndex(ix);
      const m = new THREE.MeshPhongMaterial({ color: PALETTE.water, transparent: true, opacity: 0.9, shininess: 60, specular: new THREE.Color(0x8a8f86), side: THREE.DoubleSide, depthWrite: false });
      const minPx = main ? 1.5 : 0.45;
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, u);
        s.vertexShader = ribbonVertex(s.vertexShader, minPx, main ? 8 : 6).replace('attribute vec3 aSide;', 'attribute vec3 aSide; attribute float aUp; uniform float uFlood;')
          .replace('transformed.xz += aSide.xy * hw;', `hw += uFlood * aUp * ${S.spread.toFixed(1)}; transformed.y += uFlood * aUp; transformed.xz += aSide.xy * hw;`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uMap, uFlood;')
          .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, vec3(0.36, 0.29, 0.19) * (0.55 + dot(outgoingLight, vec3(0.6))), uFlood * 0.55); diffuseColor.a = mix(diffuseColor.a, 0.97, uFlood);
            outgoingLight = mix(outgoingLight, vec3(0.20, 0.31, 0.34), uMap); diffuseColor.a = mix(diffuseColor.a, ${main ? '0.95' : '0.45'}, uMap);\n#include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => `river${main}`;
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false; mesh.renderOrder = main ? 3 : 2;
      this.group.add(mesh);
    }
  }
  dispose() { for (const m of this.group.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}
