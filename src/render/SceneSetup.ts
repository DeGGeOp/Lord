import * as THREE from 'three';
import { Noise2D } from '../core/rng';
import { PALETTE } from './palette';

/** 하늘 돔: 위는 옅은 회청, 지평선은 한지빛으로 번지는 그라데이션. */
export function buildSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(4000, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: PALETTE.skyTop },
      horizon: { value: PALETTE.skyHorizon },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon;
      varying vec3 vDir;
      void main() {
        float t = smoothstep(-0.05, 0.55, vDir.y);
        gl_FragColor = vec4(mix(horizon, top, t), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

/**
 * 원경 산: 맵 바깥을 둘러싼 먹빛 능선 여러 겹.
 * 멀수록 옅어져 산수화의 삼원법 같은 깊이감을 준다.
 */
function buildDistantRidges(seed: number, mapHalf: number): THREE.Group {
  const g = new THREE.Group();
  const noise = new Noise2D(seed + 555);
  const layers = 4;
  for (let L = 0; L < layers; L++) {
    const radius = mapHalf * 1.25 + L * mapHalf * 0.55;
    const segs = 220;
    const pos: number[] = [];
    const baseY = -25;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      const ridge = noise.ridge(nx * 2.2 + L * 10, nz * 2.2, 4);
      const h = 25 + ridge * (70 + L * 45) + noise.fbm(a * 3 + L, 1.3, 2) * 20;
      pos.push(nx * radius, baseY, nz * radius, nx * radius, h, nz * radius);
    }
    const idx: number[] = [];
    for (let s = 0; s < segs; s++) {
      const a = s * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    // 가까운 겹일수록 짙은 먹색
    const t = (L + 1) / (layers + 1);
    const color = PALETTE.ink.clone().lerp(PALETTE.skyHorizon, 0.45 + t * 0.45);
    const mat = new THREE.MeshBasicMaterial({ color, fog: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -9 + (layers - L);
    mesh.frustumCulled = false;
    g.add(mesh);
  }
  return g;
}

export interface SceneRig {
  sky: THREE.Mesh;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  /** 카메라가 보는 지점·거리에 맞춰 그림자 범위와 안개를 갱신 */
  follow(target: THREE.Vector3, distance: number): void;
}

/** ridges = 맵 바깥을 두르는 먼 산 (한반도 한 장은 진짜 산이 이어지므로 없다) */
export function setupScene(seed: number, mapHalf: number, ridges = true): SceneRig {
  const scene = new THREE.Scene();
  scene.background = PALETTE.skyHorizon.clone();
  scene.fog = new THREE.Fog(PALETTE.paper, 150, 900);

  const sky = buildSky();
  scene.add(sky);
  if (ridges) scene.add(buildDistantRidges(seed, mapHalf));

  const hemi = new THREE.HemisphereLight(0xf1ead8, 0x7d7a66, 1.35);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(PALETTE.sun, 1.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.12;
  scene.add(sun);
  scene.add(sun.target);

  const sunDir = new THREE.Vector3(-0.55, 0.75, 0.38).normalize();
  const fog = scene.fog as THREE.Fog;

  return {
    scene,
    sky,
    sun,
    follow(target, distance) {
      const extent = THREE.MathUtils.clamp(distance * 1.1, 40, 220);
      const cam = sun.shadow.camera;
      if (cam.right !== extent) {
        cam.left = -extent; cam.right = extent; cam.top = extent; cam.bottom = -extent;
        cam.near = 1; cam.far = 800;
        cam.updateProjectionMatrix();
      }
      // 그림자 텍셀 단위로 스냅해 이동 시 그림자가 떨리지 않게
      const texel = (extent * 2) / sun.shadow.mapSize.x;
      const tx = Math.round(target.x / texel) * texel;
      const tz = Math.round(target.z / texel) * texel;
      sun.target.position.set(tx, target.y, tz);
      sun.position.set(tx + sunDir.x * 300, target.y + sunDir.y * 300, tz + sunDir.z * 300);
      // 줌에 따라 안개 거리 조절 (가까이선 맑게, 멀리선 아련하게)
      fog.near = distance * 1.1 + 40;
      fog.far = distance * 3.2 + 520;
    },
  };
}
