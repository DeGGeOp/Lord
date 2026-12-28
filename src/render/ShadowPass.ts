import * as THREE from 'three';
import { SHADOW } from '../data/renderLod';

/** 그림자를 그리는 동안만 다르게 보이는 것 */
export interface Caster { shadowOn(): void; shadowOff(): void }

/**
 * 그림자 장 나누기: 두 장에 한 번만 그리고, 카메라가 크게 움직이거나 확대가 바뀌면 바로 다시 그린다.
 * 그림자 자리표(shadow.matrix)는 그림을 다시 그릴 때만 함께 바뀌므로 쉬는 장에도 어긋나지 않는다.
 * three는 화면에 그릴 것을 먼저 고른 다음 그림자를 그린다 → 그 사이에 먼 건물·먼 사람만 다른 모습으로 바꿔 둔다.
 */
export class ShadowPass {
  readonly casters: Caster[] = [];
  /** 그림자를 다시 그린 장 수 */
  drawn = 0;
  private n = 0;
  private ext = 0;
  private at = new THREE.Vector3(Infinity, 0, 0);

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, private sun: THREE.DirectionalLight) {
    const map = renderer.shadowMap as THREE.WebGLShadowMap & { render: (l: THREE.Light[], s: THREE.Scene, c: THREE.Camera) => void };
    const draw = map.render.bind(map);
    map.render = (lights, s, cam) => {
      if (s !== scene) { draw(lights, s, cam); return; }
      if (!lights.length || !this.due()) return;
      this.drawn++;
      for (const c of this.casters) c.shadowOn();
      try { draw(lights, s, cam); } finally { for (const c of this.casters) c.shadowOff(); }
    };
  }

  /** 다음 장에는 꼭 그린다 (셰이더 미리 만들기, 장면을 갑자기 바꿨을 때) */
  force() { this.at.x = Infinity; }

  private due(): boolean {
    const ext = this.sun.shadow.camera.right, p = this.sun.target.position;
    const soon = !this.sun.shadow.map || Math.abs(ext - this.ext) > this.ext * SHADOW.zoom || p.distanceTo(this.at) > ext * SHADOW.move;
    if (!soon && ++this.n < SHADOW.every) return false;
    this.n = 0; this.ext = ext; this.at.copy(p);
    return true;
  }
}
