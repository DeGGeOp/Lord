import * as THREE from 'three';
import { JOINT_CHECK } from '../../data/wallJoint';
import { bakedMaterial, latticeMaterial, partMaterial } from './materials';
import type { BayFill, HanokModel, JointRole, PartSpec } from './types';

/**
 * 부재 맞물림 검사 — 다 지은 건물의 부재 좌표만 보고 센다 (생성기 계산을 믿지 않는다).
 * 모든 항목이 0이어야 한다.
 */
export interface JointReport {
  bays: number;
  /** 칸 구멍 안에 채워지지 않은 틈 (5mm 초과) */
  gap: number;
  /** 구멍이 기둥 옆면·하방 윗면·창방 밑면과 맞지 않는 칸 */
  hole: number;
  /** 채움·창호가 구멍 밖으로 나간 부재 */
  out: number;
  /** 한 칸의 채움이 하나가 아닌 칸 */
  multi: number;
  /** 서로 통과하는 부재 쌍 (5mm 초과) */
  overlap: number;
  /** 같은 평면에 겹친 면 */
  plane: number;
  /** 기둥 앞면보다 튀어나온 부재 (자물쇠·띠쇠 제외) */
  proud: number;
  /** 한쪽 면만 그리는 벽 재질 */
  single: number;
  where: string[];
}

interface B { p: PartSpec; c: number[]; h: number[]; bay?: string; role?: JointRole; box: boolean }

const FLOOR = new Set(['jangpan', 'ondol', 'earth', 'floor', 'floorFrame', 'clay']);

function bounds(p: PartSpec): B {
  const e = p.matrix.elements, flat = p.geom === 'panel';
  const h = [0, 1, 2].map((a) => (Math.abs(e[a]) + Math.abs(e[4 + a]) + (flat ? 0 : Math.abs(e[8 + a]))) / 2);
  // 축에 나란한가 (기울거나 돌아간 상자는 겹침 계산에서 뺀다)
  const axis = [0, 1, 2].every((c) => [0, 1, 2].filter((a) => Math.abs(e[c * 4 + a]) > 1e-4 * Math.hypot(e[c * 4], e[c * 4 + 1], e[c * 4 + 2])).length === 1);
  return { p, c: [e[12], e[13], e[14]], h, bay: p.joint?.bay, role: p.joint?.role, box: (p.geom === 'box' || flat) && axis };
}

export function jointCheck(m: HanokModel): JointReport {
  const J = JOINT_CHECK;
  const r: JointReport = { bays: 0, gap: 0, hole: 0, out: 0, multi: 0, overlap: 0, plane: 0, proud: 0, single: 0, where: [] };
  const note = (s: string) => { if (r.where.length < 40) r.where.push(s); };
  const live = m.parts.filter((p) => !p.removeAt && !p.stock && !p.timed);
  const all = live.map(bounds);
  const wall = all.filter((b) => b.role);
  const posts = all.filter((b) => b.p.geom === 'post');
  const beams = all.filter((b) => b.p.stage === 'frame' && b.p.geom === 'box');
  const bays = m.bays ?? [];
  const byBay = new Map<string, B[]>();
  for (const b of wall) { const l = byBay.get(b.bay!) ?? []; l.push(b); byBay.set(b.bay!, l); }

  // 벽면 좌표로 [왼쪽, 오른쪽, 아래, 위, 뒤, 앞]
  const local = (q: BayFill, b: B) => {
    const dx = b.c[0] - q.o[0], dz = b.c[2] - q.o[1];
    const u = dx * q.t[0] + dz * q.t[1], w = dx * q.n[0] + dz * q.n[1];
    const hu = Math.abs(q.t[0]) * b.h[0] + Math.abs(q.t[1]) * b.h[2], hw = Math.abs(q.n[0]) * b.h[0] + Math.abs(q.n[1]) * b.h[2];
    return [u - hu, u + hu, b.c[1] - b.h[1], b.c[1] + b.h[1], w - hw, w + hw];
  };
  for (const q of bays) {
    r.bays++;
    if (q.fills.length !== 1) { r.multi++; note(`${q.name}: 채움 ${q.fills.length}개`); }
    const mine = (byBay.get(q.id) ?? []).map((b) => ({ b, l: local(q, b) }));
    if (q.fills[0] === 'open') continue;
    const [a0, a1, y0, y1] = q.hole;
    // 구멍이 실제 기둥 옆면·창방 밑·하방 윗면과 맞는가
    let bad = '';
    [a0, a1].forEach((u, side) => {
      if (q.posts[side] === 'stud') {
        const st = all.some((b) => b.p.mat === 'wood' && b.box && (() => { const l = local(q, b); return Math.abs(l[side ? 0 : 1] - u) < J.gap && Math.abs(l[4] + l[5]) < 0.02 && l[2] < y0 + 0.01 && l[3] > y1 - 0.01; })());
        if (!st) bad += side ? ' 오른쪽 문설주' : ' 왼쪽 문설주';
        return;
      }
      const ok = posts.some((b) => { const l = local(q, b), k = 0.5 * (l[1] - l[0]); return Math.abs((l[4] + l[5]) / 2) < 0.01 && Math.abs((side ? l[0] : l[1]) + (side ? 1 : -1) * k * (1 - POST_FACE) - u) < J.gap; });
      if (!ok) bad += side ? ' 오른쪽 기둥' : ' 왼쪽 기둥';
    });
    if (q.kind !== 'low') {
      const mid = (a0 + a1) / 2;
      const over = [...beams, ...mine.filter((x) => x.b.role === 'beam').map((x) => x.b)].some((b) => { const l = local(q, b); return l[0] < mid && l[1] > mid && l[4] < 0.02 && l[5] > -0.02 && Math.abs(l[2] - y1) < J.gap; });
      if (!over) bad += ' 창방 밑';
    }
    if (!q.id.startsWith('h') && !mine.some((x) => x.b.role === 'beam' && Math.abs(x.l[3] - y0) < J.gap)) bad += ' 하방 위';
    if (bad) { r.hole++; note(`${q.name}: 구멍이 어긋남 —${bad}`); }
    if (q.fills[0] === 'lifted' || (q.fills[0] === 'bunhap' && !mine.some((x) => x.b.role === 'leaf'))) continue;
    // 빈틈: 부재를 허용 틈의 반만큼 부풀려도 덮이지 않는 곳 (문짝 둘레의 3mm 여유는 메워진다)
    const e = J.gap / 2 + 0.001;
    const solid = mine.filter((x) => x.b.role !== 'core' && x.b.role !== 'stone' && x.b.role !== 'underfill');
    const cover = solid.map((x) => x.l);
    if (q.fills[0] === 'vent') {   // 살창 안은 일부러 비운다
      const lv = solid.filter((x) => x.b.role === 'leaf').map((x) => x.l), fr = solid.filter((x) => x.b.role === 'frame').map((x) => x.l);
      if (lv.length) cover.push([Math.min(...fr.map((l) => l[0])), Math.max(...fr.map((l) => l[1])), lv[0][2], lv[0][3], 0, 0]);
    }
    const fat = [...cover.map((l) => [l[0] - e, l[1] + e, l[2] - e, l[3] + e]), [a0 - 1, a0 + e, y0, y1], [a1 - e, a1 + 1, y0, y1], [a0, a1, y0 - 1, y0 + e], [a0, a1, y1 - e, y1 + 1]];
    const cuts = (k: number, lo: number, hi: number) => fat.flatMap((l) => [l[k], l[k + 1]]).filter((v) => v > lo && v < hi).sort((a, b) => a - b);
    const xs = cuts(0, a0, a1), ys = cuts(2, y0, y1);
    let worst = 0;
    for (let i = 1; i < xs.length; i++) for (let k = 1; k < ys.length; k++) {
      const w = Math.min(xs[i] - xs[i - 1], ys[k] - ys[k - 1]);
      if (w < 1e-5) continue;
      const cx = (xs[i] + xs[i - 1]) / 2, cy = (ys[k] + ys[k - 1]) / 2;
      if (!fat.some((l) => cx > l[0] && cx < l[1] && cy > l[2] && cy < l[3])) worst = Math.max(worst, w + 2 * e);
    }
    if (worst) { r.gap++; note(`${q.name}(${q.fills[0]}): 틈 ${(worst * 100).toFixed(1)}cm`); }
    // 구멍 밖
    for (const { b, l } of mine) {
      if (b.role === 'beam' || b.role === 'underfill') continue;
      const o = Math.max(a0 - l[0], l[1] - a1, y0 - l[2], l[3] - y1);
      if (o > J.overlap) { r.out++; note(`${q.name}: ${b.role} 구멍 밖 ${(o * 100).toFixed(1)}cm`); }
    }
  }
  // 튀어나옴 (가장 가는 기둥의 납작한 면보다)
  const face = posts.length ? Math.min(...posts.map((b) => b.h[0])) * POST_FACE : 1;
  for (const q of bays) for (const b of byBay.get(q.id) ?? []) {
    if (b.role === 'hardware') continue;
    const l = local(q, b), o = Math.max(-l[4], l[5]) - face;
    if (o > J.plane) { r.proud++; note(`${q.name}: ${b.role} 기둥보다 ${(o * 100).toFixed(1)}cm 나옴`); }
  }
  // 겹침·같은 평면: 벽 부재끼리 + 벽 부재와 바닥·마루
  const floors = all.filter((b) => !b.role && b.box && b.p.stage === 'walls' && FLOOR.has(b.p.mat));
  const list = [...wall.filter((b) => b.role !== 'core'), ...floors];
  const inPlinth = (c: number[], d: number[]) => posts.some((q) => Math.abs(q.c[0] - (c[0] + d[0]) / 2) < q.h[0] * 2 && Math.abs(q.c[2] - (c[2] + d[2]) / 2) < q.h[2] * 2);
  const skip = (a: B, b: B) => {
    const has = (x: JointRole) => a.role === x || b.role === x, both = (x: JointRole) => a.role === x && b.role === x;
    if (!a.role && !b.role) return true;
    return both('stone') || both('lattice') || (has('stone') && has('fill'));
  };
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (Math.abs(a.c[0] - b.c[0]) > a.h[0] + b.h[0] + 0.001 || Math.abs(a.c[2] - b.c[2]) > a.h[2] + b.h[2] + 0.001 || Math.abs(a.c[1] - b.c[1]) > a.h[1] + b.h[1] + 0.001) continue;
    if (!a.box || !b.box || skip(a, b)) continue;
    const lo = [0, 1, 2].map((k) => Math.max(a.c[k] - a.h[k], b.c[k] - b.h[k])), hi = [0, 1, 2].map((k) => Math.min(a.c[k] + a.h[k], b.c[k] + b.h[k]));
    const o = [0, 1, 2].map((k) => hi[k] - lo[k]);
    // 고막이끼리·고막이와 다른 벽 밑은 주춧돌 속에서 만난다
    if ((a.role === 'underfill' || b.role === 'underfill') && inPlinth(lo, hi)) continue;
    const tag = `${a.p.mat}/${a.role ?? '바닥'} × ${b.p.mat}/${b.role ?? '바닥'} (${a.bay ?? ''} ${b.bay ?? ''})`;
    if (Math.min(...o) > J.overlap) { r.overlap++; note(`통과 ${(Math.min(...o) * 100).toFixed(1)}cm: ${tag}`); }
    for (let k = 0; k < 3; k++) for (const sg of [-1, 1]) {
      if (Math.abs(a.c[k] + sg * a.h[k] - b.c[k] - sg * b.h[k]) > J.plane) continue;
      const [p, q] = [0, 1, 2].filter((x) => x !== k);
      if (o[k] < 0 || o[p] < J.plane * 2 || o[q] < J.plane * 2 || o[p] * o[q] < J.planeArea) continue;
      r.plane++; note(`같은 평면: ${tag}`);
    }
  }
  for (const [name, mat] of [['부재', partMaterial(0xffffff)], ['병합', bakedMaterial()], ['살', latticeMaterial('jeongja', false)]] as const) {
    if (mat.side !== THREE.DoubleSide) { r.single++; note(`단면 재질: ${name}`); }
  }
  return r;
}

/** 팔각 기둥: 꼭짓점 반지름 → 납작한 면까지. 부재 상자 크기(지름)에서 옆면을 구한다 */
const POST_FACE = Math.cos(Math.PI / 8);

export const jointSum = (r: JointReport) => r.gap + r.hole + r.out + r.multi + r.overlap + r.plane + r.proud + r.single;
