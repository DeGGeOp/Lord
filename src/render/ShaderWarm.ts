import * as THREE from 'three';
import { bakedMaterial, farTileMaterial, latticeMaterial } from './hanok/materials';
import { waterMaterial } from './people/waterGear';

type Kind = 'one' | 'many' | 'tint' | 'batch';

/**
 * 셰이더 미리 만들기: 새 재질이 처음 화면에 나올 때 셰이더를 만드느라 멈추지 않게, 불러오기 화면 뒤에서 만들어 둔다.
 * 셰이더는 빛·그림자·안개·묶음·색점 같은 조건의 짝마다 하나씩이다. 게임을 시작한 뒤에야 나오는 짝(먼 건물 묶음, 공성 장비, 부서진 건물, 물동이 …)을
 * 아주 작은 세모 하나씩으로 장면에 잠깐 넣고 compileAsync로 만든 다음, 화면과 그림자를 한 장 그린다.
 * 새 재질 짝이 생기면 여기에 더한다 (scripts/budget.cjs shaders가 빠진 것을 센다).
 */
export class ShaderWarm {
  /** 버리면 셰이더도 함께 버려지므로 쥐고 있는다 */
  private readonly keep: THREE.Material[] = [];

  private kit(): THREE.Group {
    const g = new THREE.Group(), geo = new THREE.BufferGeometry(), v3 = (...a: number[]) => new THREE.Float32BufferAttribute(a, 3);
    geo.setAttribute('position', v3(0, 0, 0, 1e-4, 0, 0, 0, 0, 1e-4));
    geo.setAttribute('normal', v3(0, 1, 0, 0, 1, 0, 0, 1, 0));
    geo.setAttribute('color', v3(1, 1, 1, 1, 1, 1, 1, 1, 1));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    // 법선이 없는 뼈대(각진 면은 화면에서 구한다)는 셰이더가 따로다
    const bare = geo.clone(); bare.deleteAttribute('normal'); bare.deleteAttribute('uv');
    const put = (mat: THREE.Material, kind: Kind, shadow = true, own = true, body = geo) => {
      if (kind === 'batch') {
        // 먼 건물 묶음 (FarBuildings)
        const b = new THREE.BatchedMesh(1, 3, 0, mat);
        b.addInstance(b.addGeometry(body)); b.castShadow = b.receiveShadow = shadow; b.frustumCulled = b.perObjectFrustumCulled = false;
        if (own) this.keep.push(mat);
        g.add(b);
        return;
      }
      const m = kind === 'one' ? new THREE.Mesh(body, mat) : new THREE.InstancedMesh(body, mat, 1);
      if (m instanceof THREE.InstancedMesh) { m.setMatrixAt(0, new THREE.Matrix4()); if (kind === 'tint') m.setColorAt(0, new THREE.Color(1, 1, 1)); }
      m.castShadow = m.receiveShadow = shadow; m.frustumCulled = false;
      if (own) this.keep.push(mat);
      g.add(m);
    };
    const D = THREE.DoubleSide, F = THREE.FrontSide;
    // 먼 건물 묶음 · 물동이
    put(bakedMaterial(), 'batch', true, false);
    put(farTileMaterial(), 'batch', true, false);
    put(waterMaterial(), 'tint', true, false);
    // 살창 (구멍은 오려 낸다)
    for (const kind of ['one', 'many', 'tint'] as const) put(latticeMaterial('ttisal'), kind, true, false);
    put(latticeMaterial('ttisal', true), 'one', true, false);
    // 공성 장비·성·임시 다리의 부재
    put(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: D }), 'batch', true, true, bare);
    put(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: D }), 'one', true, true, bare);
    put(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: D }), 'batch', true, true, bare);
    put(new THREE.MeshLambertMaterial({ flatShading: true, side: D }), 'tint', true, true, bare);
    // 부서진 건물에 덧댄 것
    put(new THREE.MeshStandardMaterial(), 'one', false);
    put(new THREE.MeshStandardMaterial({ side: D }), 'one', false);
    // 그림자 쪽 셰이더: 면 방향 × 뼈대 × 묶음. three는 그림자 재질 하나를 돌려 쓰며 묶음 종류가 바뀔 때만 셰이더를 다시 고르므로, 묶음을 가장 안쪽에서 바꾼다
    const map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); map.needsUpdate = true;
    for (const side of [F, D]) for (const skin of ['normal', 'bare', 'map'] as const) for (const kind of ['one', 'many', 'tint', 'batch'] as const)
      put(new THREE.MeshLambertMaterial({ side, flatShading: true, map: skin === 'map' ? map : null }), kind, true, true, skin === 'bare' ? bare : geo);
    return g;
  }

  /** frame = 게임과 똑같이 한 장 그리기. waitMs를 넘기면 기다리지 않는다 */
  async run(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, at: THREE.Vector3, frame: () => void, waitMs: number) {
    const g = this.kit();
    g.position.copy(at);
    scene.add(g);
    try {
      frame();   // 그림자·빛 상태를 게임과 같게
      await Promise.race([r.compileAsync(scene, cam), new Promise((ok) => setTimeout(ok, waitMs))]);
      frame();
    } finally {
      scene.remove(g);
      g.traverse((o) => { if (o instanceof THREE.InstancedMesh || o instanceof THREE.BatchedMesh) o.dispose(); });
    }
  }
}
