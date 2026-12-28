import * as THREE from 'three';
import { FAR_SHAPE } from '../../data/renderLod';
import type { HanokModel } from './types';
import { offsetPolygon } from '../../entities/BuildingLayout';
import { RoofSet } from './roof';

/**
 * 먼 건물 모양 만들기.
 *  · visibleOnly: 밖에서 정말 보이는 세모만 남긴다 (여러 쪽에서 작은 그림으로 그려 보고, 이긴 점이 많은 차례로 예산까지)
 *  · veryFar: 지붕·벽·기단만 새로 짠 아주 먼 모양. 벽 칸 색은 실제 모양을 옆에서 그려 본 그림에서 가운뎃값으로 얻는다
 */

/** 그리기 하나에 들어갈 세모 묶음 (면마다 정점 셋, 색은 정점색) */
export interface Tris { pos: Float32Array; col: Float32Array }

const R = FAR_SHAPE.res;
const zbuf = new Float32Array(R * R), ibuf = new Int32Array(R * R);

interface View { rx: number; rz: number; ux: number; uy: number; uz: number; dx: number; dy: number; dz: number }
/** 방위 a, 높이각 e에서 바라보는 평행 투영 (d = 보는 쪽으로 나오는 방향) */
function viewOf(a: number, e: number): View {
  const ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e);
  return { rx: ca, rz: -sa, ux: -sa * se, uy: ce, uz: -ca * se, dx: sa * ce, dy: se, dz: ca * ce };
}

/** pos의 세모들을 그 쪽에서 그린다 → zbuf·ibuf (가장 앞 세모 번호, 없으면 -1). [왼쪽, 아래, 칸 크기]를 돌려준다 */
function draw(pos: Float32Array, v: View, box: THREE.Box3): [number, number, number] {
  zbuf.fill(-Infinity); ibuf.fill(-1);
  let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (let k = 0; k < 8; k++) {
    const x = k & 1 ? box.max.x : box.min.x, y = k & 2 ? box.max.y : box.min.y, z = k & 4 ? box.max.z : box.min.z;
    const u = x * v.rx + z * v.rz, w = x * v.ux + y * v.uy + z * v.uz;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
  }
  const px = Math.max(u1 - u0, w1 - w0) / (R - 2), k = 1 / px;
  u0 -= px; w0 -= px;
  for (let i = 0, t = 0; i < pos.length; i += 9, t++) {
    const x0 = pos[i], y0 = pos[i + 1], z0 = pos[i + 2], x1 = pos[i + 3], y1 = pos[i + 4], z1 = pos[i + 5], x2 = pos[i + 6], y2 = pos[i + 7], z2 = pos[i + 8];
    const au = (x0 * v.rx + z0 * v.rz - u0) * k, aw = (x0 * v.ux + y0 * v.uy + z0 * v.uz - w0) * k, ad = x0 * v.dx + y0 * v.dy + z0 * v.dz;
    const bu = (x1 * v.rx + z1 * v.rz - u0) * k, bw = (x1 * v.ux + y1 * v.uy + z1 * v.uz - w0) * k, bd = x1 * v.dx + y1 * v.dy + z1 * v.dz;
    const cu = (x2 * v.rx + z2 * v.rz - u0) * k, cw = (x2 * v.ux + y2 * v.uy + z2 * v.uz - w0) * k, cd = x2 * v.dx + y2 * v.dy + z2 * v.dz;
    const A = (bu - au) * (cw - aw) - (cu - au) * (bw - aw);
    if (Math.abs(A) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil(Math.min(au, bu, cu) - 0.5)), i1 = Math.min(R - 1, Math.floor(Math.max(au, bu, cu) - 0.5));
    const j0 = Math.max(0, Math.ceil(Math.min(aw, bw, cw) - 0.5)), j1 = Math.min(R - 1, Math.floor(Math.max(aw, bw, cw) - 0.5));
    for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
      const pu = q + 0.5, pw = j + 0.5;
      const l1 = ((pu - au) * (cw - aw) - (cu - au) * (pw - aw)) / A, l2 = ((bu - au) * (pw - aw) - (pu - au) * (bw - aw)) / A;
      if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
      const d = ad + (bd - ad) * l1 + (cd - ad) * l2, o = j * R + q;
      if (d > zbuf[o]) { zbuf[o] = d; ibuf[o] = t; }
    }
  }
  return [u0, w0, px];
}

const boxOf = (pos: Float32Array) => {
  const b = new THREE.Box3();
  for (let i = 0; i < pos.length; i += 3) {
    b.min.x = Math.min(b.min.x, pos[i]); b.max.x = Math.max(b.max.x, pos[i]);
    b.min.y = Math.min(b.min.y, pos[i + 1]); b.max.y = Math.max(b.max.y, pos[i + 1]);
    b.min.z = Math.min(b.min.z, pos[i + 2]); b.max.z = Math.max(b.max.z, pos[i + 2]);
  }
  return b;
};

/** 밖에서 보이는 세모 번호 (원래 차례). 땅 밑(y < 0)과 바닥 쪽은 어느 쪽에서도 보이지 않아 저절로 빠진다 */
export function* visibleOnly(pos: Float32Array, max: number): Generator<void, Uint32Array> {
  const n = pos.length / 9, win = new Uint32Array(n), box = boxOf(pos);
  const S = FAR_SHAPE;
  for (const [e, count, turn] of S.views) for (let i = 0; i < count; i++) {
    draw(pos, viewOf(((i + turn) / count) * Math.PI * 2, e), box);
    for (let o = 0; o < ibuf.length; o++) if (ibuf[o] >= 0) win[ibuf[o]]++;
    yield;
  }
  let keep = Array.from({ length: n }, (_, i) => i).filter((i) => win[i] >= S.minWin);
  if (keep.length > max) keep = keep.sort((a, b) => win[b] - win[a] || a - b).slice(0, max);
  return Uint32Array.from(keep.sort((a, b) => a - b));
}

/** 세모 모으기 */
class Pen {
  pos: number[] = []; col: number[] = []; uv: number[] = [];
  tri(a: number[], b: number[], c: number[], k: number[]) { this.pos.push(...a, ...b, ...c); this.col.push(...k, ...k, ...k); }
  quad(a: number[], b: number[], c: number[], d: number[], k: number[]) { this.tri(a, b, c, k); this.tri(a, c, d, k); }
}

/** 만들기를 여러 장에 나눠 하도록 중간중간 쉰다 (yield) — zbuf·ibuf는 함께 쓰므로 쉬기 전에 다 읽는다. */
/** 아주 먼 모양: 몸(정점색)과 기와 지붕(기와 줄 무늬 uv). near = 간단한 모양의 세모 */
export function* veryFar(model: HanokModel, near: Tris, roofs: { straw: boolean; color: number[]; uv: [number, number] }): Generator<void, { body: Tris; tile: (Tris & { uv: Float32Array }) | null }> {
  const S = FAR_SHAPE, body = new Pen(), L = model.layout, box = boxOf(near.pos), n = near.pos.length / 9;
  const mean = (test: (t: number) => boolean, fallback: number[]) => {
    const s = [0, 0, 0]; let w = 0;
    for (let t = 0; t < n; t++) {
      if (!test(t)) continue;
      const p = near.pos, i = t * 9;
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const a = Math.sqrt((ay * bz - az * by) ** 2 + (az * bx - ax * bz) ** 2 + (ax * by - ay * bx) ** 2);
      for (let k = 0; k < 3; k++) s[k] += near.col[i + k] * a;
      w += a;
    }
    return w ? s.map((q) => q / w) : fallback;
  };
  const midY = (t: number) => (near.pos[t * 9 + 1] + near.pos[t * 9 + 4] + near.pos[t * 9 + 7]) / 3;
  if (!model.roofs?.length || !L.outline?.length) return { body: yield* chunks(near, S.max), tile: null };

  // 지붕: 같은 지붕 면을 몇 켜로만 나눠 덮는다 (처마 곡선·귀 들림·용마루 높이는 그대로)
  const set = new RoofSet(model.roofs), Ye = Math.min(...model.roofs.map((r) => r.Ye)), H = Math.max(...model.roofs.map((r) => r.H));
  const tile = new Pen(), rows = roofs.straw ? S.strawRows : S.tileRows;
  const top = roofs.straw ? S.strawTop : S.tileTop;
  for (let c = 0; c < rows; c++) {
    const y0 = Ye + ((H - Ye) * c) / rows, y1 = Ye + ((H - Ye) * (c + 1)) / rows;
    const g = set.band({ y0, y1, bottom: 0, topLow: top, topHigh: top, coverTop: true, coverBottom: false, uvScale: roofs.straw ? undefined : roofs.uv });
    const p = g.attributes.position, uv = g.attributes.uv, pen = roofs.straw ? body : tile;
    // 초가는 켜마다 밝기가 번갈아 이엉 줄이 읽힌다
    const k = roofs.color.map((q) => q * (roofs.straw ? S.strawTint[c % 2] : S.tileTint));
    for (let i = 0; i < p.count; i += 3) {
      const q = [0, 1, 2].map((j) => [p.getX(i + j), p.getY(i + j), p.getZ(i + j)]);
      // 켜 사이의 옆면은 속에 묻힌다: 처마 끝(맨 아래 켜의 바깥 옆면)과 윗면만
      const flat = upOf(q[0], q[1], q[2]);
      if (Math.abs(flat) < 0.12 && !(c === 0 && q.some((v) => v[1] < Ye + 0.05 + top) && q.every((v) => v[1] < Ye + (y1 - Ye) * 0.5 + top))) continue;
      pen.tri(q[0], q[1], q[2], k);
      if (!roofs.straw) for (let j = 0; j < 3; j++) pen.uv.push(uv ? uv.getX(i + j) : 0, uv ? uv.getY(i + j) : 0);
    }
    g.dispose();
    yield;
  }
  // 용마루 (기와집: 회칠한 켜 · 초가: 용마름)
  const ridge = mean((t) => midY(t) > H + top + 0.12, roofs.straw ? [0.4, 0.32, 0.2] : [0.5, 0.5, 0.48]);
  for (const r of model.roofs) {
    if (r.H < H - 0.4 && r.rx < 0.4) continue;
    const y = r.warp(r.H) + r.curveOffset(r.H) + top, w = roofs.straw ? 0.42 : 0.2, h = roofs.straw ? 0.24 : S.ridgeH;
    const P = (x: number, yy: number, z: number) => { const q = r.toWorld(new THREE.Vector3(x, yy, z)); return [q.x, q.y, q.z]; };
    const a = -r.rxE[0] - 0.05, b = r.rxE[1] + 0.05, lo = y - 0.12, hi = y + h;
    body.quad(P(a, lo, w), P(b, lo, w), P(b, hi, w * 0.6), P(a, hi, w * 0.6), ridge);
    body.quad(P(b, lo, -w), P(a, lo, -w), P(a, hi, -w * 0.6), P(b, hi, -w * 0.6), ridge);
    body.quad(P(a, hi, w * 0.6), P(b, hi, w * 0.6), P(b, hi, -w * 0.6), P(a, hi, -w * 0.6), ridge);
    for (const x of [a, b]) body.quad(P(x, lo, -w), P(x, lo, w), P(x, hi, w * 0.6), P(x, hi, -w * 0.6), ridge);
    yield;
    // 합각·박공
    const wall = r.gables.length ? mean((t) => midY(t) > Ye + 0.4 && Math.abs(up(near.pos, t)) < 0.2, ridge) : ridge;
    for (const g of r.gables) if (g.length === 3) {
      const q = g.map((v) => { const u = r.cover(v, top * 0.5); return [u.x, u.y, u.z]; });
      body.tri(q[0], q[1], q[2], wall);
    }
  }

  // 위에서 내려다본 그림: 기단 윗면 색과 둘레 흙바닥
  const ground = { step: [0.45, 0.42, 0.36], n: 0 };
  {
    const [u0, w0, px] = draw(near.pos, viewOf(0, Math.PI / 2), box), hi = model.floorY ?? 0, xs: number[] = [], zs: number[] = [], s = [0, 0, 0], g = [0, 0, 0];
    for (let j = 0; j < R; j++) for (let q = 0; q < R; q++) {
      const o = j * R + q, t = ibuf[o], y = zbuf[o];
      if (t < 0 || y > hi + 0.12) continue;
      if (y > hi * 0.6 && hi > 0.05) { ground.n++; for (let k = 0; k < 3; k++) s[k] += near.col[t * 9 + k]; continue; }
      xs.push(u0 + (q + 0.5) * px); zs.push(-(w0 + (j + 0.5) * px));
      for (let k = 0; k < 3; k++) g[k] += near.col[t * 9 + k];
    }
    if (ground.n) ground.step = s.map((q) => (q / ground.n) * S.stoneTint);
    if (xs.length * px * px > S.yard) {
      xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
      const at = (l: number[], f: number) => l[Math.min(l.length - 1, Math.floor(l.length * f))], x0 = at(xs, 0.05), x1 = at(xs, 0.95), z0 = at(zs, 0.05), z1 = at(zs, 0.95), y = 0.07;
      // 기단 모양을 그만큼 넓혀 깐다 (ㄱ자집은 ㄱ자로)
      const f = L.foundation, fx = f.map((q) => q[0]), fz = f.map((q) => q[1]);
      const m = Math.min(S.yardMax, (Math.min(...fx) - x0 + x1 - Math.max(...fx) + Math.min(...fz) - z0 + z1 - Math.max(...fz)) / 4), k = g.map((q) => q / xs.length);
      if (m > 0.15) {
        const o = offsetPolygon(f, () => m);
        for (const t of THREE.ShapeUtils.triangulateShape(o.map((q) => new THREE.Vector2(q[0], q[1])), [])) body.tri([o[t[0]][0], y, o[t[0]][1]], [o[t[2]][0], y, o[t[2]][1]], [o[t[1]][0], y, o[t[1]][1]], k);
      }
    }
  }

  yield;

  // 벽과 기단: 몸채 외곽선 변마다 옆에서 그려 보고, 칸마다 가운뎃값 색으로 네모 하나. 거의 빈 칸(기둥만)은 만들지 않는다
  const fH = model.floorY ?? 0, yTop = Ye + 0.12;
  const cells = function* (poly: [number, number][], y0: number, y1: number, rowsN: number, solid: boolean): Generator<void, void> {
    let len = 0, area = 0;
    poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; len += Math.sqrt((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2); area += p[0] * q[1] - q[0] * p[1]; });
    const wide = Math.max(S.bay, (len * rowsN * 2) / S.wallTris);
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.sqrt(dx * dx + dz * dz);
      if (l < 0.2) continue;
      const sg = area > 0 ? 1 : -1, nx = (dz / l) * sg, nz = (-dx / l) * sg;
      const v = viewOf(Math.atan2(nx, nz), 0), [u0, w0, px] = draw(near.pos, v, box), face = p[0] * v.dx + p[1] * v.dz;
      const m = solid ? 1 : Math.max(1, Math.round(l / wide));
      for (let c = 0; c < m; c++) for (let r = 0; r < rowsN; r++) {
        const x0 = p[0] + (dx * c) / m, z0 = p[1] + (dz * c) / m, x1 = p[0] + (dx * (c + 1)) / m, z1 = p[1] + (dz * (c + 1)) / m;
        const ya = y0 + ((y1 - y0) * r) / rowsN, yb = y0 + ((y1 - y0) * (r + 1)) / rowsN;
        const ua = x0 * v.rx + z0 * v.rz, ub = x1 * v.rx + z1 * v.rz, s = [0, 0, 0];
        let hit = 0, any = 0, all = 0;
        const ia = Math.floor((Math.min(ua, ub) - u0) / px), ib = Math.ceil((Math.max(ua, ub) - u0) / px), ja = Math.floor((ya - w0) / px), jb = Math.ceil((yb - w0) / px);
        for (let j = Math.max(0, ja); j < Math.min(R, jb); j++) for (let k = Math.max(0, ia); k < Math.min(R, ib); k++) {
          all++;
          const t = ibuf[j * R + k];
          // 벽면 가까이 있는 것만 (마당 물건·뒤쪽 벽은 아니다)
          if (t < 0 || zbuf[j * R + k] > face + S.depth) continue;
          any++;
          if (zbuf[j * R + k] < face - S.depth) continue;
          for (let q3 = 0; q3 < 3; q3++) s[q3] += near.col[t * 9 + q3];
          hit++;
        }
        // 트인 칸(기둥만)은 속이 어둑하게 비친다
        if (!solid && any < all * S.fill) continue;
        const dim = solid ? 1 : S.open + (1 - S.open) * Math.min(1, hit / Math.max(1, any)), k = hit ? s.map((q3) => (q3 / hit) * dim * (solid ? S.stoneTint : 1)) : [0.1, 0.08, 0.06];
        body.quad([x0, ya, z0], [x1, ya, z1], [x1, yb, z1], [x0, yb, z0], k);
      }
      yield;
    }
  };
  yield* cells(L.outline as [number, number][], fH, yTop, S.wallRows, false);
  if (fH > 0.05) {
    const f = L.foundation as [number, number][];
    yield* cells(f, 0, fH, 1, true);
    const k = ground.step;
    const tri = THREE.ShapeUtils.triangulateShape(f.map((p) => new THREE.Vector2(p[0], p[1])), []);
    for (const [a, b, c] of tri) body.tri([f[a][0], fH, f[a][1]], [f[c][0], fH, f[c][1]], [f[b][0], fH, f[b][1]], k);
  }
  const f32 = (a: number[]) => new Float32Array(a);
  return { body: { pos: f32(body.pos), col: f32(body.col) }, tile: tile.pos.length ? { pos: f32(tile.pos), col: f32(tile.col), uv: f32(tile.uv) } : null };
}

/** 세모 면의 위쪽 정도 (-1~1) */
function upOf(a: number[], b: number[], c: number[]): number {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z);
  return l > 1e-9 ? y / l : 0;
}
const up = (p: Float32Array, t: number) => { const i = t * 9; return upOf([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]]); };

/** 지붕 뼈대가 없는 것(우물·마당·광산·부속): 가장 잘 보이는 세모부터 예산까지 */
function* chunks(near: Tris, max: number): Generator<void, Tris> {
  const keep = yield* visibleOnly(near.pos, max), pos = new Float32Array(keep.length * 9), col = new Float32Array(keep.length * 9);
  keep.forEach((t, i) => { pos.set(near.pos.subarray(t * 9, t * 9 + 9), i * 9); col.set(near.col.subarray(t * 9, t * 9 + 9), i * 9); });
  return { pos, col };
}
