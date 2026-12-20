import * as THREE from 'three';
import { Noise2D, clamp, smoothstep } from '../core/rng';
import { Terrain } from '../world/Terrain';
import { PALETTE } from './palette';
import { CLAY } from '../data/clayPit';

/**
 * 저폴리 지형 메시. 비색인(non-indexed) 지오메트리 + 면 단위 색으로
 * 각진 산수화풍 표면을 만든다. 삼각형 분할 방향은 Terrain.heightAt과 동일.
 */
export function buildTerrainMesh(terrain: Terrain): THREE.Mesh {
  const { res } = terrain;
  const quads = (res - 1) * (res - 1);
  const pos = new Float32Array(quads * 6 * 3);
  const col = new Float32Array(quads * 6 * 3);
  fillTerrain(terrain, pos, col, 0, 0, res - 2, res - 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** 지형 높이가 바뀐 영역(월드 좌표)만 다시 채운다 (길 아래 평탄화) */
export function updateTerrainMesh(mesh: THREE.Mesh, terrain: Terrain, x0: number, z0: number, x1: number, z1: number) {
  const { res, cell, half } = terrain;
  const i0 = Math.max(0, Math.floor((x0 + half) / cell) - 1), i1 = Math.min(res - 2, Math.ceil((x1 + half) / cell) + 1);
  const j0 = Math.max(0, Math.floor((z0 + half) / cell) - 1), j1 = Math.min(res - 2, Math.ceil((z1 + half) / cell) + 1);
  const geo = mesh.geometry;
  const pa = geo.getAttribute('position') as THREE.BufferAttribute, ca = geo.getAttribute('color') as THREE.BufferAttribute;
  fillTerrain(terrain, pa.array as Float32Array, ca.array as Float32Array, i0, j0, i1, j1);
  pa.needsUpdate = true;
  ca.needsUpdate = true;
  geo.computeVertexNormals();
}

function fillTerrain(terrain: Terrain, pos: Float32Array, col: Float32Array, i0: number, j0: number, i1: number, j1: number) {
  const { res, cell, half } = terrain;
  const tint = new Noise2D(terrain.seed + 7);
  const c = new THREE.Color();
  const tmp = new THREE.Color();
  let p = 0;

  const soilC = new THREE.Color(CLAY.soilColor);
  const faceColor = (cx: number, cz: number, h: number, slope: number, soil: number) => {
    const n = tint.fbm(cx * 0.03, cz * 0.03, 2);
    if (h < 0.2) {
      c.copy(PALETTE.riverBed).lerp(PALETTE.sand, smoothstep(-1.5, 0.2, h));
    } else if (h < 1.1) {
      c.copy(PALETTE.sand).lerp(PALETTE.grassLow, smoothstep(0.3, 1.1, h));
    } else {
      c.copy(PALETTE.grassLow).lerp(PALETTE.grassHigh, smoothstep(2, 12, h) * 0.8 + n * 0.3);
      // 숲 지대는 살짝 어둡게
      c.lerp(PALETTE.forestFloor, smoothstep(6, 30, h) * 0.6);
      // 경사 → 바위
      const rockT = smoothstep(0.55, 1.0, slope + n * 0.15);
      tmp.copy(PALETTE.rock).lerp(PALETTE.rockDark, clamp(n + 0.5, 0, 1));
      c.lerp(tmp, rockT);
      // 높은 봉우리 → 옅은 먹빛(여백)
      c.lerp(PALETTE.peak, smoothstep(45, 80, h + n * 8));
    }
    // 흙채취로 드러난 흙
    if (soil > 0) c.lerp(soilC, Math.min(1, soil) * (0.85 + n * 0.15));
    // 미세한 붓 얼룩
    const jitter = 1 + n * 0.06;
    c.r *= jitter; c.g *= jitter; c.b *= jitter;
  };

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx_: number, cy: number, cz_: number,
    soil = 0,
  ) => {
    const mx = (ax + bx + cx_) / 3, mz = (az + bz + cz_) / 3;
    const my = (ay + by + cy) / 3;
    // 면 법선에서 경사 계산
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx_ - ax, vy = cy - ay, vz = cz_ - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const cos = Math.abs(ny) / len;
    const slope = Math.sqrt(Math.max(0, 1 - cos * cos)) / Math.max(cos, 1e-3);
    faceColor(mx, mz, my, slope, soil);
    for (const [x, y, z] of [[ax, ay, az], [bx, by, bz], [cx_, cy, cz_]]) {
      pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
      col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b;
      p += 3;
    }
  };

  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      p = (j * (res - 1) + i) * 18;
      const x0 = i * cell - half, x1 = x0 + cell;
      const z0 = j * cell - half, z1 = z0 + cell;
      const h00 = terrain.vertexHeight(i, j), h10 = terrain.vertexHeight(i + 1, j);
      const h01 = terrain.vertexHeight(i, j + 1), h11 = terrain.vertexHeight(i + 1, j + 1);
      // 반시계(위에서 볼 때) 감기 → 법선이 +Y
      const S = terrain.soil, k = j * res + i;
      const s00 = S[k], s10 = S[k + 1], s01 = S[k + res], s11 = S[k + res + 1];
      pushTri(x0, h00, z0, x1, h11, z1, x1, h10, z0, (s00 + s11 + s10) / 3);
      pushTri(x0, h00, z0, x0, h01, z1, x1, h11, z1, (s00 + s01 + s11) / 3);
    }
  }
}

/** 수면. 약하게 일렁이는 반투명 평면. */
export function buildWater(terrain: Terrain): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(terrain.size, terrain.size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshPhongMaterial({
    color: PALETTE.water,
    transparent: true,
    opacity: 0.82,
    shininess: 60,
    specular: new THREE.Color(0x8a8f86),
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.name = 'water';
  return mesh;
}
