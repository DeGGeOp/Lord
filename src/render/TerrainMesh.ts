import * as THREE from 'three';
import { Noise2D, clamp, smoothstep } from '../core/rng';
import { Terrain } from '../world/Terrain';
import { PALETTE } from './palette';
import { CLAY } from '../data/clayPit';
import { MAP } from '../data/map';

/**
 * 저폴리 지형. 비색인(non-indexed) 지오메트리 + 면 단위 색으로 각진 산수화풍 표면을 만든다.
 * 삼각형 분할 방향은 Terrain.heightAt과 동일.
 *
 * 큰 맵: 청크(MAP.chunk 칸)로 나눠 화면 밖 청크는 그리지 않고(프러스텀 컬링),
 * 카메라에서 멀수록 정점 간격을 넓힌다(LOD: 1·2·4·8칸). LOD가 다른 이웃과 맞닿는 가장자리는
 * 고운 쪽 정점 높이를 거친 이웃의 가장자리 선에 맞춰 틈이 생기지 않게 한다(이웃 LOD가 바뀌면 다시 만든다).
 * 한 프레임에 MAP.rebuildPerFrame 청크까지만 다시 만든다.
 */
export class TerrainChunks {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  private chunks: { mesh: THREE.Mesh; i0: number; j0: number; i1: number; j1: number; step: number; want: number; cx: number; cz: number; r: number; dirty: boolean; ci: number; cj: number; edges: string }[] = [];
  private nc = 0;
  private shade: FaceShade;

  constructor(private terrain: Terrain) {
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.shade = new FaceShade(terrain);
    const q = terrain.res - 1, C = MAP.chunk;
    const { cell, half } = terrain;
    this.nc = Math.ceil(q / C);
    for (let j0 = 0; j0 < q; j0 += C) {
      for (let i0 = 0; i0 < q; i0 += C) {
        const i1 = Math.min(q, i0 + C), j1 = Math.min(q, j0 + C);
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
        mesh.receiveShadow = true;
        mesh.name = 'terrain';
        mesh.matrixAutoUpdate = false;
        const cx = ((i0 + i1) / 2) * cell - half, cz = ((j0 + j1) / 2) * cell - half;
        const ch = { mesh, i0, j0, i1, j1, step: 0, want: MAP.lod[MAP.lod.length - 1].step, cx, cz, r: ((i1 - i0) * cell) / 2, dirty: true, ci: i0 / C, cj: j0 / C, edges: '' };
        this.chunks.push(ch);
        this.group.add(mesh);
      }
    }
    // 처음엔 모두 가장 거친 단계로 (가까운 곳은 첫 프레임들에서 곧 고와진다)
    for (const ch of this.chunks) ch.step = ch.want;
    for (const ch of this.chunks) this.rebuild(ch, ch.want);
  }

  get count() { return this.chunks.length; }
  /** 지금 LOD 단계별 청크 수 (디버그) */
  lodStats(): string {
    const m = new Map<number, number>();
    for (const c of this.chunks) m.set(c.step, (m.get(c.step) ?? 0) + 1);
    return [...m].sort((a, b) => a[0] - b[0]).map(([s, n]) => `${s}칸×${n}`).join(' ');
  }

  /** 카메라 위치에 맞춰 LOD를 고르고 몇 청크씩 다시 만든다 */
  update(camPos: THREE.Vector3, all = false) {
    for (const ch of this.chunks) {
      const dx = Math.max(0, Math.abs(camPos.x - ch.cx) - ch.r), dz = Math.max(0, Math.abs(camPos.z - ch.cz) - ch.r);
      const d = Math.hypot(dx, dz, Math.max(0, camPos.y - 20) * 0.6);
      ch.want = MAP.lod.find((l) => d < l.dist)!.step;
    }
    // 가까운(고와져야 할) 청크부터. 단계를 바꾸면 이웃의 가장자리 맞춤도 다시
    const todo = this.chunks.filter((c) => c.dirty || c.want !== c.step).sort((a, b) => a.want - b.want);
    const n = all ? todo.length : MAP.rebuildPerFrame;
    for (let k = 0; k < Math.min(n, todo.length); k++) {
      const ch = todo[k];
      ch.step = ch.want;
      this.rebuild(ch, ch.want);
      for (const o of this.neighbors(ch)) if (o && this.edgeKey(o) !== o.edges) this.rebuild(o, o.step);
    }
  }

  private at(ci: number, cj: number) {
    return ci < 0 || cj < 0 || ci >= this.nc || cj >= this.nc ? undefined : this.chunks[cj * this.nc + ci];
  }
  /** [서(-x), 동(+x), 북(-z), 남(+z)] */
  private neighbors(ch: TerrainChunks['chunks'][number]) {
    return [this.at(ch.ci - 1, ch.cj), this.at(ch.ci + 1, ch.cj), this.at(ch.ci, ch.cj - 1), this.at(ch.ci, ch.cj + 1)];
  }
  /** 가장자리 맞춤 단계 (이웃이 더 거칠면 그 단계, 아니면 0) */
  private edgeSteps(ch: TerrainChunks['chunks'][number]): [number, number, number, number] {
    return this.neighbors(ch).map((o) => (o && o.step > ch.step ? o.step : 0)) as [number, number, number, number];
  }
  private edgeKey(ch: TerrainChunks['chunks'][number]) { return this.edgeSteps(ch).join(','); }

  /** 지형 높이·흙빛이 바뀐 영역(월드 좌표) — 걸친 청크를 바로 다시 만든다 */
  changed(x0: number, z0: number, x1: number, z1: number) {
    const { cell, half } = this.terrain;
    const i0 = Math.floor((x0 + half) / cell) - 1, i1 = Math.ceil((x1 + half) / cell) + 1;
    const j0 = Math.floor((z0 + half) / cell) - 1, j1 = Math.ceil((z1 + half) / cell) + 1;
    for (const ch of this.chunks) {
      if (ch.i1 < i0 || ch.i0 > i1 || ch.j1 < j0 || ch.j0 > j1) continue;
      this.rebuild(ch, ch.step || ch.want);
    }
  }

  private rebuild(ch: TerrainChunks['chunks'][number], step: number) {
    ch.edges = this.edgeKey(ch);
    const geo = buildChunkGeometry(this.terrain, this.shade, ch.i0, ch.j0, ch.i1, ch.j1, step, this.edgeSteps(ch));
    ch.mesh.geometry.dispose();
    ch.mesh.geometry = geo;
    ch.step = step;
    ch.dirty = false;
  }
}

/** 면 색 (높이·경사·흙빛·붓 얼룩) */
class FaceShade {
  private tint: Noise2D;
  private soilC = new THREE.Color(CLAY.soilColor);
  private tmp = new THREE.Color();
  readonly c = new THREE.Color();
  private gravel = new THREE.Color(0x8f8a7c);
  constructor(private terrain: Terrain) { this.tint = new Noise2D(terrain.seed + 7); }

  color(cx: number, cz: number, h: number, slope: number, soil: number): THREE.Color {
    const c = this.c, tmp = this.tmp;
    const n = this.tint.fbm(cx * 0.03, cz * 0.03, 2);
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
    // 바닷가: 모래 해변, 군데군데 자갈
    if (h < 2.6) {
      const beach = this.terrain.beachAt(cx, cz);
      if (beach > 0) {
        tmp.copy(PALETTE.sand).lerp(this.gravel, smoothstep(0.15, 0.45, this.tint.fbm(cx * 0.02 + 40, cz * 0.02, 2)));
        c.lerp(tmp, beach * smoothstep(2.6, 1.2, h));
      }
    }
    // 흙채취로 드러난 흙
    if (soil > 0) c.lerp(this.soilC, Math.min(1, soil) * (0.85 + n * 0.15));
    // 미세한 붓 얼룩
    const jitter = 1 + n * 0.06;
    c.r *= jitter; c.g *= jitter; c.b *= jitter;
    return c;
  }
}

/**
 * 청크 하나 (칸 [i0, i1] × [j0, j1], step 칸마다 정점).
 * edge = [서, 동, 북, 남] 이웃이 더 거친 단계 (0 = 맞출 필요 없음) — 그 가장자리 정점은 이웃 정점 사이를 곧게 잇는 높이로.
 */
function buildChunkGeometry(terrain: Terrain, shade: FaceShade, i0: number, j0: number, i1: number, j1: number, step: number, edge: [number, number, number, number]): THREE.BufferGeometry {
  const { res, cell, half } = terrain;
  const xs: number[] = [], zs: number[] = [];
  for (let i = i0; i < i1; i += step) xs.push(i);
  xs.push(i1);
  for (let j = j0; j < j1; j += step) zs.push(j);
  zs.push(j1);
  const nq = (xs.length - 1) * (zs.length - 1);
  const pos = new Float32Array(nq * 6 * 3);
  const col = new Float32Array(pos.length);
  let p = 0;
  const put = (x: number, y: number, z: number, c: THREE.Color) => {
    pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
    col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b;
    p += 3;
  };
  const tri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, soil: number) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const cos = Math.abs(ny) / len;
    const slope = Math.sqrt(Math.max(0, 1 - cos * cos)) / Math.max(cos, 1e-3);
    const c = shade.color((ax + bx + cx) / 3, (az + bz + cz) / 3, (ay + by + cy) / 3, slope, soil);
    put(ax, ay, az, c); put(bx, by, bz, c); put(cx, cy, cz, c);
  };
  const raw = (i: number, j: number) => terrain.vertexHeight(i, j);
  // 거친 이웃과 맞닿은 가장자리: 이웃 단계 간격의 정점 사이를 곧게
  const along = (fixed: number, t: number, t0: number, S: number, horiz: boolean) => {
    const a = t0 + Math.floor((t - t0) / S) * S, b = a + S;
    if (t === a) return horiz ? raw(t, fixed) : raw(fixed, t);
    const u = (t - a) / S;
    const ha = horiz ? raw(a, fixed) : raw(fixed, a), hb = horiz ? raw(b, fixed) : raw(fixed, b);
    return ha + (hb - ha) * u;
  };
  const H = (i: number, j: number) => {
    if (i === i0 && edge[0]) return along(i, j, j0, edge[0], false);
    if (i === i1 && edge[1]) return along(i, j, j0, edge[1], false);
    if (j === j0 && edge[2]) return along(j, i, i0, edge[2], true);
    if (j === j1 && edge[3]) return along(j, i, i0, edge[3], true);
    return raw(i, j);
  };
  for (let b = 0; b < zs.length - 1; b++) {
    for (let a = 0; a < xs.length - 1; a++) {
      const ia = xs[a], ib = xs[a + 1], ja = zs[b], jb = zs[b + 1];
      const x0 = ia * cell - half, x1 = ib * cell - half, z0 = ja * cell - half, z1 = jb * cell - half;
      const h00 = H(ia, ja), h10 = H(ib, ja), h01 = H(ia, jb), h11 = H(ib, jb);
      const s00 = terrain.soilAt(ja * res + ia), s10 = terrain.soilAt(ja * res + ib), s01 = terrain.soilAt(jb * res + ia), s11 = terrain.soilAt(jb * res + ib);
      // 반시계(위에서 볼 때) 감기 → 법선이 +Y
      tri(x0, h00, z0, x1, h11, z1, x1, h10, z0, (s00 + s11 + s10) / 3);
      tri(x0, h00, z0, x0, h01, z1, x1, h11, z1, (s00 + s01 + s11) / 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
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
