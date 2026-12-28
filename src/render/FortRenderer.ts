import * as THREE from 'three';
import { ChunkBatch } from './SceneBatch';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FORT_LOOK, FORT_PARTS, FORT_RULES, fortDef, type FortId } from '../data/walls';
import type { FortGate, FortLine, FortSeg, P2 } from '../entities/Fort';
import { fortProfile, type FortGeo, type FortPlan, type FortSystem, type WallPoint } from '../systems/FortSystem';
import type { Terrain } from '../world/Terrain';

type V3 = [number, number, number];
const C = FORT_LOOK.colors;
/** 정점색은 선형 공간 */
const lin = (c: number): V3 => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; };
export const COL = Object.fromEntries(Object.entries(C).map(([k, v]) => [k, lin(v)])) as Record<keyof typeof C, V3>;
const mul = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** 자리마다 늘 같은 난수 */
export const h3 = (a: number, b: number, c = 0) => { const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return x - Math.floor(x); };

/** 면을 쌓는 버퍼 (정점색 · 평평한 음영) */
export class Buf {
  pos: number[] = [];
  col: number[] = [];
  tri(a: V3, b: V3, c: V3, k: V3) { this.pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.col.push(...k); }
  quad(a: V3, b: V3, c: V3, d: V3, k: V3) { this.tri(a, b, c, k); this.tri(a, c, d, k); }
  /** 상자: 가운데 바닥 o, 축 x·y·z(단위), 크기 */
  box(o: V3, x: V3, y: V3, z: V3, sx: number, sy: number, sz: number, k: V3) {
    // 면이 늘 바깥을 보게: 축이 왼손 차례면 x를 거꾸로
    if ((x[1] * y[2] - x[2] * y[1]) * z[0] + (x[2] * y[0] - x[0] * y[2]) * z[1] + (x[0] * y[1] - x[1] * y[0]) * z[2] < 0) x = [-x[0], -x[1], -x[2]];
    const p = (a: number, b: number, c: number): V3 => [o[0] + x[0] * a * sx + y[0] * b * sy + z[0] * c * sz, o[1] + x[1] * a * sx + y[1] * b * sy + z[1] * c * sz, o[2] + x[2] * a * sx + y[2] * b * sy + z[2] * c * sz];
    const a = p(-0.5, 0, -0.5), b = p(0.5, 0, -0.5), c = p(0.5, 0, 0.5), d = p(-0.5, 0, 0.5), e = p(-0.5, 1, -0.5), f = p(0.5, 1, -0.5), g = p(0.5, 1, 0.5), h = p(-0.5, 1, 0.5);
    const t = mul(k, 1.06), s = mul(k, 0.94);
    this.quad(b, a, e, f, k); this.quad(d, c, g, h, k); this.quad(a, d, h, e, s); this.quad(c, b, f, g, s); this.quad(h, g, f, e, t); this.quad(a, b, c, d, s);
  }
  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
/** 반복 부재 모음 */
class Inst {
  m: number[] = [];
  c: number[] = [];
  n = 0;
  put(o: V3, x: V3, y: V3, z: V3, sx: number, sy: number, sz: number, k: V3) {
    this.m.push(x[0] * sx, x[1] * sx, x[2] * sx, 0, y[0] * sy, y[1] * sy, y[2] * sy, 0, z[0] * sz, z[1] * sz, z[2] * sz, 0, o[0], o[1], o[2], 1);
    this.c.push(k[0], k[1], k[2]);
    this.n++;
  }
  /** 부재마다 형상을 펴서 at째 정점부터 적는다 */
  write(geo: THREE.BufferGeometry, pos: Float32Array, col: Float32Array, at: number) {
    const src = geo.attributes.position, idx = geo.index, k = idx ? idx.count : src.count, m = this.m, c = this.c;
    let o = at * 3;
    for (let i = 0; i < this.n; i++) {
      const e = i * 16;
      for (let j = 0; j < k; j++, o += 3) {
        const v = idx ? idx.getX(j) : j, x = src.getX(v), y = src.getY(v), z = src.getZ(v);
        pos[o] = m[e] * x + m[e + 4] * y + m[e + 8] * z + m[e + 12];
        pos[o + 1] = m[e + 1] * x + m[e + 5] * y + m[e + 9] * z + m[e + 13];
        pos[o + 2] = m[e + 2] * x + m[e + 6] * y + m[e + 10] * z + m[e + 14];
        col[o] = c[i * 3]; col[o + 1] = c[i * 3 + 1]; col[o + 2] = c[i * 3 + 2];
      }
    }
  }
  verts(geo: THREE.BufferGeometry) { return this.n * (geo.index ? geo.index.count : geo.attributes.position.count); }
}
const UP: V3 = [0, 1, 0];

/** 다듬은 듯 만 듯한 성돌: 앞이 볼록한 베개 모양 (x 너비 · y 높이 · z 앞) */
function stoneGeo() {
  const b: V3[] = [[-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0]];
  const m: V3[] = [[-0.49, 0.02, 0.66], [0.49, 0.02, 0.66], [0.49, 0.98, 0.66], [-0.49, 0.98, 0.66]];
  const f: V3[] = [[-0.36, 0.16, 1], [0.38, 0.13, 1], [0.35, 0.86, 1], [-0.38, 0.84, 1]];
  const p: number[] = [];
  const q = (a: V3, c: V3, d: V3, e: V3) => p.push(...a, ...c, ...d, ...a, ...d, ...e);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; q(b[i], b[j], m[j], m[i]); q(m[i], m[j], f[j], f[i]); }
  q(f[0], f[1], f[2], f[3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}
/** 말뚝: 지름 1 · 높이 1, 끝을 뾰족하게 깎았다 */
function stakeGeo() {
  const g = mergeGeometries([
    new THREE.CylinderGeometry(0.47, 0.5, 0.89, 7, 1, true).translate(0, 0.445, 0).toNonIndexed(),
    new THREE.ConeGeometry(0.47, 0.11, 7, 1, true).translate(0, 0.945, 0).toNonIndexed(),
  ])!;
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  return g;
}

interface Chunk { dirty: boolean }
interface DoorVis { group: THREE.Group; l: THREE.Object3D; r: THREE.Object3D; k: number }

/** 켜 높이 목록 (아래 → 위, 합 = H) */
const courseCache = new Map<number, number[]>();
export function courses(H: number): number[] {
  let c = courseCache.get(H);
  if (c) return c;
  const L = FORT_LOOK.course, n = Math.max(3, Math.round(H / ((L.bottom + L.top) / 2)));
  c = Array.from({ length: n }, (_, i) => L.bottom + (L.top - L.bottom) * (i / (n - 1)));
  const k = H / c.reduce((a, b) => a + b, 0);
  c = c.map((v) => v * k);
  courseCache.set(H, c);
  return c;
}

/**
 * 성벽 그리기 (systems/FortSystem 상태 → 메시).
 * 성벽 한 줄을 구간 여덟(약 32m)씩 묶어 묶음마다 형상을 만들고, 그리기는 전체를 두 번에 한다(ChunkBatch).
 * 공정·파손이 바뀐 묶음만 0.2초 간격으로 다시 만든다. 성문 문짝은 따로(여닫는 움직임).
 */
export class FortRenderer {
  readonly group = new THREE.Group();
  private chunks = new Map<string, Chunk>();
  private doors = new Map<number, DoorVis>();
  private bridges = new Map<number, THREE.Mesh>();
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  /** 성벽 전체를 두 묶음으로: 그림자 있는 것(흙·판자·말뚝) · 성돌 */
  private solid = new ChunkBatch(this.mat, true);
  private stones = new ChunkBatch(this.mat, false);
  private stone = stoneGeo();
  private stake = stakeGeo();
  private acc = 0;
  private preview: THREE.Mesh;
  private ring: THREE.LineSegments;
  private sel: number | null = null;
  /** 들어 올리는 장치: 0 없음 · 1 도르래(녹로) · 2 거중기 */
  liftLevel: () => number = () => 0;
  private lift: THREE.Group | null = null;
  private liftT = 0;
  stats = { stones: 0, stakes: 0, rebuilt: 0, ms: 0 };

  constructor(private terrain: Terrain, private fort: FortSystem) {
    this.preview = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    this.preview.visible = false; this.preview.frustumCulled = false; this.preview.renderOrder = 4;
    this.ring = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf3e3a6, transparent: true, opacity: 0.9, depthTest: false }));
    this.ring.visible = false; this.ring.frustumCulled = false; this.ring.renderOrder = 5;
    this.group.add(this.preview, this.ring, this.solid.mesh, this.stones.mesh);
  }

  /** 한 구간(없으면 줄 전체)이 바뀜 */
  changed(line: number, seg?: number) {
    const l = this.fort.line(line);
    if (!l) { this.drop(line); return; }
    const K = FORT_LOOK.chunk, n = Math.ceil(l.segs.length / K);
    if (seg == null) { for (let i = 0; i < n; i++) this.mark(line, i); for (const k of this.chunks.keys()) { const [a, b] = k.split(':'); if (+a === line && b !== 'p' && +b >= n) this.kill(k); } this.mark(line, 'p'); }
    else for (const j of [seg - 1, seg, seg + 1]) if (j >= 0 && j < l.segs.length) this.mark(line, Math.floor(j / K));
  }
  /** 시설(치·계단·옹성·망루·녹각)만 */
  partsChanged(line: number) { this.mark(line, 'p'); }
  private mark(line: number, c: number | 'p') {
    const k = `${line}:${c}`;
    let e = this.chunks.get(k);
    if (!e) { e = { dirty: true }; this.chunks.set(k, e); }
    e.dirty = true;
  }
  private kill(k: string) { if (this.chunks.delete(k)) this.wipe(k); }
  private wipe(k: string) { this.solid.drop(k); this.stones.drop(k); }
  private drop(line: number) { for (const k of [...this.chunks.keys()]) if (k.startsWith(`${line}:`)) this.kill(k); }
  reset() { for (const k of [...this.chunks.keys()]) this.kill(k); for (const d of this.doors.values()) this.group.remove(d.group); this.doors.clear(); for (const b of this.bridges.values()) this.group.remove(b); this.bridges.clear(); this.select(null); for (const l of this.fort.lines) this.changed(l.id); }
  terrainChanged(x0: number, z0: number, x1: number, z1: number) {
    for (const l of this.fort.lines) {
      const B = this.fort.geo(l).box;
      if (B.x1 < x0 || B.x0 > x1 || B.z1 < z0 || B.z0 > z1) continue;
      l.segs.forEach((s, i) => { if (i % 3) return; const p = this.fort.at(l, (s.s0 + s.s1) / 2); if (p.x > x0 - 8 && p.x < x1 + 8 && p.z > z0 - 8 && p.z < z1 + 8) this.changed(l.id, i); });
    }
  }

  frame(dt: number) {
    this.acc += dt;
    if (this.acc >= 0.2) {
      const t0 = performance.now();
      let n = 0;
      for (const [k, e] of this.chunks) {
        if (!e.dirty) continue;
        if (n && performance.now() - t0 > 12) break;
        e.dirty = false; n++;
        this.build(k);
      }
      if (n) { this.acc = 0; this.stats.rebuilt += n; this.stats.ms = performance.now() - t0; }
    }
    this.frameDoors(dt);
    this.frameLift(dt);
  }

  private build(key: string) {
    const [a, b] = key.split(':');
    const l = this.fort.line(+a);
    if (!l) { this.wipe(key); return; }
    const buf = new Buf(), st = new Inst(), sk = new Inst();
    if (b === 'p') this.parts(l, buf, st, sk);
    else { const K = FORT_LOOK.chunk, i0 = +b * K; for (let i = i0; i < Math.min(l.segs.length, i0 + K); i++) this.seg(l, i, buf, st, sk); }
    // 흙·판자·말뚝은 그림자를 드리우고, 성돌은 벽 속살이 대신 드리운다
    const nb = buf.pos.length / 3, nk = sk.verts(this.stake), pos = new Float32Array((nb + nk) * 3), col = new Float32Array((nb + nk) * 3);
    pos.set(buf.pos); col.set(buf.col); sk.write(this.stake, pos, col, nb);
    this.solid.set(key, pos, col);
    const ns = st.verts(this.stone) * 3, sp = new Float32Array(ns), sc = new Float32Array(ns);
    st.write(this.stone, sp, sc, 0);
    this.stones.set(key, sp, sc);
    this.stats.stones += st.n; this.stats.stakes += sk.n;
  }

  // ── 구간 ──

  private P(p: WallPoint, u: number, y: number): V3 { return [p.x + p.nx * u, y, p.z + p.nz * u]; }
  private ground(p: WallPoint, u: number) { return this.terrain.heightAt(p.x + p.nx * u, p.z + p.nz * u); }
  private T(p: WallPoint): V3 { return [p.tx, 0, p.tz]; }
  private N(p: WallPoint): V3 { return [p.nx, 0, p.nz]; }

  private seg(l: FortLine, i: number, buf: Buf, st: Inst, sk: Inst) {
    const seg = l.segs[i], f = this.fort;
    if (seg.gate != null) { this.gate(l, seg, f.gate(l, seg.gate)!, buf, st, sk); return; }
    const ratio = f.hpRatio(l, seg), done = f.done(l, seg);
    const stage = seg.stage, frac = seg.work;
    // 개축: 새 벽이 반쯤 오를 때까지 옛 벽이 서 있다
    if (seg.from) {
      const old = fortDef(seg.from), np = f.progressOf(l, seg);
      if (old.topW <= 0 || np < 0.45) this.wall(l, i, seg, seg.from, old.stages.length, 0, Math.min(ratio, 0.8), buf, st, sk);
    }
    if (stage === 0 && frac === 0 && !seg.from) { this.planned(l, seg, buf); return; }
    this.wall(l, i, seg, seg.type, done ? 99 : stage, frac, ratio, buf, st, sk);
  }

  /** 아직 시작 안 한 구간: 줄띄우기 말뚝 */
  private planned(l: FortLine, seg: FortSeg, buf: Buf) {
    const p = this.fort.at(l, (seg.s0 + seg.s1) / 2), y = this.ground(p, 0);
    buf.box(this.P(p, 0, y), this.T(p), UP, this.N(p), 0.06, 0.45, 0.06, COL.woodNew);
    const a = this.fort.at(l, seg.s0), b = this.fort.at(l, seg.s1);
    const ya = this.ground(a, 0) + 0.3, yb = this.ground(b, 0) + 0.3;
    buf.quad(this.P(a, -0.02, ya), this.P(b, -0.02, yb), this.P(b, 0.02, yb), this.P(a, 0.02, ya), COL.rope);
  }

  private wall(l: FortLine, i: number, seg: FortSeg, type: FortId, stage: number, frac: number, ratio: number, buf: Buf, st: Inst, sk: Inst) {
    if (type === 'mokchaek' || type === 'mokchaekEarth') this.palisade(l, i, seg, type, stage, frac, ratio, buf, st, sk);
    else if (type === 'toseong') this.rammed(l, i, seg, stage, frac, ratio, buf, st, sk);
    else this.stoneWall(l, i, seg, stage, frac, ratio, buf, st);
  }

  // ── 목책 ──

  private palisade(l: FortLine, _i: number, seg: FortSeg, type: FortId, stage: number, frac: number, ratio: number, buf: Buf, _st: Inst, sk: Inst) {
    const D = fortDef(type), H = D.height, S = FORT_LOOK.stake, len = seg.s1 - seg.s0, f = this.fort;
    const earth = type === 'mokchaekEarth';
    const rows = earth ? [FORT_LOOK.doubleGap / 2, -FORT_LOOK.doubleGap / 2] : [0];
    const char = !!seg.charred || !!seg.burn, broken = ratio <= 0;
    const n = Math.round(len / S.gap);
    if (stage <= 1) {
      // 자리 표시 말뚝 · 구덩이 (파낸 흙은 안쪽에)
      const k = stage === 0 ? Math.ceil(frac * 5) : 5;
      for (let j = 0; j < k; j++) { const p = f.at(l, seg.s0 + ((j + 0.5) * len) / 5); buf.box(this.P(p, 0.5, this.ground(p, 0.5)), this.T(p), UP, this.N(p), 0.05, 0.5, 0.05, COL.woodNew); }
      if (stage === 1) this.trench(l, seg.s0, seg.s0 + len * frac, earth ? 0.75 : 0.32, buf);
      return;
    }
    if (stage === 2 && frac < 1) this.trench(l, seg.s0 + len * frac, seg.s1, earth ? 0.75 : 0.32, buf);
    const total = n * rows.length, shown = stage > 2 ? total : frac * total;
    let c = 0;
    for (const u of rows) for (let j = 0; j < n; j++, c++) {
      if (c >= shown) break;
      const s = seg.s0 + ((j + 0.5) * len) / n, p = f.at(l, s), r = h3(l.id * 13 + Math.round(s * 7), u * 10 + 3), r2 = h3(Math.round(s * 11), 5, l.id);
      const y = this.ground(p, u) - 0.15;
      let h = H + 0.15 + (r - 0.5) * 0.22, tilt = (r2 - 0.5) * 0.05, side = (r - 0.5) * 0.04;
      // 지금 세우는 말뚝: 누운 데서 일어선다
      if (stage === 2 && c > shown - 1) { const k = shown - c; tilt = (1 - k * k * (3 - 2 * k)) * 1.35; }
      if (broken) {
        // 무너짐: 대부분 넘어지고 밑동만 남는다
        if (r2 < 0.55) { h *= 0.18 + r * 0.25; tilt = (r - 0.5) * 0.7; } else { tilt = (r2 < 0.8 ? 1 : -1) * (1.25 + r * 0.25); h *= 0.9; }
      } else if (r2 < (1 - ratio) * 0.65) { if (r < 0.6) h *= 0.35 + r * 0.7; else { tilt = (r - 0.8) * 2.4; side = (r2 - 0.3) * 0.6; } }
      const d = S.d * (0.92 + r2 * 0.2);
      const shade = 0.82 + r * 0.3;
      const k = char ? mul(COL.char, 0.8 + r * 0.9) : mul(stage <= 3 ? mix(COL.woodNew, COL.wood, 0.4) : COL.wood, shade);
      // 기울기: 바깥쪽(n)으로 tilt, 옆(t)으로 side
      const ct = Math.cos(tilt), stt = Math.sin(tilt);
      const Y: V3 = [p.nx * stt + p.tx * side, ct, p.nz * stt + p.tz * side];
      const X: V3 = this.T(p), Z: V3 = [Y[1] * X[2] - Y[2] * X[1], Y[2] * X[0] - Y[0] * X[2], Y[0] * X[1] - Y[1] * X[0]];
      sk.put(this.P(p, u, y), X, Y, Z, d, h, d, k);
    }
    // 가로대
    const railK = stage > 3 ? 1 : stage === 3 ? frac : 0;
    if (railK > 0 && !broken) {
      const wood = char ? COL.char : COL.woodDark;
      for (const u of rows) for (const q of S.rails) {
        const a = f.at(l, seg.s0), b = f.at(l, seg.s0 + len * railK), du = u + (u >= 0 && earth ? 0.14 : -0.15);
        const pa = this.P(a, du, this.ground(a, u) + H * q), pb = this.P(b, du, this.ground(b, u) + H * q);
        this.beam(buf, pa, pb, 0.1, wood);
      }
    }
    // 흙 채우기 · 바르기
    if (earth && (stage > 4 || stage === 4) && !broken) {
      const k = stage > 4 ? 1 : frac, hh = H * 0.82 * Math.min(1, k * 1.6), col = char ? mix(COL.clay, COL.char, 0.55) : COL.clay;
      const N = 4;
      for (let j = 0; j < N; j++) {
        const a = f.at(l, seg.s0 + (len * j) / N), b = f.at(l, seg.s0 + (len * (j + 1)) / N);
        const w = FORT_LOOK.doubleGap / 2, ya = this.ground(a, 0), yb = this.ground(b, 0), kk = mul(col, 0.92 + h3(j, seg.s0) * 0.12);
        buf.quad(this.P(a, w, ya + hh), this.P(b, w, yb + hh), this.P(b, -w, yb + hh), this.P(a, -w, ya + hh), kk);
        if (k > 0.55 || stage > 4) {
          // 바깥 아래쪽 진흙 바름 (울퉁불퉁한 윗단)
          const o = w + 0.15, kc = stage > 4 ? 1 : (k - 0.55) / 0.45, t0 = (1.7 + h3(j, seg.s0, 3) * 0.35) * kc, t1 = (1.7 + h3(j + 1, seg.s0, 3) * 0.35) * kc;
          if (h3(j, seg.s0, 9) < 1 - ratio) continue;
          buf.quad(this.P(a, o + 0.22, this.ground(a, o) - 0.1), this.P(b, o + 0.22, this.ground(b, o) - 0.1), this.P(b, o, this.ground(b, o) + t1), this.P(a, o, this.ground(a, o) + t0), mul(kk, 0.95));
        }
      }
    }
  }

  private trench(l: FortLine, s0: number, s1: number, hw: number, buf: Buf) {
    if (s1 - s0 < 0.1) return;
    const n = Math.max(1, Math.round(s1 - s0));
    for (let j = 0; j < n; j++) {
      const a = this.fort.at(l, s0 + ((s1 - s0) * j) / n), b = this.fort.at(l, s0 + ((s1 - s0) * (j + 1)) / n);
      const y = (p: WallPoint, u: number) => this.ground(p, u) + 0.05;
      buf.quad(this.P(a, hw, y(a, hw)), this.P(b, hw, y(b, hw)), this.P(b, -hw, y(b, -hw)), this.P(a, -hw, y(a, -hw)), COL.trench);
      // 파낸 흙 둔덕
      const m = this.fort.at(l, s0 + ((s1 - s0) * (j + 0.5)) / n), u = -hw - 0.7, g = this.ground(m, u);
      const h = 0.3 + h3(j, s0) * 0.15, top = this.P(m, u, g + h);
      const q = [this.P(a, u + 0.45, g - 0.05), this.P(b, u + 0.45, g - 0.05), this.P(b, u - 0.45, g - 0.05), this.P(a, u - 0.45, g - 0.05)];
      for (let e = 0; e < 4; e++) buf.tri(q[e], q[(e + 1) % 4], top, mul(COL.earthDark, 0.95 + e * 0.04));
    }
  }

  private beam(buf: Buf, a: V3, b: V3, w: number, k: V3, h = w) {
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
    if (L < 1e-3) return;
    const z: V3 = [d[0] / L, d[1] / L, d[2] / L];
    let x: V3 = [z[2], 0, -z[0]]; const xl = Math.hypot(...x) || 1; x = xl < 1e-3 ? [1, 0, 0] : [x[0] / xl, 0, x[2] / xl];
    const y: V3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const c: V3 = [(a[0] + b[0]) / 2 - y[0] * h * 0.5, (a[1] + b[1]) / 2 - y[1] * h * 0.5, (a[2] + b[2]) / 2 - y[2] * h * 0.5];
    buf.box(c, x, y, z, w, h, L, k);
  }

  // ── 토성 ──

  private rammed(l: FortLine, i: number, seg: FortSeg, stage: number, frac: number, ratio: number, buf: Buf, st: Inst, sk: Inst) {
    const D = fortDef('toseong'), P = fortProfile(D), H = D.height;
    if (ratio <= 0) { this.rubble(l, seg, P.outBase, 'earth', buf, st); return; }
    const pad = 0.28;
    const hNow = stage === 0 ? pad * frac : stage === 1 ? pad : stage === 2 ? pad + Math.floor(((H - pad) * frac) / 0.12) * 0.12 : H;
    this.body(l, i, seg, H, hNow, P, 'earth', ratio, buf);
    // 판자 틀 (지금 켜 높이까지 올라간다)
    if (stage >= 1 && stage <= 3) {
      const k = stage === 1 ? frac : stage === 3 ? 1 - frac : 1, len = seg.s1 - seg.s0;
      const u = (y: number) => [P.outBase - ((P.outBase - P.outTop) * y) / H, P.inBase + ((P.inTop - P.inBase) * y) / H];
      const [uo, ui] = u(hNow);
      const nP = 3;
      for (let j = 0; j < Math.ceil(nP * k); j++) {
        const p = this.fort.at(l, seg.s0 + ((j + 0.5) * len) / nP);
        for (const q of [uo + 0.12, ui - 0.12]) { const y = this.ground(p, q) - 0.2, h = p.gy + hNow + 0.75 - y; sk.put(this.P(p, q, y), this.T(p), UP, this.N(p), 0.13, h, 0.13, COL.woodNew); }
        this.beam(buf, this.P(p, uo + 0.2, p.gy + hNow + 0.55), this.P(p, ui - 0.2, p.gy + hNow + 0.55), 0.08, COL.woodDark);
      }
      if (k > 0.4) for (const q of [uo + 0.05, ui - 0.05]) for (const dy of [0.02, 0.27]) {
        const a = this.fort.at(l, seg.s0), b = this.fort.at(l, seg.s0 + len * k);
        const A = this.P(a, q, a.gy + hNow + dy + 0.12), B = this.P(b, q, b.gy + hNow + dy + 0.12);
        this.beam(buf, A, B, 0.05, mul(COL.plank, 0.95 + dy), 0.23);
      }
    }
    // 흙 여장
    if (stage >= 4) this.parapet(l, seg, 'toseong', stage === 4 ? frac : 1, ratio, buf);
  }

  /** 단면 몸통: 바깥 면(어두운 뒤채움/판축 켜) · 윗면 · 안쪽 비탈 · 끝막이 */
  private body(l: FortLine, i: number, seg: FortSeg, H: number, h: number, P: ReturnType<typeof fortProfile>, kind: 'earth' | 'stone', ratio: number, buf: Buf) {
    if (h <= 0.02) return;
    const len = seg.s1 - seg.s0, n = Math.max(1, Math.round(len / 1.3)), f = this.fort;
    const rows = kind === 'earth' ? Math.max(1, Math.ceil(h / FORT_LOOK.layer)) : 1;
    const outAt = (y: number) => P.outBase - ((P.outBase - P.outTop) * y) / H - (kind === 'stone' ? 0.34 : 0);
    const inAt = (y: number) => P.inBase + ((P.inTop - P.inBase) * y) / H;
    for (let j = 0; j < n; j++) {
      const sa = seg.s0 + (len * j) / n, sb = seg.s0 + (len * (j + 1)) / n, a = f.at(l, sa), b = f.at(l, sb);
      // 바깥 면
      for (let r = 0; r < rows; r++) {
        const y0 = (h * r) / rows, y1 = (h * (r + 1)) / rows;
        const wob = (s: number, q: number) => (kind === 'earth' ? (h3(Math.round(s * 3), q, l.id) - 0.5) * 0.14 + (1 - ratio) * h3(Math.round(s * 5), q, 7) * -0.5 : 0);
        const bot = (p: WallPoint) => (r === 0 ? Math.min(p.gy, this.ground(p, P.outBase)) - 0.5 : p.gy + y0);
        const k = kind === 'earth' ? mul(r % 2 ? COL.earth : COL.earthDark, 0.93 + h3(j, r, i) * 0.12) : mul(COL.mortar, 0.9 + h3(j, r, i) * 0.15);
        buf.quad(this.P(a, outAt(y0) + wob(sa, r), bot(a)), this.P(b, outAt(y0) + wob(sb, r), bot(b)), this.P(b, outAt(y1) + wob(sb, r + 1), b.gy + y1), this.P(a, outAt(y1) + wob(sa, r + 1), a.gy + y1), k);
      }
      // 윗면
      const tk = mul(COL.earthTop, (h >= H - 0.01 ? 1 : 0.86) * (0.94 + h3(j, i, 2) * 0.1));
      buf.quad(this.P(a, outAt(h), a.gy + h), this.P(b, outAt(h), b.gy + h), this.P(b, inAt(h), b.gy + h), this.P(a, inAt(h), a.gy + h), tk);
      // 안쪽 비탈: 흙 + 풀 (위아래 두 칸)
      for (const [q0, q1] of [[0, 0.5], [0.5, 1]] as const) {
        const y0 = h * q0, y1 = h * q1;
        const g = (p: WallPoint) => (q0 === 0 ? Math.min(p.gy, this.ground(p, P.inBase)) - 0.3 : p.gy + y0);
        const k = mix(COL.earth, COL.grass, (h >= H - 0.01 ? 0.55 : 0.1) + h3(j, i, 4 + q0) * 0.3);
        buf.quad(this.P(a, inAt(y0), g(a)), this.P(b, inAt(y0), g(b)), this.P(b, inAt(y1), b.gy + y1), this.P(a, inAt(y1), a.gy + y1), mul(k, 0.95));
      }
    }
    // 끝막이: 이웃이 다르면 (짓는 중 · 무너짐 · 성문 · 끝)
    for (const e of [0, 1]) {
      const j = e ? i + 1 : i - 1, q = l.closed ? l.segs[(j + l.segs.length) % l.segs.length] : l.segs[j];
      if (q && q.gate == null && q.type === seg.type && this.fort.done(l, q) && this.fort.done(l, seg) && q.hp !== 0) continue;
      const p = f.at(l, e ? seg.s1 - 0.02 : seg.s0 + 0.02);
      const A = this.P(p, outAt(0), p.gy - 0.6), B = this.P(p, outAt(h), p.gy + h), Cc = this.P(p, inAt(h), p.gy + h), Dd = this.P(p, inAt(0), p.gy - 0.6);
      buf.quad(A, B, Cc, Dd, kind === 'earth' ? COL.earthDark : COL.mortar);
    }
  }

  // ── 석축 ──

  private stoneWall(l: FortLine, i: number, seg: FortSeg, stage: number, frac: number, ratio: number, buf: Buf, st: Inst) {
    const D = fortDef('seokseong'), P = fortProfile(D), H = D.height;
    if (ratio <= 0) { this.rubble(l, seg, P.outBase, 'stone', buf, st); return; }
    if (stage === 0) {
      this.trench(l, seg.s0, seg.s0 + (seg.s1 - seg.s0) * Math.min(1, frac * 1.6), P.outBase * 0.8, buf);
      if (frac > 0.5) this.face(l, i, seg.s0, seg.s1, (s, u) => this.off(l, s, u), P.outBase, 0, H, 0, 1, (frac - 0.5) * 2, 1, st);
      return;
    }
    const cs = courses(H);
    // 바깥 면: 아래 켜부터
    this.face(l, i, seg.s0, seg.s1, (s, u) => this.off(l, s, u), P.outBase, D.batter, H, 0, cs.length, stage === 1 ? frac : 1, ratio, st);
    const h = stage === 1 ? 0 : stage === 2 ? H * frac : H;
    if (stage >= 2) this.body(l, i, seg, H, h, P, 'stone', ratio, buf);
    else this.trench(l, seg.s0, seg.s1, P.outBase * 0.55, buf);
    if (stage >= 4) this.parapet(l, seg, 'seokseong', stage === 4 ? frac : 1, ratio, buf);
    // 떨어진 돌
    if (ratio < 0.8) this.fallen(l, seg, P.outBase, (1 - ratio) * 10, st);
  }

  private off(l: FortLine, s: number, u: number): { o: P2; p: WallPoint } { const p = this.fort.at(l, s); return { o: [p.x + p.nx * u, p.z + p.nz * u], p }; }

  /**
   * 성돌 쌓은 면. 켜마다 돌 길이가 다르고, 구간 경계는 켜마다 어긋나 이음매가 보이지 않는다.
   * 땅이 낮은 곳은 아래로 켜를 더 놓는다. k = 보이는 몫 (아래 켜부터), ratio가 낮으면 돌이 빠진다.
   */
  private face(l: FortLine, i: number, s0: number, s1: number, at: (s: number, u: number) => { o: P2; p: WallPoint }, u0: number, batter: number, H: number, c0: number, c1: number, k: number, ratio: number, st: Inst) {
    const L = FORT_LOOK.course, cs = courses(H), list: { c: number; a: number; b: number; y: number; h: number }[] = [];
    const edge = (s: number, c: number) => s + (h3(Math.round(s * 10), c + 40, l.id) - 0.5) * 0.7;
    const mid = this.fort.at(l, (s0 + s1) / 2);
    const gLow = Math.min(this.ground(this.fort.at(l, s0), u0), this.ground(this.fort.at(l, s1), u0), this.ground(mid, u0));
    let y = 0;
    const rows: { c: number; y: number; h: number }[] = [];
    for (let e = -1, yy = 0; mid.gy + yy > gLow - 0.1 && e > -7; e--) { yy -= L.bottom; rows.unshift({ c: e, y: yy, h: L.bottom }); }
    for (let c = 0; c < cs.length; c++) { if (c >= c0 && c < c1) rows.push({ c, y, h: cs[c] }); y += cs[c]; }
    for (const r of rows) {
      const a0 = edge(s0, r.c), b0 = edge(s1, r.c);
      let s = a0, q = 0;
      while (s < b0 - 0.05) {
        let w = r.h * (L.len[0] + (L.len[1] - L.len[0]) * h3(i * 31 + q, r.c + 7, l.id));
        if (b0 - (s + w) < r.h * 0.75) w = b0 - s;
        list.push({ c: r.c, a: s, b: s + w, y: r.y, h: r.h }); s += w; q++;
      }
    }
    const show = Math.ceil(list.length * k), miss = Math.max(0, 0.88 - ratio) * 0.75;
    for (let j = 0; j < show; j++) {
      const b = list[j], r = h3(j, i, l.id), r2 = h3(i * 7 + j, 3, l.id);
      if (miss > 0 && b.c >= 0 && r2 < miss * (0.5 + b.y / H)) continue;
      const sc = (b.a + b.b) / 2, u = u0 - (batter * Math.max(0, b.y)) / H - L.depth + (b.c <= 0 ? L.footOut : 0) + (r - 0.5) * 0.05;
      const { o, p } = at(sc, u);
      const col = mul(r < 0.25 ? COL.stoneDark : r > 0.78 ? COL.stoneWarm : COL.stone, 0.88 + r2 * 0.22);
      st.put([o[0], p.gy + b.y, o[1]], [p.tx, 0, p.tz], UP, [p.nx, 0, p.nz], (b.b - b.a) * 0.985, b.h * 0.975, L.depth, col);
    }
  }

  private fallen(l: FortLine, seg: FortSeg, u: number, n: number, st: Inst) {
    for (let j = 0; j < n; j++) {
      const r = h3(j, seg.s0, 21), r2 = h3(j, seg.s0, 22), p = this.fort.at(l, seg.s0 + (seg.s1 - seg.s0) * r), du = u + 0.4 + r2 * 1.6;
      const a = r * 6.28, x: V3 = [Math.cos(a), 0, Math.sin(a)], z: V3 = [-Math.sin(a), 0, Math.cos(a)], s = 0.35 + r2 * 0.3;
      st.put(this.P(p, du, this.ground(p, du) - 0.06), x, UP, z, s * 1.4, s * 0.8, s, mul(COL.stone, 0.85 + r * 0.25));
    }
  }

  /** 무너진 구간: 낮은 돌·흙더미 (넘어갈 수 있다) */
  private rubble(l: FortLine, seg: FortSeg, w: number, kind: 'earth' | 'stone', buf: Buf, st: Inst) {
    const len = seg.s1 - seg.s0, n = 4, K = 5;
    const hAt = (s: number, q: number) => { const e = 1 - Math.abs(q / K * 2 - 1); return e * (0.7 + h3(Math.round(s * 4), q, 3) * 0.55); };
    const uAt = (q: number) => -w - 0.6 + ((w * 2 + 1.8) * q) / K;
    for (let j = 0; j < n; j++) for (let q = 0; q < K; q++) {
      const sa = seg.s0 + (len * j) / n, sb = seg.s0 + (len * (j + 1)) / n, a = this.fort.at(l, sa), b = this.fort.at(l, sb);
      const v = (p: WallPoint, s: number, e: number) => this.P(p, uAt(e), this.ground(p, uAt(e)) - 0.05 + hAt(s, e));
      buf.quad(v(a, sa, q), v(b, sb, q), v(b, sb, q + 1), v(a, sa, q + 1), mul(kind === 'earth' ? COL.earthDark : mix(COL.earthDark, COL.stoneDark, 0.4), 0.9 + h3(j, q, 5) * 0.2));
    }
    if (kind === 'stone') for (let j = 0; j < 26; j++) {
      const r = h3(j, seg.s0, 31), r2 = h3(j, seg.s0, 32), r3 = h3(j, seg.s0, 33), p = this.fort.at(l, seg.s0 + len * r), u = -w + r2 * (w * 2 + 1.6);
      const a = r3 * 6.28, s = 0.35 + r3 * 0.35, q = ((u + w + 0.6) / (w * 2 + 1.8)) * K;
      st.put(this.P(p, u, this.ground(p, u) + (1 - Math.abs(q / K * 2 - 1)) * 0.75 - 0.1), [Math.cos(a), 0.2, Math.sin(a)], UP, [-Math.sin(a), 0, Math.cos(a)], s * 1.5, s * 0.9, s, mul(COL.stone, 0.8 + r2 * 0.3));
    }
  }

  /** 여장: 한 첩 3m, 사이는 타구(틈) · 첩마다 총안 */
  private parapet(l: FortLine, seg: FortSeg, type: FortId, k: number, ratio: number, buf: Buf) {
    const D = fortDef(type), P = fortProfile(D), A = D.parapet!, H = D.height;
    const n0 = Math.floor(seg.s0 / A.len), n1 = Math.ceil(seg.s1 / A.len);
    for (let q = n0; q < n1; q++) {
      const a = Math.max(seg.s0, q * A.len + FORT_RULES.notch / 2), b = Math.min(seg.s1, (q + 1) * A.len - FORT_RULES.notch / 2);
      if (b - a < 0.12 || (a - seg.s0) / (seg.s1 - seg.s0) > k) continue;
      const lost = h3(q, l.id, 51) < (0.8 - ratio) * 1.2;
      this.merlon(l, a, b, P.outTop, H, lost ? A.h * (0.15 + h3(q, 2, 52) * 0.35) : A.h, A.thick, type, !lost && b - a > 1.2 ? A.holes : 0, q, buf);
    }
  }
  private merlon(l: FortLine, a: number, b: number, uOut: number, H: number, h: number, th: number, type: FortId, holes: number, seed: number, buf: Buf) {
    const pa = this.fort.at(l, a), pb = this.fort.at(l, b), earth = type === 'toseong';
    const col = mul(earth ? COL.earth : COL.stoneWarm, 0.92 + h3(seed, 9, l.id) * 0.14), cap = mul(earth ? COL.earthTop : COL.stoneDark, 0.95);
    const v = (p: WallPoint, u: number, y: number) => this.P(p, u, p.gy + H + y);
    const i = uOut - th;
    buf.quad(v(pa, uOut, 0), v(pb, uOut, 0), v(pb, uOut, h), v(pa, uOut, h), col);
    buf.quad(v(pa, i, 0), v(pb, i, 0), v(pb, i, h), v(pa, i, h), mul(col, 0.95));
    buf.quad(v(pa, uOut, 0), v(pa, i, 0), v(pa, i, h), v(pa, uOut, h), mul(col, 0.9));
    buf.quad(v(pb, uOut, 0), v(pb, i, 0), v(pb, i, h), v(pb, uOut, h), mul(col, 0.9));
    // 덮개돌: 가운데가 조금 솟은 지붕꼴
    const m = (uOut + i) / 2, o = 0.05;
    buf.quad(v(pa, uOut + o, h), v(pb, uOut + o, h), v(pb, m, h + 0.13), v(pa, m, h + 0.13), cap);
    buf.quad(v(pa, i - o, h), v(pb, i - o, h), v(pb, m, h + 0.13), v(pa, m, h + 0.13), cap);
    for (let q = 0; q < holes; q++) {
      const p = this.fort.at(l, a + ((q + 1) * (b - a)) / (holes + 1));
      for (const u of [uOut + 0.012, i - 0.012]) {
        const e = (dv: number, y: number): V3 => [p.x + p.nx * u + p.tx * dv, p.gy + H + y, p.z + p.nz * u + p.tz * dv];
        buf.quad(e(-0.11, h * 0.36), e(0.11, h * 0.36), e(0.11, h * 0.66), e(-0.11, h * 0.66), COL.char);
      }
    }
  }

  // ── 성문 ──

  private gate(l: FortLine, seg: FortSeg, g: FortGate, buf: Buf, st: Inst, sk: Inst) {
    const D = fortDef(seg.type), P = fortProfile(D), H = D.height, p = this.fort.at(l, g.s), w = g.w, T = this.T(p), N = this.N(p);
    const stages = this.fort.gateStages(l, g).map((s) => s.id), done = g.stage >= stages.length;
    const k = (id: string) => { const i = stages.indexOf(id); return i < 0 ? 0 : g.stage > i || done ? 1 : g.stage === i ? g.work : 0; };
    const o = (v: number, u: number, y: number): V3 => [p.x + p.tx * v + p.nx * u, y, p.z + p.tz * v + p.nz * u];
    if (g.stage === 0 && g.work === 0) { this.planned(l, seg, buf); return; }
    const char = !!g.charred || !!g.burn, wd = char ? COL.char : COL.woodDark;
    if (D.topW <= 0) {
      // 목책 문: 굵은 기둥 둘 + 가로보 + 맞배 널지붕
      const y = p.gy, b = k('base'), f = k('frame');
      for (const v of [-1, 1]) sk.put(o(v * (w / 2 - 0.02), 0, y - 0.3), T, UP, N, 0.36, (H + 1.1) * Math.max(0.05, b * 0.3 + f * 0.7), 0.36, wd);
      if (f > 0.6) {
        this.beam(buf, o(-w / 2 - 0.35, 0, y + H + 0.35), o(w / 2 + 0.35, 0, y + H + 0.35), 0.26, wd);
        this.beam(buf, o(-w / 2 - 0.2, 0, y + H - 0.05), o(w / 2 + 0.2, 0, y + H - 0.05), 0.18, wd);
      }
      if (done) for (const q of [-1, 1]) buf.quad(o(-w / 2 - 0.55, 0, y + H + 0.95), o(w / 2 + 0.55, 0, y + H + 0.95), o(w / 2 + 0.55, q * 0.75, y + H + 0.5), o(-w / 2 - 0.55, q * 0.75, y + H + 0.5), char ? COL.char : COL.thatch);
      return;
    }
    const stone = seg.type === 'seokseong', gh = H * FORT_LOOK.gateH, y = p.gy, base = k('base'), fr = k('frame');
    // 문설주: 통로 양옆 벽 (안팎으로 두께만큼)
    const jh = gh * (0.12 * base + 0.88 * fr), uo = P.outTop, ui = Math.max(P.inTop - 0.6, P.inBase + 0.4), dp = uo - ui;
    for (const v of [-1, 1]) {
      const kk = stone ? COL.stoneDark : COL.stone;
      buf.box(o(v * (w / 2 + 0.24), (uo + ui) / 2, y - 0.4), T, UP, N, 0.5, jh + 0.4, dp + 0.2, kk);
      if (jh > 0.4) {
        // 설주 돌 줄눈
        const cs = Math.max(2, Math.round(jh / 0.55));
        for (let c = 0; c < cs; c++) for (let q = 0; q < 4; q++) {
          const u = ui + ((q + 0.5) * dp) / 4, r = h3(c, q, g.id + v);
          st.put(o(v * (w / 2 + 0.03), u, y + (jh * c) / cs), [p.nx * -v, 0, p.nz * -v], UP, [-p.tx * v, 0, -p.tz * v], (dp / 4) * 0.98, (jh / cs) * 0.97, 0.05 + r * 0.03, mul(COL.stone, 0.88 + r * 0.2));
        }
      }
    }
    if (fr >= 1) {
      // 평거식: 긴 돌(또는 통나무) 이맛돌을 가로 얹고 위를 벽으로 채운다
      const n = Math.max(3, Math.round(dp / 0.6));
      for (let q = 0; q < n; q++) buf.box(o(0, ui + ((q + 0.5) * dp) / n, y + gh), T, UP, N, w + 0.9, 0.36, (dp / n) * 0.96, mul(stone ? COL.stoneWarm : COL.wood, 0.9 + h3(q, g.id) * 0.18));
      const outF = (yy: number) => P.outBase - ((P.outBase - P.outTop) * yy) / H - (stone ? 0.3 : 0), y1 = gh + 0.36;
      buf.quad(o(-w / 2, outF(y1), y + y1), o(w / 2, outF(y1), y + y1), o(w / 2, outF(H), y + H), o(-w / 2, outF(H), y + H), stone ? COL.mortar : COL.earth);
      buf.quad(o(-w / 2, ui, y + y1), o(w / 2, ui, y + y1), o(w / 2, P.inTop, y + H), o(-w / 2, P.inTop, y + H), stone ? COL.stoneDark : COL.earthDark);
      buf.quad(o(-w / 2, outF(H), y + H), o(w / 2, outF(H), y + H), o(w / 2, P.inTop, y + H), o(-w / 2, P.inTop, y + H), COL.earthTop);
      if (stone) {
        let yy = 0;
        courses(H).forEach((ch, c) => {
          if (yy > y1 - 0.15) for (let q = 0; q < 5; q++) { const r = h3(c, q, g.id); st.put(o(-w / 2 + ((q + 0.5) * w) / 5, P.outBase - (D.batter * yy) / H - FORT_LOOK.course.depth, y + yy), T, UP, N, (w / 5) * 0.98, ch * 0.97, FORT_LOOK.course.depth, mul(COL.stone, 0.88 + r * 0.2)); }
          yy += ch;
        });
      }
      this.merlonAt(o, w, P.outTop, y + H, D.parapet!.h, D.parapet!.thick, seg.type, buf);
    }
    const tw = k('tower');
    if (tw > 0) this.tower(o, T, N, y + H, (P.outTop + P.inTop) / 2 - 0.1, D.topW, tw, char, buf, sk);
  }
  private merlonAt(o: (v: number, u: number, y: number) => V3, w: number, uOut: number, y: number, h: number, th: number, type: FortId, buf: Buf) {
    const col = type === 'toseong' ? COL.earth : COL.stoneWarm, i = uOut - th;
    for (const [a, b] of [[-w / 2, -0.35], [0.35, w / 2]]) {
      buf.quad(o(a, uOut, y), o(b, uOut, y), o(b, uOut, y + h), o(a, uOut, y + h), col);
      buf.quad(o(a, i, y), o(b, i, y), o(b, i, y + h), o(a, i, y + h), mul(col, 0.95));
      buf.quad(o(a, uOut, y), o(a, i, y), o(a, i, y + h), o(a, uOut, y + h), mul(col, 0.9));
      buf.quad(o(b, uOut, y), o(b, i, y), o(b, i, y + h), o(b, uOut, y + h), mul(col, 0.9));
      buf.quad(o(a, uOut, y + h), o(b, uOut, y + h), o(b, i, y + h), o(a, i, y + h), COL.stoneDark);
    }
  }
  /** 문루: 앞 세 칸·옆 한 칸, 난간, 팔작에 가까운 우진각 기와지붕 */
  private tower(o: (v: number, u: number, y: number) => V3, T: V3, N: V3, y: number, uc: number, topW: number, k: number, char: boolean, buf: Buf, sk: Inst) {
    const L = FORT_LOOK.tower, hw = L.w / 2, hd = Math.min(L.d, topW - 0.15) / 2, red = char ? COL.char : COL.red, wd = char ? COL.char : COL.woodDark;
    const post = Math.min(1, k / 0.35);
    for (let q = 0; q < 4; q++) for (const d of [-1, 1]) sk.put(o(-hw + (q * L.w) / 3, uc + d * hd, y), T, UP, N, 0.24, L.post * post * 1.12, 0.24, red);
    if (k < 0.35) return;
    const yb = y + L.post;
    for (const d of [-1, 1]) this.beam(buf, o(-hw - 0.2, uc + d * hd, yb), o(hw + 0.2, uc + d * hd, yb), 0.2, char ? COL.char : COL.green, 0.26);
    for (const v of [-1, 1]) this.beam(buf, o(v * hw, uc - hd - 0.2, yb), o(v * hw, uc + hd + 0.2, yb), 0.2, char ? COL.char : COL.green, 0.26);
    if (k < 0.5) return;
    // 난간 (안쪽)
    this.beam(buf, o(-hw, uc - hd, y + 0.75), o(hw, uc - hd, y + 0.75), 0.07, wd);
    for (let q = 0; q <= 9; q++) this.beam(buf, o(-hw + (q * L.w) / 9, uc - hd, y), o(-hw + (q * L.w) / 9, uc - hd, y + 0.75), 0.05, wd);
    const e = L.eave, r = Math.min(1, (k - 0.5) / 0.5), ye = yb + 0.24, yr = ye + L.roof * r, rx = hw * 0.62;
    // 처마가 끝에서 살짝 들린다 (앙곡)
    const lift = 0.22 * r, tile = char ? COL.char : COL.tile, ridge = char ? COL.char : COL.tileRidge;
    const n = 6;
    for (const d of [-1, 1]) for (let q = 0; q < n; q++) {
      const f0 = q / n, f1 = (q + 1) / n, v0 = -1 + 2 * f0, v1 = -1 + 2 * f1;
      const E = (v: number) => o(v * (hw + e), uc + d * (hd + e), ye + lift * v * v), R = (v: number) => o(v * rx, uc, yr), M = (v: number) => { const a = E(v), b = R(v); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.14 * r, (a[2] + b[2]) / 2] as V3; };
      const kk = mul(tile, 0.93 + h3(q, d, 3) * 0.14);
      buf.quad(E(v0), E(v1), M(v1), M(v0), kk); buf.quad(M(v0), M(v1), R(v1), R(v0), mul(kk, 1.04));
      // 처마 밑
      buf.quad(E(v0), E(v1), o(v1 * hw, uc + d * hd, ye), o(v0 * hw, uc + d * hd, ye), wd);
    }
    for (const v of [-1, 1]) {
      const A = o(v * (hw + e), uc - hd - e, ye + lift), B = o(v * (hw + e), uc + hd + e, ye + lift), R = o(v * rx, uc, yr), m = o(v * (hw + e), uc, ye);
      buf.tri(A, m, R, mul(tile, 0.96)); buf.tri(m, B, R, tile);
      buf.quad(A, B, o(v * hw, uc + hd, ye), o(v * hw, uc - hd, ye), wd);
      this.beam(buf, A, R, 0.17, ridge); this.beam(buf, B, R, 0.17, ridge);
    }
    if (r > 0.9) this.beam(buf, o(-rx - 0.15, uc, yr + 0.08), o(rx + 0.15, uc, yr + 0.08), 0.26, ridge, 0.3);
  }

  // ── 시설 ──

  private parts(l: FortLine, buf: Buf, st: Inst, sk: Inst) {
    const f = this.fort, D = fortDef(l.type), P = fortProfile(D), H = D.height, stone = l.type === 'seokseong';
    for (const q of l.parts) {
      if (q.prog <= 0) continue;
      const p = f.at(l, q.s), T = this.T(p), N = this.N(p), k = q.prog;
      const o = (v: number, u: number, y: number): V3 => [p.x + p.tx * v + p.nx * u, y, p.z + p.tz * v + p.nz * u];
      const gr = (v: number, u: number) => this.terrain.heightAt(p.x + p.tx * v + p.nx * u, p.z + p.tz * v + p.nz * u);
      if (q.kind === 'stair') {
        const sp = f.stairSpan(l, q.s), n = Math.round(H / 0.26), y0 = gr(0, sp.foot), run = sp.top - sp.foot;
        for (let i = 0; i < Math.ceil(n * k); i++) {
          const yy = ((i + 1) * (p.gy + H - y0)) / n, u = sp.foot + ((i + 0.5) * run) / n;
          buf.box(o(0, u, Math.min(y0, gr(0, u)) - 0.3), T, UP, N, FORT_PARTS.stair.width, yy + 0.3 + (y0 - Math.min(y0, gr(0, u))), run / n + 0.01, mul(stone ? COL.stone : COL.stoneWarm, 0.88 + h3(i, q.s) * 0.18));
        }
      } else if (q.kind === 'mangru') {
        const M = FORT_PARTS.mangru, u = -D.baseW / 2 - M.back, y = gr(0, u), hw = M.w / 2, a = Math.min(1, k / 0.45);
        for (const v of [-1, 1]) for (const d of [-1, 1]) sk.put(o(v * hw, u + d * hw, y - 0.3), T, UP, N, 0.22, (M.h + 2.3) * a, 0.22, COL.wood);
        if (k > 0.45) {
          for (let i = 0; i < 6; i++) buf.box(o(-hw + ((i + 0.5) * M.w) / 6, u, y + M.h), T, UP, N, (M.w / 6) * 0.95, 0.1, M.w + 0.5, mul(COL.plank, 0.9 + h3(i, 1) * 0.2));
          for (const [v0, u0, v1, u1] of [[-1, -1, 1, 1], [1, -1, -1, 1]]) this.beam(buf, o(v0 * hw, u + u0 * hw, y + 0.4), o(v1 * hw * (v0 === v1 ? 1 : -1) * -1, u + u1 * hw * -1, y + M.h - 0.4), 0.1, COL.woodDark);
          for (const v of [-1, 1]) { this.beam(buf, o(v * hw, u - hw, y + M.h + 0.9), o(v * hw, u + hw, y + M.h + 0.9), 0.07, COL.woodDark); this.beam(buf, o(-hw, u + v * hw, y + M.h + 0.9), o(hw, u + v * hw, y + M.h + 0.9), 0.07, COL.woodDark); }
          for (let i = 0; i < 9; i++) this.beam(buf, o(hw + 0.12, u + 0.25, y + 0.35 + i * 0.45), o(hw + 0.12, u - 0.25, y + 0.35 + i * 0.45), 0.05, COL.woodNew);
        }
        if (k > 0.75) { const e = hw + 0.6, yr = y + M.h + 2.1, t = o(0, u, yr + 1); const c = [o(-e, u - e, yr), o(e, u - e, yr), o(e, u + e, yr), o(-e, u + e, yr)]; for (let i = 0; i < 4; i++) buf.tri(c[i], c[(i + 1) % 4], t, mul(COL.thatch, 0.92 + i * 0.05)); }
      } else {
        // 치: 성벽 밖으로 나온 네모
        const S = FORT_PARTS.chi, hw = S.w / 2, u0 = P.outTop - 0.6, u1 = P.outTop + S.d, h = H * Math.min(1, k / 0.8);
        const base = Math.min(gr(-hw, u1), gr(hw, u1), gr(0, u0), p.gy) - 0.4;
        buf.box(o(0, (u0 + u1) / 2, base), T, UP, N, S.w - (stone ? 0.7 : 0), p.gy + h - base, u1 - u0 - (stone ? 0.35 : 0), stone ? COL.mortar : COL.earth);
        buf.quad(o(-hw + 0.3, u0, p.gy + h + 0.01), o(hw - 0.3, u0, p.gy + h + 0.01), o(hw - 0.3, u1 - 0.3, p.gy + h + 0.01), o(-hw + 0.3, u1 - 0.3, p.gy + h + 0.01), COL.earthTop);
        if (stone) {
          const cs = courses(H), low = base - p.gy;
          const sides: [V3, V3, number, (a: number) => V3][] = [
            [T, N, S.w, (a) => o(a, u1 - FORT_LOOK.course.depth, 0)],
            [N, [-T[0], 0, -T[2]], u1 - u0 - 0.4, (a) => o(-hw + FORT_LOOK.course.depth, (u0 + u1) / 2 + a, 0)],
            [N, T, u1 - u0 - 0.4, (a) => o(hw - FORT_LOOK.course.depth, (u0 + u1) / 2 + a, 0)],
          ];
          sides.forEach(([X, Z, W, at], si) => {
            let y = low;
            const rows: number[] = []; for (let c = low; c < 0; c += 0.6) rows.push(0.6); rows.push(...cs);
            y = -rows.slice(0, rows.length - cs.length).reduce((a, b) => a + b, 0);
            rows.forEach((ch, c) => {
              if (y > h) return;
              const n = Math.max(3, Math.round(W / (ch * 1.7)));
              for (let q2 = 0; q2 < n; q2++) { const r = h3(c, q2, si + q.s), a = -W / 2 + ((q2 + 0.5 + (c % 2 && q2 < n - 1 ? 0.2 : 0)) * W) / n, b = at(a); st.put([b[0], p.gy + y, b[2]], X, UP, Z, (W / n) * 0.98, ch * 0.97, FORT_LOOK.course.depth, mul(r < 0.25 ? COL.stoneDark : COL.stone, 0.88 + r * 0.2)); }
              y += ch;
            });
          });
        }
        if (k > 0.85) {
          const A = D.parapet!, y = p.gy + H, col = stone ? COL.stoneWarm : COL.earth;
          for (const v of [-hw / 2 - 0.2, hw / 2 + 0.2]) buf.box(o(v, u1 - A.thick / 2, y), T, UP, N, hw - 0.4, A.h, A.thick, col);
          for (const d of [-1, 1]) for (const u of [u0 + 1.9, u1 - 1.9]) buf.box(o(d * (hw - A.thick / 2), u, y), T, UP, N, A.thick, A.h, 2.4, mul(col, 0.95));
        }
      }
    }
    for (const g of l.gates) if (g.ong != null && g.ong > 0) this.ongseong(l, g, g.ong, H, stone, buf, st);
    // 녹각: 가시 나무를 엇걸어 세운다
    if (l.nokgak != null && l.nokgak > 0) {
      const u = f.nokgakU(l), L = f.geo(l).len;
      for (let s = 0, i = 0; s < L * l.nokgak; s += 0.95, i++) {
        if (l.gates.some((g) => Math.abs(f.delta(l, g.s, s)) < g.w / 2 + 1.2)) continue;
        const p = f.at(l, s), y = this.ground(p, u);
        if (this.terrain.isWater(p.x + p.nx * u, p.z + p.nz * u)) continue;
        for (let q = 0; q < 3; q++) {
          const a = (q - 1) * 0.75 + (h3(i, q, 61) - 0.5) * 0.4, out = 0.75 + h3(i, q, 62) * 0.3;
          const Y: V3 = [p.nx * out + p.tx * a, 0.8, p.nz * out + p.tz * a], L2 = Math.hypot(...Y); Y[0] /= L2; Y[1] /= L2; Y[2] /= L2;
          sk.put(this.P(p, u - 0.4, y - 0.1), this.T(p), Y, this.N(p), 0.1, 1.5 + h3(i, q, 63) * 0.4, 0.1, mul(COL.woodNew, 0.8 + h3(i, q, 64) * 0.3));
        }
      }
    }
    // 목익: 해자 바닥 말뚝
    if (l.moat?.stakes) {
      const sp = f.moatSpan(l);
      l.segs.forEach((s, i) => {
        if (s.gate != null || f.moatOpen(l, i) < 0.6) return;
        for (let a = s.s0 + 0.5, j = 0; a < s.s1; a += 1, j++) for (const du of [-0.8, 0.4]) {
          const p = f.at(l, a), u = sp.c + du + (h3(j, i, 71) - 0.5) * 0.3, y = this.ground(p, u);
          sk.put(this.P(p, u, y - 0.1), this.T(p), UP, this.N(p), 0.1, 0.75 + h3(j, i, 72) * 0.2, 0.1, mul(COL.wood, 0.8 + h3(j, i, 73) * 0.3));
        }
      });
    }
  }

  /** 옹성: 성문 앞을 감싼 반원 벽 (한쪽이 트였다) */
  private ongseong(l: FortLine, g: FortGate, k: number, H0: number, stone: boolean, buf: Buf, st: Inst) {
    const pts = this.fort.ongLine(l, g), c = this.fort.at(l, g.s), H = H0 * 0.92, h = H * Math.min(1, k / 0.8), th = 1.1;
    const P = fortProfile(fortDef(l.type)), cx = c.x + c.nx * (P.outTop - 0.5), cz = c.z + c.nz * (P.outTop - 0.5);
    const N = pts.map(([x, z]) => { const d = Math.hypot(x - cx, z - cz) || 1; return [(x - cx) / d, (z - cz) / d] as P2; });
    const gy = c.gy, cs = courses(H);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]], [na, nb] = [N[i], N[i + 1]];
      const v = (p: P2, n: P2, d: number, y: number): V3 => [p[0] + n[0] * d, y, p[1] + n[1] * d];
      const low = Math.min(this.terrain.heightAt(a[0], a[1]), this.terrain.heightAt(b[0], b[1]), gy) - 0.4, inset = stone ? 0.25 : 0;
      for (const d of [th - inset, -th + inset]) buf.quad(v(a, na, d, low), v(b, nb, d, low), v(b, nb, d * 0.92, gy + h), v(a, na, d * 0.92, gy + h), stone ? COL.mortar : COL.earth);
      buf.quad(v(a, na, th, gy + h), v(b, nb, th, gy + h), v(b, nb, -th, gy + h), v(a, na, -th, gy + h), COL.earthTop);
      if (i === 0) buf.quad(v(a, na, th, low), v(a, na, -th, low), v(a, na, -th, gy + h), v(a, na, th, gy + h), stone ? COL.stoneDark : COL.earthDark);
      if (i === pts.length - 2) buf.quad(v(b, nb, th, low), v(b, nb, -th, low), v(b, nb, -th, gy + h), v(b, nb, th, gy + h), stone ? COL.stoneDark : COL.earthDark);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), T: V3 = [(b[0] - a[0]) / L, 0, (b[1] - a[1]) / L], n: V3 = [(na[0] + nb[0]) / 2, 0, (na[1] + nb[1]) / 2];
      const m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (stone) for (const sd of [1, -1]) {
        let y = low - gy;
        const rows = [Math.max(0.01, -y), ...cs];
        rows.forEach((ch, r) => {
          if (y > h) return;
          const q = 2;
          for (let e = 0; e < q; e++) { const rr = h3(r, e + i * 3, sd + g.id), t = (e + 0.5) / q - 0.5, d = sd * (th - FORT_LOOK.course.depth * 0.6); st.put([m[0] + T[0] * t * L + n[0] * d, gy + y, m[1] + T[2] * t * L + n[2] * d], T, UP, [n[0] * sd, 0, n[2] * sd], (L / q) * 1.02, ch * 0.97, FORT_LOOK.course.depth * 0.6, mul(rr < 0.25 ? COL.stoneDark : COL.stone, 0.88 + rr * 0.2)); }
          y += ch;
        });
      }
      if (k > 0.85 && i % 2 === 0) buf.box([m[0] + n[0] * (th - 0.25), gy + H, m[1] + n[2] * (th - 0.25)], T, UP, n, L * 0.92, 0.85, 0.45, stone ? COL.stoneWarm : COL.earth);
    }
  }

  // ── 문짝 · 해자 다리 ──

  private frameDoors(dt: number) {
    const seen = new Set<number>();
    for (const l of this.fort.lines) for (const g of l.gates) {
      const type = this.fort.typeAt(l, g.s), D = fortDef(type);
      if (g.stage < 3 && !(g.stage === 2 && g.work > 0.3)) continue;
      if (g.hp !== 0) {
        seen.add(g.id);
        let d = this.doors.get(g.id);
        const key = `${type}${g.charred || g.burn ? 'c' : ''}`;
        if (d && d.group.userData.key !== key) { this.group.remove(d.group); d = undefined; }
        if (!d) { d = this.makeDoor(D.topW > 0 ? D.height * FORT_LOOK.gateH : D.height * 0.95, g.w, !!g.charred || !!g.burn); d.group.userData.key = key; d.k = g.open ? 1 : 0; this.doors.set(g.id, d); this.group.add(d.group); }
        const p = this.fort.at(l, g.s), u = this.fort.doorU(l, g.s);
        d.group.position.set(p.x + p.nx * u, p.gy, p.z + p.nz * u);
        d.group.rotation.y = Math.atan2(p.nx, p.nz);
        d.k += Math.max(-dt / 1.1, Math.min(dt / 1.1, (g.open ? 1 : 0) - d.k));
        const e = d.k * d.k * (3 - 2 * d.k), hit = this.shake.get(g.id) ?? 0;
        // 안쪽(−n)으로 열린다
        d.l.rotation.y = e * 1.45 + hit * 0.05; d.r.rotation.y = -e * 1.45 - hit * 0.05;
        if (hit > 0) this.shake.set(g.id, Math.max(0, hit - dt * 3));
      }
      // 해자 다리
      if (l.moat && l.moat.prog > 0.02) {
        const i = l.segs.findIndex((s) => s.gate === g.id);
        const on = g.open && this.fort.moatOpen(l, i) > 0.1;
        let b = this.bridges.get(g.id);
        if (on && !b) { b = this.makeBridge(g.w, FORT_PARTS.moat.width + 1.6); this.bridges.set(g.id, b); this.group.add(b); }
        if (b) {
          b.visible = on;
          const p = this.fort.at(l, g.s), sp = this.fort.moatSpan(l);
          b.position.set(p.x + p.nx * sp.c, this.fort.bankY(l, g), p.z + p.nz * sp.c); b.rotation.y = Math.atan2(p.nx, p.nz);
        }
      }
    }
    for (const [id, d] of this.doors) if (!seen.has(id)) { this.group.remove(d.group); this.doors.delete(id); }
    if (this.bridges.size) { const ids = new Set(this.fort.lines.flatMap((l) => (l.moat ? l.gates.map((g) => g.id) : []))); for (const [id, b] of this.bridges) if (!ids.has(id)) { this.group.remove(b); b.geometry.dispose(); this.bridges.delete(id); } }
  }
  private shake = new Map<number, number>();
  /** 성문이 맞아 흔들림 */
  hitGate(id: number) { this.shake.set(id, 1); }

  private makeDoor(h: number, w: number, char: boolean): DoorVis {
    const group = new THREE.Group();
    const leaf = (sg: number) => {
      const b = new Buf(), lw = w / 2 - 0.04, n = 5, X: V3 = [1, 0, 0], Z: V3 = [0, 0, 1];
      for (let i = 0; i < n; i++) b.box([sg * ((i + 0.5) * lw) / n, 0.05, 0], X, UP, Z, (lw / n) * 0.97, h - 0.1, 0.12, char ? mul(COL.char, 1 + i * 0.2) : mul(COL.plank, 0.88 + h3(i, sg) * 0.2));
      for (const y of [0.18, 0.5, 0.82]) b.box([sg * lw / 2, h * y, 0.075], X, UP, Z, lw * 0.98, 0.14, 0.05, char ? COL.char : COL.woodDark);
      // 쇠 장석
      for (const y of [0.18, 0.5, 0.82]) for (let i = 0; i < 3; i++) b.box([sg * lw * (0.2 + i * 0.3), h * y + 0.03, 0.11], X, UP, Z, 0.07, 0.07, 0.03, mul(COL.char, 2));
      const m = b.mesh(this.mat)!;
      m.position.x = -sg * lw - sg * 0.02;
      group.add(m);
      return m;
    };
    const l = leaf(1), r = leaf(-1);
    // 경첩은 바깥 끝: l은 왼쪽(−x)에서 오른쪽으로 뻗는다
    return { group, l, r, k: 0 };
  }
  private makeBridge(w: number, len: number) {
    const b = new Buf(), X: V3 = [1, 0, 0], Z: V3 = [0, 0, 1];
    for (const v of [-0.4, 0, 0.4]) b.box([v * w, -0.16, 0], X, UP, Z, 0.24, 0.2, len, COL.woodDark);
    const n = Math.round(len / 0.32);
    for (let i = 0; i < n; i++) b.box([0, 0.04, -len / 2 + ((i + 0.5) * len) / n], X, UP, Z, w + 0.5, 0.08, (len / n) * 0.92, mul(COL.plank, 0.88 + h3(i, 5) * 0.2));
    const m = b.mesh(this.mat)!;
    m.frustumCulled = false;
    return m;
  }

  // ── 들어 올리는 장치 ──

  private frameLift(dt: number) {
    const lv = this.liftLevel(), site = lv ? this.fort.sites.find((s) => s.at === 'seg' && s.type === 'seokseong' && (s.stage === 'face' || s.stage === 'parapet')) : undefined;
    if (!site) { if (this.lift) this.lift.visible = false; return; }
    if (!this.lift || this.lift.userData.lv !== lv) { if (this.lift) this.group.remove(this.lift); this.lift = this.makeLift(lv); this.lift.userData.lv = lv; this.group.add(this.lift); }
    const g = this.lift, D = fortDef('seokseong'), u = D.baseW / 2 + 1.3, p = this.fort.at(site.line, (site.s0 + site.s1) / 2);
    g.visible = true;
    const x = p.x + p.nx * u, z = p.z + p.nz * u;
    g.position.set(x, this.terrain.heightAt(x, z), z);
    g.rotation.y = Math.atan2(p.nx, p.nz);
    this.liftT = (this.liftT + dt / 7) % 1;
    const t = this.liftT, k = t < 0.6 ? t / 0.6 : t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
    const load = g.getObjectByName('load')!, rope = g.getObjectByName('rope')!;
    const top = g.userData.top as number, goal = Math.max(1, D.height * (site.stage === 'face' ? site.frac : 1)), y = 0.2 + goal * k;
    load.position.y = y; load.children[0].visible = t < 0.75;
    rope.position.y = (top + y + 0.6) / 2; rope.scale.y = Math.max(0.05, top - y - 0.6);
  }
  /** 녹로(1)·거중기(2) 모형 (성벽과 다리 공사가 함께 쓴다) */
  makeLift(lv: number) {
    const g = new THREE.Group(), b = new Buf(), top = 7.4, X: V3 = [1, 0, 0], Z: V3 = [0, 0, 1];
    if (lv >= 2) {
      // 거중기: 네 다리 틀 + 위·아래 도르래 여덟 + 양옆 물레(소거)
      for (const v of [-1.5, 1.5]) for (const u of [-0.9, 0.9]) this.beam(b, [v * 1.15, 0, u * 1.2], [v * 0.85, top, u * 0.5], 0.2, COL.wood);
      for (const u of [-0.45, 0.45]) this.beam(b, [-1.6, top, u], [1.6, top, u], 0.24, COL.woodDark);
      this.beam(b, [-1.7, 1.1, 0], [1.7, 1.1, 0], 0.16, COL.woodDark);
      for (const v of [-1.75, 1.75]) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; this.beam(b, [v, 1.1, 0], [v, 1.1 + Math.sin(a) * 0.65, Math.cos(a) * 0.65], 0.07, COL.woodNew); }
      for (let i = 0; i < 4; i++) b.box([-0.6 + i * 0.4, top - 0.42, 0], X, UP, Z, 0.12, 0.3, 0.3, COL.char);
    } else {
      // 녹로: 긴 장대 둘 + 꼭대기 도르래 + 밑 물레
      for (const v of [-0.7, 0.7]) this.beam(b, [v, 0, 0.9], [v * 0.8, top, -0.5], 0.18, COL.wood);
      for (const y of [1.2, 3, 5]) this.beam(b, [-0.72, y, 0.9 - (y / top) * 1.4], [0.72, y, 0.9 - (y / top) * 1.4], 0.09, COL.woodDark);
      this.beam(b, [-0.75, top, -0.5], [0.75, top, -0.5], 0.16, COL.woodDark);
      this.beam(b, [-0.9, 0.9, 1.3], [0.9, 0.9, 1.3], 0.2, COL.woodNew);
      for (const v of [-0.9, 0.9]) this.beam(b, [v, 0, 1.3], [v, 1, 1.3], 0.13, COL.wood);
      this.beam(b, [0, 0.9, 1.3], [0, top, -0.5], 0.03, COL.rope);
    }
    const m = b.mesh(this.mat)!; m.frustumCulled = false; g.add(m);
    const zz = lv >= 2 ? 0 : -0.5;
    const rope = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1, 0.04), new THREE.MeshLambertMaterial({ color: C.rope })); rope.name = 'rope'; rope.position.z = zz; g.add(rope);
    const load = new THREE.Group(); load.name = 'load'; load.position.z = zz;
    const s = new Buf(); s.box([0, 0, 0], X, UP, Z, 0.9, 0.5, 0.55, COL.stone); s.box([0, 0.05, 0], X, UP, Z, 0.94, 0.06, 0.6, COL.rope); load.add(s.mesh(this.mat)!); load.children[0].frustumCulled = false;
    g.add(load);
    g.userData.top = top - 0.3;
    return g;
  }

  // ── 미리보기 · 고름 ──

  /** 놓기 미리보기: 성벽 높이의 띠 (지을 수 없는 구간은 빨강) + 성문·치 자리 */
  showPlan(plan: FortPlan | null, type: FortId) {
    if (!plan || plan.pts.length < 2) { this.preview.visible = false; return; }
    const D = fortDef(type), P = fortProfile(D), g: FortGeo = this.fort.makeGeo(plan.pts, plan.closed), b = new Buf();
    const ok: V3 = lin(0x8fbf7a), bad: V3 = lin(0xd04a38), gate: V3 = lin(0xf3d98a), chi: V3 = lin(0x9fc6d8);
    const H = D.height;
    for (let i = 0; i + 1 < plan.pts.length; i++) {
      const a = this.fort.pointOf(g, i * g.step), c = this.fort.pointOf(g, (i + 1) * g.step - 1e-4);
      const isGate = plan.gates.some((s) => Math.abs(s - (i + 0.5) * g.step) < FORT_RULES.gateWidth / 2);
      const isChi = plan.chis.some((s) => Math.abs(s - (i + 0.5) * g.step) < FORT_PARTS.chi.w / 2);
      const k = plan.bad[i] || plan.bad[i + 1] ? bad : isGate ? gate : ok, h = isGate ? H + 2.2 : H;
      const y = (p: WallPoint, u: number) => this.ground(p, u) + 0.05;
      b.quad(this.P(a, P.outBase, y(a, P.outBase)), this.P(c, P.outBase, y(c, P.outBase)), this.P(c, P.outTop, c.gy + h), this.P(a, P.outTop, a.gy + h), mul(k, 0.85));
      b.quad(this.P(a, P.outTop, a.gy + h), this.P(c, P.outTop, c.gy + h), this.P(c, P.inTop, c.gy + h), this.P(a, P.inTop, a.gy + h), k);
      b.quad(this.P(a, P.inBase, y(a, P.inBase)), this.P(c, P.inBase, y(c, P.inBase)), this.P(c, P.inTop, c.gy + h), this.P(a, P.inTop, a.gy + h), mul(k, 0.7));
      if (isChi) { const u = P.outTop + FORT_PARTS.chi.d; b.quad(this.P(a, P.outTop, a.gy + H), this.P(c, P.outTop, c.gy + H), this.P(c, u, c.gy + H), this.P(a, u, a.gy + H), chi); b.quad(this.P(a, u, y(a, u)), this.P(c, u, y(c, u)), this.P(c, u, c.gy + H), this.P(a, u, a.gy + H), mul(chi, 0.8)); }
    }
    this.preview.geometry.dispose();
    const m = b.mesh(this.mat);
    if (m) this.preview.geometry = m.geometry;
    this.preview.visible = !!m;
  }
  hidePlan() { this.preview.visible = false; }

  /** 고른 성벽 둘레 금 */
  select(id: number | null) {
    this.sel = id;
    const l = id != null ? this.fort.line(id) : undefined;
    if (!l) { this.ring.visible = false; return; }
    const g = this.fort.geo(l), v: number[] = [], D = fortDef(l.type);
    for (const u of [D.baseW / 2 + 0.4, -D.baseW / 2 - 0.4]) for (let i = 0; i + 1 < g.pts.length; i++) { const a = this.fort.pointOf(g, i * g.step), b = this.fort.pointOf(g, (i + 1) * g.step - 1e-4); v.push(...this.P(a, u, this.ground(a, u) + 0.12), ...this.P(b, u, this.ground(b, u) + 0.12)); }
    this.ring.geometry.dispose(); this.ring.geometry = new THREE.BufferGeometry();
    this.ring.geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    this.ring.visible = true;
  }
  get selected() { return this.sel; }
}
