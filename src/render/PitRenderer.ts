import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { PIT } from '../data/quarryPit';
import { pitDims, pitW, PIT_DONE, type PitState } from '../entities/Pit';
import type { PitSystem } from '../systems/PitSystem';
import type { Terrain } from '../world/Terrain';
import { PALETTE } from './palette';

const MAX = PIT.maxHoles;

/**
 * 지형·물 재질에 "구덩이 구멍"을 낸다: 구덩이 사각형 안의 조각을 버린다 (지형 칸 2m보다 날카로운 벽 모서리).
 * 구덩이 벽·바닥은 PitRenderer가 따로 그린다. 지형 정점은 바꾸지 않으므로 다시 채울 지형 조각이 없다.
 */
export class PitHoles {
  readonly a = { value: Array.from({ length: MAX }, () => new THREE.Vector4()) };
  readonly b = { value: Array.from({ length: MAX }, () => new THREE.Vector4()) };
  readonly n = { value: 0 };

  patch(mat: THREE.Material) {
    const prev = mat.onBeforeCompile;   // 한반도 지형처럼 이미 고친 셰이더 위에 얹는다
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      sh.uniforms.uPitA = this.a;
      sh.uniforms.uPitB = this.b;
      sh.uniforms.uPitN = this.n;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPitW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvPitW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vPitW;
uniform vec4 uPitA[${MAX}];
uniform vec4 uPitB[${MAX}];
uniform int uPitN;`)
        .replace('void main() {', `void main() {
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uPitN) break;
    vec2 d = vPitW.xz - uPitA[i].xy;
    float c = uPitA[i].z, s = uPitA[i].w;
    vec2 l = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    if (abs(l.x) < uPitB[i].x && abs(l.y) < uPitB[i].y && vPitW.y < uPitB[i].z) discard;
  }`);
    };
    mat.needsUpdate = true;
  }

  set(list: { p: PitState; depth: number }[]) {
    let k = 0;
    for (const { p, depth } of list) {
      if (k >= MAX || depth < 0.02) continue;
      const D = pitDims(p);
      this.a.value[k].set(p.x, p.z, Math.cos(p.rot), Math.sin(p.rot));
      // 가장자리보다 높은 지형(산비탈)은 남긴다: 높이 한계 = 가장자리 + 여유
      this.b.value[k].set(D.w / 2, D.d / 2, p.rimY + 6, 0);
      k++;
    }
    this.n.value = k;
  }
}

const rnd = (s: number) => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

const STONE = new THREE.Color(0x8f8b80);
const STONE_D = new THREE.Color(0x6f6b62);
const DIRT = new THREE.Color(0x7a6650);
const PLANK = new THREE.Color(0x9a7a52);
const ROPE = new THREE.Color(0xc8b48a);

/** 구덩이 하나의 그림 (벽·바닥·잡석·계단·말뚝과 줄·흙더미·첫 원석) */
class PitView {
  readonly g = new THREE.Group();
  private built = '';
  constructor(readonly uid: number) {}

  dispose() {
    this.g.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
    this.g.removeFromParent();
  }

  /** 모양이 바뀌었으면 다시 만든다 */
  sync(p: PitState, depth: number, sys: PitSystem, terrain: Terrain, mat: THREE.Material, rope: THREE.Material) {
    const prog = sys.stepFrac(p);
    const key = `${p.x}|${p.z}|${p.rot}|${p.w}|${p.d}|${p.stair}|${p.stage}|${Math.round(prog * 20)}|${Math.round(depth * 40)}`;
    if (key === this.built) return;
    this.built = key;
    for (const c of [...this.g.children]) { (c as THREE.Mesh).geometry?.dispose(); this.g.remove(c); }
    const D = pitDims(p);
    const W = (x: number, z: number) => pitW(p, x, z);
    const a = D.w / 2, b = D.d / 2;
    const floor = p.rimY - depth;
    const H = (x: number, z: number) => terrain.heightAt(x, z);
    const pos: number[] = [], col: number[] = [];
    const tri = (A: number[], B: number[], C: number[], c: THREE.Color) => {
      pos.push(...A, ...B, ...C);
      for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
    };
    const shade = (c: THREE.Color, k: number) => c.clone().multiplyScalar(0.85 + 0.3 * k);
    // ── 벽: 가장자리 따라 0.5m마다, 위(땅 높이)·가운데(각진 안쪽 들쭉날쭉)·아래(바닥) ──
    if (depth > 0.02) {
      const sides: [number, number, number, number, number, number][] = [
        [-a, b, a, b, 0, -1], [a, -b, -a, -b, 0, 1], [a, b, a, -b, -1, 0], [-a, -b, -a, b, 1, 0],
      ];
      sides.forEach(([x0, z0, x1, z1, nx, nz], si) => {
        const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.ceil(L / 0.5));
        const rows = Math.max(2, Math.ceil(depth / 0.6));
        const grid: number[][][] = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n, lx = x0 + (x1 - x0) * t, lz = z0 + (z1 - z0) * t;
          const [wx, wz] = W(lx, lz);
          const top = Math.max(H(wx, wz), p.rimY) + 0.05;
          const col_: number[][] = [];
          for (let r = 0; r <= rows; r++) {
            const f = r / rows;
            const edge = i === 0 || i === n || r === 0;
            const jit = edge ? 0 : (rnd(si * 997 + i * 31 + r * 7 + p.uid) - 0.35) * 0.32;
            const y = top + (floor - top) * f + (edge || r === rows ? 0 : (rnd(i * 13 + r * 3 + si) - 0.5) * 0.18);
            const [px, pz] = W(lx + nx * jit, lz + nz * jit);
            col_.push([px, y, pz]);
          }
          grid.push(col_);
        }
        for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) {
          const A = grid[i][r], B = grid[i + 1][r], C = grid[i + 1][r + 1], Dd = grid[i][r + 1];
          const c = shade(r / rows > 0.5 ? STONE_D : STONE, rnd(i * 5 + r * 11 + si));
          tri(A, Dd, B, c);
          tri(B, Dd, C, c.clone().multiplyScalar(0.94));
        }
      });
      // ── 바닥: 평평 + 살짝 흙빛 ──
      const fc = [W(-a, -b), W(a, -b), W(a, b), W(-a, b)].map(([x, z]) => [x, floor + 0.01, z]);
      tri(fc[0], fc[2], fc[1], DIRT.clone().lerp(STONE, 0.4));
      tri(fc[0], fc[3], fc[2], DIRT.clone().lerp(STONE, 0.45));
    }
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      this.g.add(m);
    }
    const parts = new Parts();
    // ── 바닥 잡석 ──
    if (depth > 0.3) {
      const nR = Math.round(D.w * D.d * 0.35);
      for (let i = 0; i < nR; i++) {
        const lx = (rnd(i * 3.1 + p.uid) - 0.5) * (D.w - 0.6), lz = (rnd(i * 7.7 + p.uid) - 0.5) * (D.d - 0.6);
        const [x, z] = W(lx, lz);
        const s = 0.08 + rnd(i * 1.3) * 0.16;
        parts.rock(x, floor + s * 0.3, z, s, i);
      }
    }
    // ── 말뚝·새끼줄: 경계 표시 단계에서 하나씩 ──
    const F = PIT.fence;
    const stakes: [number, number][] = [];
    const fa = a + F.off, fb = b + F.off;
    const ring: [number, number][] = [[-fa, -fb], [fa, -fb], [fa, fb], [-fa, fb]];
    for (let k = 0; k < 4; k++) {
      const [x0, z0] = ring[k], [x1, z1] = ring[(k + 1) % 4];
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / F.gap));
      for (let i = 0; i < n; i++) stakes.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
    }
    const shown = p.stage === 0 ? Math.floor(prog * stakes.length) : stakes.length;
    const st = sys.stairs(p);
    const gapAt = (lx: number, lz: number) => p.stage >= PIT_DONE - 1 && Math.abs((lx - st.top[0]) * st.t[0] + (lz - st.top[1]) * st.t[1]) < st.width / 2 + 0.2 && (lx * st.n[0] + lz * st.n[1]) > 0;
    for (let i = 0; i < shown; i++) {
      const [lx, lz] = stakes[i];
      const [x, z] = W(lx, lz);
      parts.stake(x, H(x, z), z, F.h);
      // 줄: 앞 말뚝과 이음 (계단 입구는 비운다)
      if (i > 0 || shown === stakes.length) {
        const [px, pz] = stakes[(i - 1 + stakes.length) % stakes.length];
        if (gapAt((lx + px) / 2, (lz + pz) / 2)) continue;
        const [qx, qz] = W(px, pz);
        parts.rope(qx, H(qx, qz) + F.h * 0.82, qz, x, H(x, z) + F.h * 0.82, z);
      }
    }
    // ── 흙더미: 파 내려갈수록 커진다 (계단 반대쪽 바깥) ──
    if (p.stage >= 1) {
      const f = p.stage === 1 ? prog : 1;
      const out: [number, number] = [-st.n[0], -st.n[1]];
      const half = Math.abs(out[0]) ? a : b, along = Math.abs(out[0]) ? b : a;
      for (let k = -1; k <= 1; k++) {
        const lx = out[0] * (half + F.off + 1.6) + (Math.abs(out[0]) ? 0 : k * along * 0.55);
        const lz = out[1] * (half + F.off + 1.6) + (Math.abs(out[1]) ? 0 : k * along * 0.55);
        const [x, z] = W(lx, lz);
        parts.mound(x, H(x, z), z, (0.6 + 0.35 * (k === 0 ? 1 : 0.6)) * Math.max(0.15, f));
      }
    }
    // ── 발판 계단: 기둥 먼저, 아래 단부터 디딤판 (깊어지면 디딤판이 늘어난다) ──
    if (p.stage >= 2 && depth > 0.3) {
      const steps = st.steps;
      const sf = p.stage === 2 ? prog : 1;
      const posts = p.stage > 2 || sf > 0.15;
      const planks = p.stage > 2 ? steps : Math.floor(Math.max(0, (sf - 0.15) / 0.85) * steps);
      const L = (s: number, side: number, y: number): number[] => {
        const lx = st.top[0] - st.n[0] * s + st.t[0] * side, lz = st.top[1] - st.n[1] * s + st.t[1] * side;
        const [x, z] = W(lx, lz);
        return [x, y, z];
      };
      const rim = sys.stairTopY(p);
      const yAt = (s: number) => rim + (floor - rim) * (s / st.run);
      if (posts) {
        for (const side of [-1, 1]) {
          const hw = (st.width / 2) * side;
          // 옆 통나무 (위 가장자리 → 바닥)
          parts.beam(L(-0.3, hw, rim + 0.05), L(st.run + 0.15, hw, floor + 0.05), 0.07);
          for (const s of [0.1, st.run * 0.5, st.run]) {
            const top = L(s, hw, yAt(s) + 0.25);
            parts.beam([top[0], floor, top[2]], top, 0.06);
          }
        }
      }
      for (let i = 0; i < planks; i++) {
        // 아래 단부터
        const k = steps - 1 - i;
        const s = (k + 0.5) * (st.run / st.steps);
        const y = rim + (floor - rim) * ((k + 1) / steps) + 0.04;
        parts.plank(L(s, -st.width / 2 - 0.08, y), L(s, st.width / 2 + 0.08, y), (st.run / st.steps) * 0.9);
      }
    }
    // ── 첫 원석 (완공) ──
    if (p.stage >= PIT_DONE && depth > 0.5) {
      const spots = sys.mineSpots(p);
      for (let i = 0; i < Math.min(3, spots.length); i++) {
        const sp = spots[(i * 3) % spots.length];
        parts.rock((sp.x + sp.fx) / 2, floor + 0.18, (sp.z + sp.fz) / 2, 0.32 + rnd(i) * 0.12, i + 50);
      }
    }
    parts.build(this.g, mat, rope);
  }
}

/** 작은 조각들을 하나의 지오메트리로 모은다 (구덩이마다 드로우콜 2~3개) */
class Parts {
  private pos: number[] = [];
  private col: number[] = [];
  private rpos: number[] = [];
  private add(geo: THREE.BufferGeometry, m: THREE.Matrix4, c: THREE.Color, rope = false) {
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(m);
    const a = g.attributes.position.array as ArrayLike<number>;
    const P = rope ? this.rpos : this.pos;
    for (let i = 0; i < a.length; i++) P.push(a[i]);
    if (!rope) for (let i = 0; i < a.length / 3; i++) this.col.push(c.r, c.g, c.b);
    g.dispose();
  }
  rock(x: number, y: number, z: number, s: number, seed: number) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(seed, seed * 2.1, seed * 0.7)), new THREE.Vector3(s, s * 0.7, s * 1.1));
    this.add(new THREE.DodecahedronGeometry(1, 0), m, STONE.clone().multiplyScalar(0.85 + rnd(seed) * 0.3));
  }
  stake(x: number, y: number, z: number, h: number) {
    this.add(new THREE.CylinderGeometry(0.035, 0.045, h + 0.15, 4), new THREE.Matrix4().makeTranslation(x, y + h / 2 - 0.05, z), PALETTE.trunk);
  }
  rope(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    this.segment([x0, y0, z0], [x1, y1, z1], 0.012, true);
  }
  beam(A: number[], B: number[], r: number) { this.segment(A, B, r, false); }
  plank(A: number[], B: number[], depth: number) {
    const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B);
    const L = a.distanceTo(b);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(L, 0.05, depth));
    this.add(new THREE.BoxGeometry(1, 1, 1), m, PLANK);
  }
  mound(x: number, y: number, z: number, s: number) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.1 * s, z), new THREE.Quaternion(), new THREE.Vector3(s * 1.4, s * 0.55, s * 1.1));
    this.add(new THREE.IcosahedronGeometry(1, 0), m, DIRT);
  }
  private segment(A: number[], B: number[], r: number, rope: boolean) {
    const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B);
    const L = a.distanceTo(b);
    if (L < 1e-3) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, L, 1));
    this.add(new THREE.CylinderGeometry(r, r, 1, rope ? 3 : 5), m, PALETTE.trunk, rope);
  }
  build(g: THREE.Group, mat: THREE.Material, rope: THREE.Material) {
    if (this.pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    if (this.rpos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.rpos, 3));
      geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, rope));
    }
  }
}

/** 채석 구덩이 그리기 (+ 지형·물 구멍) */
export class PitRenderer {
  readonly group = new THREE.Group();
  readonly holes = new PitHoles();
  private views = new Map<number, PitView>();
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  private rope = new THREE.MeshLambertMaterial({ color: ROPE });

  constructor(private state: GameState, private sys: PitSystem, private terrain: Terrain, bus: EventBus) {
    bus.on('pit:changed', () => { /* frame에서 모양 열쇠로 다시 만든다 */ });
  }

  frame(_dt: number) {
    const alive = new Set<number>();
    const list: { p: PitState; depth: number }[] = [];
    for (const p of this.state.pits) {
      alive.add(p.uid);
      let v = this.views.get(p.uid);
      if (!v) { v = new PitView(p.uid); this.views.set(p.uid, v); this.group.add(v.g); }
      const depth = this.sys.depthOf(p);
      v.sync(p, depth, this.sys, this.terrain, this.mat, this.rope);
      list.push({ p, depth });
    }
    for (const [uid, v] of this.views) if (!alive.has(uid)) { v.dispose(); this.views.delete(uid); }
    this.holes.set(list);
  }
}
