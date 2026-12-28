import { podiumEdges, podiumStair, type Podium } from '../../entities/PodiumGeom';
import type { LatticePattern } from './materials';
import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { TILE_ROOF_SHAPE, type BayKind, type BuildingDef, type MatKey } from '../../data/buildings/types';
import type { StageId } from '../../data/stages';
import { getLayout, isConvex, offsetPolygon, type Facade, type P2 } from '../../entities/BuildingLayout';
import { siteGeom } from '../../entities/SiteGeom';
import { budumakOf } from '../../entities/BuildingColliders';
import { OPENING, WALL } from '../../data/wallJoint';
import { baySpan, openingRect, wallDims } from '../../entities/WallFit';
import { FLOORS } from '../../data/rooms';
import { boxAt, boxBasis, extrudePolygon, seg, UP } from './geometry';
import { generateMaru } from './maru';
import { generateProps } from './props';
import { generateMine } from './mine';
import { generateYard } from './yard';
import { generateWell } from './well';
import { Roof, RoofSet, type EndStyle, type RoofFace } from './roof';
import type { BayFill, GenCtx, HanokModel, JointRole, PartInput, PartSpec, RoofCheck, RoofGrain } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 부재를 몸체 로컬 → 건물 좌표로 옮긴다 */
function xformPart(p: PartInput, xf: THREE.Matrix4): PartInput {
  const rot = new THREE.Matrix4().extractRotation(xf);
  return {
    ...p,
    matrix: (p.matrix ?? new THREE.Matrix4()).clone().premultiply(xf),
    pivot: p.pivot?.clone().applyMatrix4(xf),
    axis: p.axis?.clone().applyMatrix4(rot).normalize(),
    slide: p.slide?.clone().applyMatrix4(rot),
  };
}

/** 평면(xz)에서 점 p와 선분 a-b 사이 거리 */
function distToSeg(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const L2 = dx * dx + dz * dz;
  const t = L2 < 1e-9 ? 0 : THREE.MathUtils.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / L2, 0, 1);
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

/**
 * 파라메트릭 한옥 부재 생성기.
 * 평면 계산 결과(BuildingLayout)만으로 터·기단·주초·기둥·가구·서까래·벽·마루·지붕·소품을
 * 모두 계산해 단계(stage)와 순서(order)가 붙은 PartSpec 목록을 만든다.
 *
 * 좌표: 건물 로컬, 원점 = 몸채 중심의 지면(터 닦은 높이), +Z = 정면.
 */
/**
 * [a, b]에서 blocked(x)가 거짓인 가장 긴 연속 구간 (표본 간격 0.08m, 경계는 이분법으로 다듬음). 없으면 null.
 * 날개채 용마루·도리가 몸채 지붕 경사면에 닿는 곳을 찾는 데 쓴다.
 */
function freeRun(blocked: (x: number) => boolean, a: number, b: number): [number, number] | null {
  const step = 0.08;
  const N = Math.max(1, Math.ceil((b - a) / step));
  let best: [number, number] | null = null, st = -1;
  for (let i = 0; i <= N + 1; i++) {
    const x = Math.min(b, a + (i * (b - a)) / N);
    const ok = i <= N && !blocked(x);
    if (ok && st < 0) st = i;
    if (!ok && st >= 0) {
      const lo = a + (st * (b - a)) / N, hi = a + ((i - 1) * (b - a)) / N;
      if (!best || hi - lo > best[1] - best[0]) best = [lo, hi];
      st = -1;
    }
  }
  if (!best) return null;
  const refine = (inX: number, outX: number) => {
    for (let k = 0; k < 10; k++) { const m = (inX + outX) / 2; if (blocked(m)) outX = m; else inX = m; }
    return inX;
  };
  const d = (b - a) / N;
  if (best[0] > a + 1e-6) best[0] = refine(best[0], best[0] - d);
  if (best[1] < b - 1e-6) best[1] = refine(best[1], best[1] + d);
  return best;
}

/** 마루 밑면이 지붕 겉면에서 이보다 더 뜨면 들뜸 (m) */
export const RIDGE_GAP_TOL = 0.03;
/** 지붕 검사: 뼈대가 지붕 바깥 경계보다 이만큼(m) 넘게 나가면 경고 */
export const FRAME_OUT_TOL = 0.15;
/** 날개채 용마루는 교점에서 끝난다: 끝 밑면이 다른 지붕 기준면 아래로 이만큼(m)만 묻힘 — 검사도 이보다 더 묻힌 토막을 '교점 넘음'으로 센다 */
export const RIDGE_PAST_TOL = 0.06;
/** 풍판은 맞배 지붕 끝선에서 이만큼(m) 안쪽에 단다 */
export const GABLE_INSET = 0.14;
/** 도리 끝은 풍판·합각 밖으로 이만큼(m)만 나온다 */
export const DORI_PEEK = 0.04;

/** 추녀 없이 끊긴 초가 서까래의 최소 길이 (물매 방향 m) — 처마 끝에서 도리를 지나는 길이 */
const STRAW_JACK_MIN = 1.7;

export function generateHanok(def: BuildingDef, opts: { seed: number; padDepth: number; variantId?: string; mineWall?: number; podium?: Podium }): HanokModel {
  /** 기와 결 기록 (기와 지붕일 때만 tileRoof가 채운다) */
  let grain: RoofGrain[] | undefined;
  /** 마루 들뜸 검사 (기와 지붕만) */
  let ridgeCheck: HanokModel['ridgeCheck'];
  /** 지붕 연결부·박공 검사 (기와 지붕만) */
  const rc: RoofCheck = { frameOut: 0, frameThrough: 0, ridgeValley: 0, ridgePast: 0, gableOpen: 0, edgeOpen: 0, fanCorners: 0, fanMissing: 0, coveredGable: 0, slopeEave: 0, slopeRidge: 0, slopeBad: 0, valleyN: 0, valleyAngleBad: 0, where: [] };
  const rcNote = (s: string) => { if (rc.where.length < 12) rc.where.push(s); };
  if (def.structure === 'well') return generateWell(def, opts);
  if (def.structure === 'mine') return generateMine(def, opts);
  if (def.structure === 'yard') return generateYard(def, opts);
  if (def.structure === 'addon') return generateYard(def, { ...opts, small: true });
  const L = getLayout(def, opts.variantId, opts.seed);
  const s = L.spec;
  const rand = mulberry32(opts.seed * 7919 + 101);
  const jitter = (a: number) => (rand() * 2 - 1) * a;
  const parts: PartSpec[] = [];
  const geoms = new Map<string, THREE.BufferGeometry>();
  let geomId = 0;
  const custom = (g: THREE.BufferGeometry) => {
    const key = `g${geomId++}`;
    geoms.set(key, g.index ? g.toNonIndexed() : g);
    return key;
  };
  /** 지금 그리는 여닫이 문짝 (addOpening이 켠다) */
  let doorTag: PartSpec['door'] | undefined;
  const add = (p: PartInput) => parts.push({ ...p, matrix: p.matrix ?? new THREE.Matrix4(), ...(doorTag && !p.door ? { door: doorTag } : {}) });
  /** 이 단계에서 마지막에 나타나는 부재에 충돌체 id (기단 윗면 등) */
  const tagLast = (stage: StageId, id: string, from = 0) => {
    let best: PartSpec | undefined;
    for (let i = from; i < parts.length; i++) {
      const q = parts[i];
      if (q.stage === stage && !q.timed && (!best || q.order >= best.order)) best = q;
    }
    if (best) best.collide = id;
  };
  const ctx: GenCtx = { add, custom, rand, jitter };

  const straw = s.roof === 'choga';
  const fH = s.foundation.height;
  const plinthH = WALL.plinthH;
  const pr = s.pillarRadius;
  const yBase = fH + plinthH;
  const Yt = yBase + s.pillarHeight;
  /** 벽이 시작하는 높이 (띄운 마루 바닥이면 그 바닥 위) */
  const yFloor = yBase + (s.raisedFloor?.height ?? 0);

  // 시드에 따른 흙벽 색
  const palette = { ...s.palette };
  if (straw && palette.clay === undefined) {
    const c = L.vary.clay;
    palette.clay = c < 0.5 ? mix(0xc2a87e, 0xcbb995, c * 2) : mix(0xcbb995, 0xd5c9aa, (c - 0.5) * 2);
  }
  // 기와집: 시드에 따라 기와 빛·기단 돌·나무 색이 조금씩 다르다 (마루 길이·평면은 그대로)
  if (!straw && L.variant.seedTint) {
    const v = L.vary;
    palette.tile ??= mix(0x55595e, 0x666a6c, v.clay);
    palette.tileDark ??= mix(0x42464b, 0x50534f, v.clay);
    palette.stone ??= mix(0xa39f93, 0xb2ad9f, (v.tint - 0.94) * 10);
    palette.wood ??= mix(0x6e4c35, 0x86603f, (v.rope - 0.82) * 3);
  }

  const wd0 = wallDims(s);
  // 부재 치수
  const bh = straw ? 0.3 : 0.4;        // 보 높이
  const bwid = straw ? 0.26 : 0.34;    // 보 너비
  const rd = straw ? 0.1 : 0.13;       // 도리 반지름
  const rr = straw ? 0.07 : 0.065;     // 서까래 반지름
  const Ypp = Yt + bh + 2 * rd + 2 * rr;

  // 몸체마다 지붕 하나. 여러 개면(ㄱ자) 골에서 서로 잘라 맞춘다
  const multi = L.masses.length > 1;
  const wingEnd = L.variant.wingRoof?.end ?? def.visual?.wingRoof?.end;
  /** 맞배 박공 막음 (데이터, 기본 풍판) */
  const gableClose = L.variant.gable ?? def.visual?.gable ?? 'pungpan';
  /** 기와 처마 꾸밈 (데이터, 기본 홑처마·막새) */
  const eaves = straw ? {} : (L.variant.eaves ?? def.visual?.eaves ?? {});
  const roofs = L.masses.map((m, mi) => {
    const alongZ = m.axis === 'z';
    const cx = (m.rect.x0 + m.rect.x1) / 2, cz = (m.rect.z0 + m.rect.z1) / 2;
    const W = alongZ ? m.rect.z1 - m.rect.z0 : m.rect.x1 - m.rect.x0;
    const D = alongZ ? m.rect.x1 - m.rect.x0 : m.rect.z1 - m.rect.z0;
    const style = mi > 0 && wingEnd ? wingEnd : s.roof;
    // 끝마다 모양: 다른 몸체 안으로 들어가는 끝(덮인 끝)은 우진각 — 합각도 박공도 없이 그 몸체 지붕면과 한 면으로 이어진다.
    // 덮이지 않은 끝만 팔작(합각)·맞배. 초가는 예전 그대로
    const inOther = (lx: number) => {
      const w = alongZ ? [cx, cz + lx] : [cx + lx, cz];
      return L.masses.some((o, j) => j !== mi && w[0] > o.rect.x0 + 1e-3 && w[0] < o.rect.x1 - 1e-3 && w[1] > o.rect.z0 + 1e-3 && w[1] < o.rect.z1 - 1e-3);
    };
    const ends = ([-1, 1] as const).map((sx) => (!straw && multi && inOther(sx * (W / 2 - 0.3)) ? 'hip' : style)) as [EndStyle, EndStyle];
    return new Roof({
      // 날개채 바깥 끝 모양은 데이터로 (기본 = 몸채와 같은 지붕 — 팔작이면 날개채 폭에 맞는 작은 합각)
      style, ends, W, D, Ypp, pitch: s.pitch, overhang: s.overhang,
      lift: style === 'matbae' && !straw ? s.lift * TILE_ROOF_SHAPE.matbaeLift : s.lift, curve: s.curve, beamXs: multi ? [] : m.lines.map((x) => Math.abs(x - cx)),
      cx, cz, alongZ,
      eaveRatio: straw ? 1 : TILE_ROOF_SHAPE.eaveRatio, liftReach: TILE_ROOF_SHAPE.liftReach,
    });
  });
  const roofSet = new RoofSet(roofs);
  const roof0 = roofs[0];
  const H = Math.max(...roofs.map((r) => r.H));
  const Ye = roof0.Ye;

  // ─────────────────────────── 1. 터 닦기 ───────────────────────────
  {
    const depth = opts.padDepth;
    const tiles: { x: number; z: number; w: number; d: number }[] = [];
    for (const r of L.occupancy) {
      const nx = Math.max(1, Math.ceil((r.x1 - r.x0) / 3)), nz = Math.max(1, Math.ceil((r.z1 - r.z0) / 3));
      const tw = (r.x1 - r.x0) / nx, td = (r.z1 - r.z0) / nz;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) tiles.push({ x: r.x0 + tw * (i + 0.5), z: r.z0 + td * (j + 0.5), w: tw, d: td });
    }
    // 가운데부터 바깥으로 흙을 고른다
    tiles.sort((a, b) => Math.hypot(a.x - L.center[0], a.z - L.center[1]) - Math.hypot(b.x - L.center[0], b.z - L.center[1]));
    tiles.forEach((t, o) => add({
      stage: 'site', order: o, geom: 'box', mat: 'earth',
      matrix: boxAt(t.x, 0.02 - depth / 2, t.z, t.w + 0.02, depth, t.d + 0.02),
      tint: 0.95 + jitter(0.05), appear: 'rise', dropH: 0.35,
    }));
    // 말뚝과 새끼줄로 기단 경계 표시
    const stakes: THREE.Vector3[] = [];
    L.foundation.forEach((p, i) => {
      const q = L.foundation[(i + 1) % L.foundation.length];
      stakes.push(V(p[0], 0, p[1]));
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 3) stakes.push(V((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2));
    });
    stakes.forEach((p, i) => {
      add({
        stage: 'site', order: 1000 + i * 2, geom: 'box', mat: 'stake',
        matrix: boxAt(p.x, 0.3, p.z, 0.07, 0.6, 0.07, jitter(0.3)),
        appear: 'drop', dropH: 0.8, removeAt: 'pillars',
      });
      const q = stakes[(i + 1) % stakes.length];
      add({
        stage: 'site', order: 1000 + i * 2 + 1, geom: 'box', mat: 'rope',
        matrix: seg(p.clone().setY(0.48), q.clone().setY(0.48), 0.025, 0.025), appear: 'fade', removeAt: 'pillars',
      });
    });
  }

  // ── 높은 기단: 낮은 쪽을 받치는 돌벽 + 입구 앞 돌계단 (data/earthworks PODIUM) ──
  if (opts.podium) {
    const depth = opts.padDepth, hc = 0.34, n = Math.max(1, Math.ceil(depth / hc)), stone = s.foundation.material === 'stone' ? 'stone' : 'fieldstone';
    const edges = podiumEdges(L, 0.8);
    for (let c = 0; c < n; c++) {
      const y = -depth + hc * (c + 0.5), out = 0.02 + (-y) * 0.09;
      if (y > 0) break;
      edges.forEach((e, i) => {
        const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), dx = (e.b[0] - e.a[0]) / len, dz = (e.b[1] - e.a[1]) / len, sh = c % 2 ? 0.2 : -0.2;
        add({
          stage: 'foundation', order: -100000 + c * 1000 + i, geom: 'box', mat: stone,
          matrix: boxAt((e.a[0] + e.b[0]) / 2 + dx * sh + e.n[0] * (out + jitter(0.03)), y + jitter(0.02), (e.a[1] + e.b[1]) / 2 + dz * sh + e.n[1] * (out + jitter(0.03)), len * (0.94 + rand() * 0.1), hc * (0.98 + rand() * 0.08), 0.42, Math.atan2(-dz, dx) + jitter(0.05)),
          tint: 0.82 + rand() * 0.26, appear: 'drop', dropH: 0.5,
        });
      });
    }
    const P = opts.podium;
    if (P.run > 0) {
      const st = podiumStair(L), k = Math.max(2, Math.round(P.drop / 0.21)), yaw = Math.atan2(-st.n[0], -st.n[1]), run = P.run / k;
      for (let i = 0; i < k; i++) {
        const top = -(P.drop * (i + 1)) / (k + 1), h = P.drop + top + 0.5;
        for (const j of [-1, 0, 1]) {
          const o = (j * st.w) / 3, u = run * (i + 0.5);
          add({ stage: 'foundation', order: -50000 + (k - i) * 4 + j, geom: 'box', mat: stone, matrix: boxAt(st.p[0] + st.n[0] * u - st.n[1] * o, top - h / 2, st.p[1] + st.n[1] * u + st.n[0] * o, st.w / 3 - 0.02, h, run + 0.08, yaw + jitter(0.02)), tint: 0.88 + rand() * 0.16, appear: 'drop', dropH: 0.4 });
        }
      }
    }
  }

  // ─────────────────────────── 2. 기단 ───────────────────────────
  const F = L.foundation;
  /** 출입구에서 n 방향으로 나가 기단 가장자리에 닿는 거리 */
  const edgeAlong = (p: P2, n: P2) => {
    let best = Infinity;
    F.forEach((a, i) => {
      const b = F[(i + 1) % F.length];
      if (Math.abs(n[1]) > 0.5 && Math.abs(a[1] - b[1]) < 1e-4) {
        if (p[0] < Math.min(a[0], b[0]) - 1e-4 || p[0] > Math.max(a[0], b[0]) + 1e-4) return;
        const d = (a[1] - p[1]) * n[1];
        if (d > 0) best = Math.min(best, d);
      } else if (Math.abs(n[0]) > 0.5 && Math.abs(a[0] - b[0]) < 1e-4) {
        if (p[1] < Math.min(a[1], b[1]) - 1e-4 || p[1] > Math.max(a[1], b[1]) + 1e-4) return;
        const d = (a[0] - p[0]) * n[0];
        if (d > 0) best = Math.min(best, d);
      }
    });
    return best === Infinity ? s.foundation.margin : best;
  };
  {
    const stone = s.foundation.material === 'stone';
    const courses = Math.max(2, Math.round(fH / (stone ? 0.24 : 0.18)));
    const hc = fH / courses;
    const depth = stone ? 0.42 : 0.38;
    for (let c = 0; c < courses; c++) {
      const y = hc * (c + 0.5);
      let o = c * 1000;
      // 기단 둘레를 따라 돌을 한 개씩 (모서리는 바람개비처럼 엇물림)
      F.forEach((A, i) => {
        const B = F[(i + 1) % F.length];
        const ax = B[0] - A[0], az = B[1] - A[1];
        const len = Math.hypot(ax, az);
        const dir = V(ax / len, 0, az / len);
        const n = V(-dir.z, 0, dir.x);
        const a = V(A[0], y, A[1]).addScaledVector(n, -depth / 2);
        const tEnd = isConvex(F, (i + 1) % F.length) ? len - depth : len + depth;
        let t = c % 2 ? -0.35 : 0;
        while (t < tEnd - 0.05) {
          const Ls = stone ? 0.9 + rand() * 0.6 : 0.45 + rand() * 0.4;
          const t0 = Math.max(0, t), t1 = Math.min(tEnd, t + Ls);
          t += Ls;
          if (t1 - t0 < 0.15) continue;
          const mid = a.clone().addScaledVector(dir, (t0 + t1) / 2);
          const yaw = Math.atan2(-dir.z, dir.x) + (stone ? 0 : jitter(0.08));
          const hJ = stone ? 0 : jitter(0.03);
          add({
            stage: 'foundation', order: o++, geom: 'box', mat: stone ? 'stone' : 'fieldstone',
            matrix: boxAt(mid.x, mid.y + hJ / 2, mid.z, t1 - t0 - 0.03, hc - 0.012 + hJ, depth + (stone ? 0 : jitter(0.06)), yaw),
            tint: 0.86 + rand() * 0.22, appear: 'drop', dropH: 0.6,
          });
        }
      });
      // 속채움 흙: 바깥 변만 돌 두께만큼 들인다
      L.foundationRects.forEach((r, k) => {
        const onEdge = (x0: number, z0: number, x1: number, z1: number) => F.some((a, i) => {
          const b = F[(i + 1) % F.length];
          const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
          return Math.abs((b[0] - a[0]) * (mz - a[1]) - (b[1] - a[1]) * (mx - a[0])) < 1e-3
            && mx >= Math.min(a[0], b[0]) - 1e-3 && mx <= Math.max(a[0], b[0]) + 1e-3
            && mz >= Math.min(a[1], b[1]) - 1e-3 && mz <= Math.max(a[1], b[1]) + 1e-3;
        });
        const ins = depth * 0.8;
        const x0 = r.x0 + (onEdge(r.x0, r.z0, r.x0, r.z1) ? ins : 0);
        const x1 = r.x1 - (onEdge(r.x1, r.z0, r.x1, r.z1) ? ins : 0);
        const z0 = r.z0 + (onEdge(r.x0, r.z0, r.x1, r.z0) ? ins : 0);
        const z1 = r.z1 - (onEdge(r.x0, r.z1, r.x1, r.z1) ? ins : 0);
        add({
          stage: 'foundation', order: c * 1000 + 900 + k, geom: 'box', mat: 'fill',
          matrix: boxAt((x0 + x1) / 2, y - 0.004, (z0 + z1) / 2, x1 - x0, hc - 0.01, z1 - z0),
          tint: c === courses - 1 ? 1.12 : 1, appear: 'rise', dropH: hc,
        });
      });
    }
    // 계단 (기와집) / 댓돌 (마루가 없는 초가)
    const e = L.entrance;
    const de = edgeAlong(e.p, e.n);
    const t = V(-e.n[1], 0, e.n[0]);
    const nn = V(e.n[0], 0, e.n[1]);
    const yaw = Math.atan2(-t.z, t.x);
    if (s.steps) {
      const sw = Math.max(2.2, Math.min(e.width - 0.3, 4));
      for (let k = 0; k < courses; k++) {
        const h = fH * (courses - k) / courses;
        const c = V(e.p[0], h / 2, e.p[1]).addScaledVector(nn, de + (k + 0.5) * 0.34);
        add({
          stage: 'foundation', order: 9000 + k, geom: 'box', mat: 'stone',
          matrix: boxAt(c.x, c.y, c.z, sw, h, 0.34, yaw), tint: 0.95 + jitter(0.05), appear: 'drop', dropH: 0.5,
        });
        // 소맷돌
        for (const sd of [-1, 1]) {
          const q = c.clone().addScaledVector(t, sd * (sw / 2 + 0.12));
          add({
            stage: 'foundation', order: 9100 + k * 2 + (sd > 0 ? 1 : 0), geom: 'box', mat: 'stone',
            matrix: boxAt(q.x, h / 2 + 0.06, q.z, 0.24, h + 0.12, 0.34, yaw), tint: 0.9, appear: 'drop', dropH: 0.5,
          });
        }
      }
    } else if (!L.maru.some((z) => z.step)) {
      const c = V(e.p[0], 0.12, e.p[1]).addScaledVector(nn, de + 0.3);
      add({
        stage: 'foundation', order: 9000, geom: 'box', mat: 'fieldstone',
        matrix: boxAt(c.x, c.y, c.z, 0.9, 0.24, 0.5, yaw + jitter(0.1)), tint: 0.95, appear: 'drop', dropH: 0.5,
      });
    }
  }

  tagLast('foundation', 'fnd');

  // ─────────────────────── 3·4. 주춧돌과 기둥 ───────────────────────
  L.pillars.forEach(([px, pz], i) => {
    add({
      stage: 'plinth', order: i, geom: 'plinth', mat: 'fieldstone', collide: `pli:${i}`,
      matrix: boxAt(px, fH + plinthH / 2, pz, pr * 4 + jitter(0.04), plinthH, pr * 4 + jitter(0.04), rand() * 3),
      tint: 0.9 + jitter(0.08), appear: 'drop', dropH: 0.9,
    });
    // 기둥: 바깥쪽으로 누운 채 주춧돌을 축으로 일으켜 세운다
    const out = V(px - L.center[0], 0, pz - L.center[1]);
    if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
    out.normalize();
    const axis = new THREE.Vector3().crossVectors(UP, out).normalize();
    add({
      stage: 'pillars', order: i, geom: 'post', mat: 'wood', collide: `pil:${i}`,
      matrix: seg(V(px, yBase, pz), V(px, Yt, pz), pr * 2, pr * 2),
      tint: 0.94 + jitter(0.06), appear: 'tilt',
      pivot: V(px, yBase, pz), axis, angle: 1.25,
    });
  });

  // ─────────────── 4-1. 띄운 마루 바닥 (식량 창고): 동바리 · 쥐막이 · 멍에 · 바닥널 ───────────────
  if (s.raisedFloor) {
    const rf = s.raisedFloor;
    const yTop = yFloor;
    const guardY = yTop - 0.28;
    let o = 0;
    // 기둥에도 쥐막이 돌판
    if (rf.guards !== false) {
      L.pillars.forEach(([px, pz]) => add({
        stage: 'pillars', order: 5000 + o++, geom: 'cyl8', mat: 'fieldstone',
        matrix: boxAt(px, guardY, pz, pr * 4.6, 0.06, pr * 4.6), tint: 0.9 + jitter(0.06), appear: 'drop', dropH: 0.4,
      }));
    }
    // 칸 가운데마다 짧은 동바리 (주춧돌 + 쥐막이)
    for (const c of L.cells) {
      const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
      add({ stage: 'plinth', order: 5000 + o++, geom: 'plinth', mat: 'fieldstone', matrix: boxAt(cx, fH + plinthH / 2, cz, 0.42, plinthH, 0.42, rand() * 3), tint: 0.9, appear: 'drop', dropH: 0.6 });
      add({ stage: 'pillars', order: 5000 + o++, geom: 'cyl8', mat: 'wood', matrix: seg(V(cx, yBase, cz), V(cx, yTop - 0.12, cz), 0.2, 0.2), tint: 0.9, appear: 'rise', dropH: 0.6 });
      if (rf.guards !== false) add({ stage: 'pillars', order: 5000 + o++, geom: 'cyl8', mat: 'fieldstone', matrix: boxAt(cx, guardY, cz, 0.62, 0.06, 0.62), tint: 0.88 + jitter(0.06), appear: 'drop', dropH: 0.4 });
    }
    // 멍에 (가로 굵은 각재) → 바닥널
    const m0 = L.masses[0];
    const xs = [Math.min(...L.cells.map((c) => c.x0)), Math.max(...L.cells.map((c) => c.x1))];
    const zsAll = [...new Set(L.cells.flatMap((c) => [c.z0, (c.z0 + c.z1) / 2, c.z1]).map((v) => +v.toFixed(4)))];
    zsAll.forEach((z) => add({
      stage: 'walls', order: o++, geom: 'box', mat: 'beam',
      matrix: boxAt((xs[0] + xs[1]) / 2, yTop - 0.11, z, xs[1] - xs[0] - pr, 0.14, 0.16), appear: 'drop', dropH: 0.4,
    }));
    for (const c of L.cells) {
      const n = Math.max(2, Math.round((c.x1 - c.x0) / 0.3));
      for (let k = 0; k < n; k++) {
        const x = c.x0 + (c.x1 - c.x0) * (k + 0.5) / n;
        add({
          stage: 'walls', order: 200 + o++, geom: 'box', mat: 'floor',
          matrix: boxAt(x, yTop - 0.02, (c.z0 + c.z1) / 2, (c.x1 - c.x0) / n - 0.01, 0.05, c.z1 - c.z0),
          tint: 0.9 + jitter(0.08), appear: 'drop', dropH: 0.3,
        });
      }
    }
    void m0;
  }

  // ─────────────── 4-2. 누마루: 높이 띄운 마루 + 계자 난간 (밑은 기둥만) ───────────────
  if (L.numaru) {
    const nu = L.numaru;
    const yN = yBase + nu.height;
    let o = 0;
    for (const c of nu.cells) {
      const x0 = c.x0 + pr * 0.6, x1 = c.x1 - pr * 0.6, z0 = c.z0 + pr * 0.6, z1 = c.z1 - pr * 0.6;
      // 귀틀(테두리 굵은 각재) → 장귀틀 → 마루널
      for (const [p, q] of [[V(x0, yN - 0.12, z0), V(x1, yN - 0.12, z0)], [V(x0, yN - 0.12, z1), V(x1, yN - 0.12, z1)], [V(x0, yN - 0.12, z0), V(x0, yN - 0.12, z1)], [V(x1, yN - 0.12, z0), V(x1, yN - 0.12, z1)]] as const) {
        add({ stage: 'walls', order: 1000 + o++, geom: 'box', mat: 'beam', matrix: seg(p, q, 0.2, 0.18), appear: 'drop', dropH: 0.4 });
      }
      const nB = Math.max(3, Math.round((x1 - x0) / 0.32));
      for (let k = 0; k < nB; k++) {
        add({
          stage: 'walls', order: 1200 + o++, geom: 'box', mat: 'floor',
          matrix: boxAt(x0 + (x1 - x0) * (k + 0.5) / nB, yN - 0.015, (z0 + z1) / 2, (x1 - x0) / nB - 0.01, 0.05, z1 - z0),
          tint: 0.9 + jitter(0.08), appear: 'drop', dropH: 0.3,
        });
      }
      // 계자 난간: 바깥(외곽선 위) 변에만. 마루 끝 밖으로 휜 계자다리가 받치는 난간대
      const sides: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
      const onOut = (a: P2, b: P2) => L.outline.some((p, i) => {
        const q = L.outline[(i + 1) % L.outline.length];
        const m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return Math.abs((q[0] - p[0]) * (m[1] - p[1]) - (q[1] - p[1]) * (m[0] - p[0])) < 1e-3 && m[0] >= Math.min(p[0], q[0]) - 1e-3 && m[0] <= Math.max(p[0], q[0]) + 1e-3 && m[1] >= Math.min(p[1], q[1]) - 1e-3 && m[1] <= Math.max(p[1], q[1]) + 1e-3;
      });
      if (onOut([c.x0, c.z1], [c.x1, c.z1])) sides.push([V(x0, 0, z1), V(x1, 0, z1), V(0, 0, 1)]);
      if (onOut([c.x0, c.z0], [c.x1, c.z0])) sides.push([V(x0, 0, z0), V(x1, 0, z0), V(0, 0, -1)]);
      if (onOut([c.x0, c.z0], [c.x0, c.z1])) sides.push([V(x0, 0, z0), V(x0, 0, z1), V(-1, 0, 0)]);
      if (onOut([c.x1, c.z0], [c.x1, c.z1])) sides.push([V(x1, 0, z0), V(x1, 0, z1), V(1, 0, 0)]);
      for (const [a, b, n] of sides) {
        const len = a.distanceTo(b);
        const P = (t: number, y: number, out: number) => a.clone().lerp(b, t).setY(yN + y).addScaledVector(n, out);
        // 궁창(아래 띠) · 하엽 위 돌란대(난간대)
        add({ stage: 'walls', order: 1400 + o++, geom: 'box', mat: 'woodDark', matrix: seg(P(0, 0.08, 0.06), P(1, 0.08, 0.06), 0.06, 0.12, n), appear: 'fade' });
        add({ stage: 'walls', order: 1400 + o++, geom: 'box', mat: 'woodDark', matrix: seg(P(0, 0.4, 0.08), P(1, 0.4, 0.08), 0.05, 0.06, n), appear: 'fade' });
        add({ stage: 'walls', order: 1400 + o++, geom: 'cyl8', mat: 'wood', matrix: seg(P(0, 0.78, 0.2), P(1, 0.78, 0.2), 0.07, 0.07), appear: 'fade' });
        // 난간 살(아래 띠~가운데 띠) + 계자다리(밖으로 휘어 난간대를 받친다)
        const nS = Math.max(3, Math.round(len / 0.16));
        for (let k = 1; k < nS; k++) {
          const t = k / nS;
          add({ stage: 'walls', order: 1400 + o++, geom: 'box', mat: 'wood', matrix: seg(P(t, 0.13, 0.07), P(t, 0.37, 0.07), 0.035, 0.035, n), appear: 'fade' });
        }
        const nL = Math.max(2, Math.round(len / 0.75));
        for (let k = 0; k <= nL; k++) {
          const t = k / nL;
          add({ stage: 'walls', order: 1400 + o++, geom: 'box', mat: 'woodDark', matrix: seg(P(t, 0.4, 0.08), P(t, 0.6, 0.17), 0.05, 0.07, n), appear: 'fade' });
          add({ stage: 'walls', order: 1400 + o++, geom: 'box', mat: 'woodDark', matrix: seg(P(t, 0.6, 0.17), P(t, 0.76, 0.2), 0.05, 0.07, n), appear: 'fade' });
        }
      }
    }
  }

  // ─────────────────────────── 5. 가구 ───────────────────────────
  /** 도리 중심 높이: 휜 서까래 밑 (기준면 높이를 R.warp로 — 서까래·개판이 같은 곡선을 따른다) */
  const yDori = (R: Roof, zLocal: number) => R.warp(Ypp + s.pitch * (R.ez - s.overhang - Math.abs(zLocal))) - 2 * rr - rd;
  {
    // 창방: 외곽을 따라 기둥머리를 잇는다
    const ring: P2[] = [];
    L.outline.forEach((a, i) => {
      const b = L.outline[(i + 1) % L.outline.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const t: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      L.pillars
        .map((p) => ({ p, u: (p[0] - a[0]) * t[0] + (p[1] - a[1]) * t[1], off: Math.abs((p[0] - a[0]) * t[1] - (p[1] - a[1]) * t[0]) }))
        .filter((q) => q.off < 1e-4 && q.u > -1e-4 && q.u < len - 1e-4)
        .sort((q, r) => q.u - r.u)
        .forEach((q) => ring.push(q.p));
    });
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      add({
        stage: 'frame', order: i, geom: 'box', mat: 'beam',
        matrix: seg(V(p[0], Yt - WALL.lintel.h / 2, p[1]), V(q[0], Yt - WALL.lintel.h / 2, q[1]), Math.min(WALL.lintel.w * s.scale, wd0.post * 1.6), WALL.lintel.h),
        appear: 'drop', dropH: 1.2,
      });
    });

    // 주심도리: 외곽 변마다 — 변이 속한 몸체의 지붕을 따른다. 맞배 몸체의 박공 쪽 변에는 없고,
    // 박공 끝에서는 풍판 밖으로 DORI_PEEK만 나온다 (예전: 몸채 지붕 길이로 늘여 짧은 변의 도리가 지붕 밖으로 길게 뻗었다)
    const massOfEdge = (a: P2, b: P2) => {
      const on = (p: P2, r: { x0: number; x1: number; z0: number; z1: number }) =>
        p[0] > r.x0 - 1e-3 && p[0] < r.x1 + 1e-3 && p[1] > r.z0 - 1e-3 && p[1] < r.z1 + 1e-3;
      const k = L.masses.findIndex((m) => on(a, m.rect) && on(b, m.rect));
      return Math.max(0, k);
    };
    L.outline.forEach((a, i) => {
      const b = L.outline[(i + 1) % L.outline.length];
      const dirx = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
      const mi = massOfEdge(a, b);
      const m = L.masses[mi], R = roofs[mi];
      const matbae = R.p.style === 'matbae';
      if (matbae && dirx !== (m.axis === 'x')) return;
      const yP = yDori(roof0, roof0.ez - s.overhang);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const t = V((b[0] - a[0]) / len, 0, (b[1] - a[1]) / len);
      const halfW = (m.axis === 'z' ? m.rect.z1 - m.rect.z0 : m.rect.x1 - m.rect.x0) / 2;
      const endExt = (p: P2, k: number) => {
        if (!isConvex(L.outline, k)) return -0.05;
        if (!matbae || straw) return 0.18;
        const along = Math.abs(m.axis === 'z' ? p[1] - R.cz : p[0] - R.cx);
        return along > halfW - 1e-3 ? R.ex - halfW - GABLE_INSET + DORI_PEEK : 0.18;
      };
      const ext0 = endExt(a, i);
      const ext1 = endExt(b, (i + 1) % L.outline.length);
      add({
        stage: 'frame', order: 400 + i, geom: straw ? 'log' : 'cyl8', mat: 'wood',
        matrix: seg(V(a[0], yP, a[1]).addScaledVector(t, -ext0), V(b[0], yP, b[1]).addScaledVector(t, ext1), rd * 2, rd * 2),
        tint: 0.97 + jitter(0.04), appear: 'drop', dropH: 1.5,
      });
    });

    // 몸체마다: 대들보, 동자주·종보, 대공, 중도리, 종도리 (몸체 로컬 좌표에서 계산)
    L.masses.forEach((m, mi) => {
      const R = roofs[mi];
      const alongZ = m.axis === 'z';
      const xf = new THREE.Matrix4().makeRotationY(alongZ ? -Math.PI / 2 : 0).setPosition(R.cx, 0, R.cz);
      const addL = (p: PartInput) => add(xformPart(p, xf));
      const W = alongZ ? m.rect.z1 - m.rect.z0 : m.rect.x1 - m.rect.x0;
      const D = alongZ ? m.rect.x1 - m.rect.x0 : m.rect.z1 - m.rect.z0;
      const xs = m.lines.map((v) => v - (alongZ ? R.cz : R.cx));
      const nz = m.spanLines.length - 1;
      const fiveBeam = nz >= 3;
      const yD = (z: number) => yDori(R, z);
      const base = mi * 1000;
      const dori = (a: THREE.Vector3, b: THREE.Vector3, order: number, tag?: 'sangryang') =>
        addL({
          stage: 'frame', order: base + order, geom: straw ? 'log' : 'cyl8', mat: 'wood',
          matrix: seg(a, b, rd * 2, rd * 2), tint: 0.97 + jitter(0.04), appear: 'drop', dropH: 1.5, tag,
        });
      /**
       * 이 몸체의 도리가 다른 지붕(그 자리에서 이 지붕보다 위에 있는 지붕 — 날개채에게는 몸채) 서까래 밑에 닿는가.
       * 날개채 도리·대공은 닿기 전까지만 놓고, 끝은 몸채 서까래 밑에 걸친다.
       */
      const blockedAt = (x: number, y: number, z: number) => {
        if (!multi) return false;
        const p = V(x, y, z).applyMatrix4(xf);
        const own = R.heightAt(p.x, p.z);
        return roofs.some((S, j) => {
          if (j === mi) return false;
          const hs = S.heightAt(p.x, p.z);
          return hs > own + 0.01 && hs - 2 * rr < y + rd;
        });
      };
      /** 도리 한 줄을 [-Lneg, Lpos]에서 막히지 않는 가장 긴 구간으로 (끝은 몸채 쪽으로 0.12m 걸침) */
      const doriRun = (y: number, z: number, Lmax: number | [number, number]): [number, number] => {
        const [Ln, Lp] = typeof Lmax === 'number' ? [Lmax, Lmax] : Lmax;
        const r = freeRun((x) => blockedAt(x, y, z), -Ln, Lp);
        if (!r) return [0, 0];
        return [r[0] > -Ln + 1e-3 ? r[0] - 0.12 : r[0], r[1] < Lp - 1e-3 ? r[1] + 0.12 : r[1]];
      };
      /** 끝 sx 쪽에서 추녀선이 높이 z에 있는 x (절댓값) */
      const hipX = (z: number, sx: number) => {
        const az = Math.abs(z);
        if (R.endAt(sx) === 'matbae') return R.ex;
        const rx = R.rxAt(sx), zg = R.zgAt(sx);
        if (az <= zg) return rx;
        return rx + (R.ex - rx) * (az - zg) / (R.ez - zg);
      };
      /** 끝 sx 쪽 도리 끝 한계: 맞배는 풍판 밖으로 조금, 팔작·우진각은 추녀선 안 */
      const endLim = (sx: number, z: number) =>
        R.endAt(sx) === 'matbae' ? R.ex - (straw ? 0 : GABLE_INSET - DORI_PEEK) : Math.min(hipX(z, sx) - 0.25, W / 2 + 0.2);

      // 대들보
      const beamY = Yt + bh / 2;
      xs.forEach((x, i) => {
        addL({
          stage: 'frame', order: base + 100 + i, geom: 'box', mat: 'beam',
          matrix: seg(V(x, beamY, D / 2 + 0.28), V(x, beamY, -D / 2 - 0.28), bwid, bh),
          appear: 'drop', dropH: 1.4,
        });
      });
      // 대공·동자주·종보가 설 자리 (보가 없는 마루 끝에는 충량을 건다)
      const supports: { x: number }[] = xs.filter((x) => Math.abs(x) <= R.rxAt(x) + 0.05).map((x) => ({ x }));
      for (const sx of [-1, 1]) {
        const x = sx * Math.min(R.rxAt(sx), W / 2);
        if (!supports.some((p) => Math.abs(p.x - x) < 0.3)) {
          supports.push({ x });
          addL({
            stage: 'frame', order: base + 150 + (sx > 0 ? 1 : 0), geom: 'box', mat: 'beam',
            matrix: seg(V(x, beamY, D / 2), V(x, beamY, -D / 2), bwid * 0.85, bh * 0.85),
            appear: 'drop', dropH: 1.4,
          });
        }
      }
      const yRidge = yD(0);
      let kingBase = beamY + bh / 2;
      if (fiveBeam) {
        const zm = D / 4;
        const yM = yD(zm);
        const jongTop = yM - rd;
        const jongH = bh * 0.8;
        const jongY = jongTop - jongH / 2;
        supports.forEach((sp, i) => {
          if (jongTop - jongH > kingBase + 0.05) {
            for (const sz of [1, -1]) {
              addL({
                stage: 'frame', order: base + 200 + i * 2 + (sz > 0 ? 0 : 1), geom: 'box', mat: 'beam',
                matrix: seg(V(sp.x, kingBase, sz * zm), V(sp.x, jongTop - jongH, sz * zm), 0.2, 0.2),
                appear: 'drop', dropH: 1,
              });
            }
          }
          addL({
            stage: 'frame', order: base + 250 + i, geom: 'box', mat: 'beam',
            matrix: seg(V(sp.x, jongY, zm + 0.2), V(sp.x, jongY, -zm - 0.2), bwid * 0.85, jongH),
            appear: 'drop', dropH: 1.2,
          });
        });
        for (const sz of [1, -1]) {
          const [x0, x1] = doriRun(yM, sz * zm, [endLim(-1, zm), endLim(1, zm)]);
          if (x1 - x0 > 0.3) dori(V(x0, yM, sz * zm), V(x1, yM, sz * zm), 500 + (sz > 0 ? 0 : 1));
        }
        kingBase = jongTop;
      }
      supports.forEach((sp, i) => {
        const top = yRidge - rd;
        if (top - kingBase < 0.05) return;
        if (blockedAt(sp.x, yRidge, 0)) return;
        addL({
          stage: 'frame', order: base + 300 + i, geom: 'box', mat: 'beam',
          matrix: seg(V(sp.x, kingBase, 0), V(sp.x, top, 0), 0.24, 0.3),
          appear: 'drop', dropH: 1,
        });
      });
      // 종도리 — 몸채의 것을 올리는 순간이 '상량'
      // 종도리 끝: 맞배는 풍판 밖으로 조금, 팔작은 합각 판 안에서 끝난다 (초가는 이엉이 덮어 그대로)
      const rLof = (sx: number) => {
        const rh = R.rxAt(sx);
        return R.endAt(sx) === 'matbae' ? R.ex - (straw ? 0 : GABLE_INSET - DORI_PEEK) : straw ? Math.max(rh, 0.4) + 0.12 : Math.max(rh - 0.1, 0.3);
      };
      const [r0, r1] = doriRun(yRidge, 0, [rLof(-1), rLof(1)]);
      if (r1 - r0 > 0.3) dori(V(r0, yRidge, 0), V(r1, yRidge, 0), 900 - mi * 0.5, mi === 0 ? 'sangryang' : undefined);
    });
  }

  // ─────────────────────────── 6. 서까래 ───────────────────────────
  {
    roofs.forEach((R, ri) => {
      R.hips.forEach(([corner, top], i) => {
        const mid = corner.clone().lerp(top, 0.5);
        if (roofSet.hidden(ri, mid)) return;
        // 추녀는 바깥 귀에만 — 다른 지붕에 덮인 귀(회첨 안쪽·날개채가 붙은 쪽)에는 없다 (처마 밖으로 튀어나오지 않게)
        const lc = R.toLocal(corner.clone());
        if (multi && R.cornerW[R.cornerIdx(lc.x, lc.z)] === 0) return;
        const dir = corner.clone().sub(top).normalize();
        // 추녀: 귀 들림을 따라 휘어 오른다 (곧은 한 토막이면 가운데가 휜 처마 면 위로 뚫고 나왔다)
        const end = corner.clone().addScaledVector(dir, straw ? 0.02 : 0.1);
        const ts = straw ? [0, 1] : [0, 0.45, 0.7, 0.88, 1];
        const pts = ts.map((t) => R.base(top.clone().lerp(end, t), -0.14));
        for (let k = 0; k + 1 < pts.length; k++) {
          add({
            stage: 'rafters', order: ri * 4 + i, geom: straw ? 'log' : 'box', mat: 'wood',
            matrix: seg(pts[k], pts[k + 1].clone().addScaledVector(dir, k + 2 < pts.length ? 0.03 : 0), 0.22, 0.26), appear: 'slide', slide: dir.clone().multiplyScalar(-1.2),
          });
        }
      });
      /** 다른 지붕에 덮여 추녀를 걸지 않은 귀인가 */
      const noHip = (p: THREE.Vector3) => multi && R.hips.some(([c]) => { const l = R.toLocal(c.clone()); return c.distanceTo(p) < 0.05 && R.cornerW[R.cornerIdx(l.x, l.z)] === 0; });
      const sp = straw ? 0.48 : 0.36;
      /**
       * 선자연 (조사 R11): 들린 바깥 귀 가까이의 서까래는 나란하지 않고 추녀 뒤 한 점(귀 기둥 위 추녀 자리)으로 모인다.
       * 귀에서 처마를 따라 내민 길이 × fanReach 안쪽 서까래가 대상. 초가는 나란히 그대로
       */
      const fanLen = s.overhang * TILE_ROOF_SHAPE.fanReach;
      const multiHiddenCorner = (i: number, p: THREE.Vector3) => multi && roofSet.hidden(i, p);
      const fanFocus = (f: RoofFace, u: number): THREE.Vector3 | null => {
        if (straw) return null;
        const c = R.point(f, u, 0);
        const h = R.hips.find(([corner]) => corner.distanceTo(c) < 0.05);
        if (!h) return null;
        const lc = R.toLocal(h[0].clone());
        if (R.cornerW[R.cornerIdx(lc.x, lc.z)] === 0) return null;
        const planLen = Math.hypot(h[1].x - h[0].x, h[1].z - h[0].z);
        return h[0].clone().lerp(h[1], Math.min(0.9, (s.overhang * Math.SQRT2) / planLen));
      };
      /** 겹처마: 서까래는 처마 끝에서 bS 안쪽에서 끝나고, 그 앞은 네모난 부연이 서까래 위에 겹쳐 내민다 */
      const bS = eaves.buyeon ? TILE_ROOF_SHAPE.buyeonLen : 0;
      const bLap = TILE_ROOF_SHAPE.buyeonLap, bSz = TILE_ROOF_SHAPE.buyeonSize;
      /** 부연 한 개: 기준면 위 점 열(처마 끝 → 안쪽)을 따라 서까래 윗면 바로 아래에 네모 각재 */
      const buyeon = (pts: THREE.Vector3[], f: RoofFace, order: number, tint: number) => {
        const q = pts.map((p) => R.base(p.clone().addScaledVector(f.normal, -bSz / 2 - 0.003), 0));
        for (let k = 0; k + 1 < q.length; k++) {
          add({
            stage: 'rafters', order, geom: 'box', mat: 'wood',
            matrix: seg(q[k + 1], q[k], bSz, bSz, f.normal), tint: tint * 1.04,
            appear: 'slide', slide: f.up.clone().multiplyScalar(0.6),
          });
        }
      };
      /** 면 좌표에서 경사 위치 sv의 가로 범위 [u0, u1] (추녀선에서 잘린 처마 띠) */
      const uRange = (f: RoofFace, sv: number): [number, number] | null => {
        const us: number[] = [];
        const P = f.poly2;
        for (let i = 0; i < P.length; i++) {
          const [u0, s0] = P[i], [u1, s1] = P[(i + 1) % P.length];
          if ((s0 - sv) * (s1 - sv) > 0 || s0 === s1) continue;
          us.push(u0 + ((u1 - u0) * (sv - s0)) / (s1 - s0));
        }
        return us.length < 2 ? null : [Math.min(...us), Math.max(...us)];
      };
      R.faces.forEach((f, fi) => {
        const n = Math.floor(f.eaveLen / sp);
        const start = (f.eaveLen - (n - 1) * sp) / 2;
        const foci = [fanFocus(f, 0), fanFocus(f, f.eaveLen)];
        const fanN = { a: 0, b: 0 };
        for (let c = 0; c < n; c++) {
          const u = start + c * sp;
          const r = R.sRange(f, u);
          if (!r || r[1] < 0.3) continue;
          if (roofSet.hidden(ri, R.point(f, u, 0.05))) continue;
          const centerRank = Math.round(Math.abs(u - f.eaveLen / 2) / sp);
          const tint = 0.92 + jitter(0.08);
          const fk = u < fanLen && foci[0] ? 0 : f.eaveLen - u < fanLen && foci[1] ? 1 : -1;
          if (fk >= 0) {
            // 선자연: 처마 점 → 추녀 뒤 초점 (끝은 초점 조금 앞에서 멈춰 겹치지 않게). 두 점 다 이 면 위라 선분도 면 위
            const B = R.point(f, u, 0), F = foci[fk]!;
            const out = B.clone().sub(F).normalize();
            const P = (t: number) => R.base(B.clone().lerp(F, t).addScaledVector(f.normal, -rr).addScaledVector(out, t <= 0 ? 0.06 : 0), 0);
            const D = B.distanceTo(F);
            const tb = Math.min(0.5, bS / D);
            const ts = [tb, tb + (0.82 - tb) * 0.3, tb + (0.82 - tb) * 0.62, 0.82];
            fanN[fk === 0 ? 'a' : 'b']++;
            if (bS > 0) {
              // 선자 부연: 선자연과 같은 방향으로 처마 끝까지
              const lp = (t: number) => B.clone().lerp(F, t).addScaledVector(out, t <= 0 ? 0.04 : 0);
              buyeon([lp(0), lp(tb * 0.5), lp(tb + bLap / D)], f, 10 + centerRank * 8 + fi + ri * 4, tint);
            }
            for (let q = 0; q + 1 < ts.length; q++) {
              add({
                stage: 'rafters', order: 10 + centerRank * 8 + fi + ri * 4, geom: 'cyl8', mat: 'wood',
                matrix: seg(P(ts[q + 1]), P(ts[q]), rr * 2, rr * 2, f.normal), tint,
                appear: 'slide', slide: f.up.clone().multiplyScalar(1.1),
              });
            }
            continue;
          }
          // 다른 지붕 밑으로 들어가는 곳에서 끊는다
          let sMax = r[1] - 0.03;
          if (multi && roofSet.hidden(ri, R.point(f, u, sMax))) {
            let lo = 0, hi = sMax;
            for (let k = 0; k < 12; k++) {
              const mid = (lo + hi) / 2;
              if (roofSet.hidden(ri, R.point(f, u, mid))) hi = mid; else lo = mid;
            }
            sMax = lo;
            if (sMax < 0.3) continue;
          }
          // 초가 ㄱ자의 이어진 바깥 처마: 귀가 옆채 지붕에 덮여 추녀가 없으면, 짧은 서까래를 도리 너머까지 늘여 건다
          if (straw && sMax < STRAW_JACK_MIN && noHip(u < f.eaveLen / 2 ? R.point(f, 0, 0) : R.point(f, f.eaveLen, 0))) sMax = STRAW_JACK_MIN;
          const at = (sv: number) => R.base(R.point(f, u, sv).addScaledVector(f.normal, -rr).addScaledVector(f.up, sv <= 0 ? -0.06 : 0), 0);
          // 기와: 휜 단면(R.warp)·귀 들림을 따라 늘 몇 토막으로 (곧은 한 토막이면 가운데가 휜 면 위로 뚫고 나온다)
          const s0 = Math.min(bS, sMax * 0.5);
          const ss = straw ? [sMax, 0] : [sMax, s0 + (sMax - s0) * 0.6, s0 + (sMax - s0) * 0.27, s0];
          if (s0 > 0) buyeon([R.point(f, u, 0).addScaledVector(f.up, -0.04), R.point(f, u, s0 * 0.5), R.point(f, u, s0 + bLap)], f, 10 + centerRank * 8 + fi + ri * 4, tint);
          for (let q = 0; q + 1 < ss.length; q++) {
            add({
              stage: 'rafters', order: 10 + centerRank * 8 + fi + ri * 4, geom: straw ? 'log' : 'cyl8', mat: 'wood',
              matrix: seg(at(ss[q]), at(ss[q + 1]), rr * 2, rr * 2, f.normal), tint,
              appear: 'slide', slide: f.up.clone().multiplyScalar(1.1),
            });
          }
        }
        // 검사: 들린 귀마다 선자연이 적어도 2개
        for (const [k, key] of [[0, 'a'], [1, 'b']] as const) if (foci[k] && !multiHiddenCorner(ri, foci[k]!)) { rc.fanCorners++; if (fanN[key] < 2) { rc.fanMissing++; rcNote(`선자연 없음 ${ri}`); } }
        // 평고대 (조사 R6): 서까래 끝을 처마를 따라 잇는 각재 — 들린 귀까지 휘어 오른다. 다른 지붕에 덮인 곳은 없다
        if (!straw) {
          const pg = TILE_ROOF_SHAPE.pyeonggodae;
          const N = Math.max(2, Math.ceil(f.eaveLen / 0.5));
          const at = (u: number) => R.base(R.point(f, u, 0).addScaledVector(f.up, -0.035).addScaledVector(f.normal, -pg / 2 - 0.005), 0);
          for (let q = 0; q < N; q++) {
            const u0 = (f.eaveLen * q) / N, u1 = (f.eaveLen * (q + 1)) / N;
            if (multi && roofSet.hidden(ri, R.point(f, (u0 + u1) / 2, 0.05))) continue;
            add({
              stage: 'rafters', order: 900 + ri * 40 + fi * 8, geom: 'box', mat: 'wood',
              matrix: seg(at(u0), at(u1), pg, pg, f.normal), tint: 0.85, appear: 'fade',
            });
          }
          // 겹처마: 서까래 끝을 잇는 초매기 (부연 끝의 평고대는 위의 이매기)
          const ur = bS > 0 ? uRange(f, bS) : null;
          if (ur && ur[1] - ur[0] > 0.3) {
            const N2 = Math.max(2, Math.ceil((ur[1] - ur[0]) / 0.5));
            const at2 = (u: number) => R.base(R.point(f, u, bS).addScaledVector(f.up, 0.03).addScaledVector(f.normal, -pg / 2 - bSz - 0.006), 0);
            for (let q = 0; q < N2; q++) {
              const u0 = ur[0] + ((ur[1] - ur[0]) * q) / N2, u1 = ur[0] + ((ur[1] - ur[0]) * (q + 1)) / N2;
              if (multi && roofSet.hidden(ri, R.point(f, (u0 + u1) / 2, bS + 0.05))) continue;
              add({
                stage: 'rafters', order: 920 + ri * 40 + fi * 8, geom: 'box', mat: 'wood',
                matrix: seg(at2(u0), at2(u1), pg, pg, f.normal), tint: 0.82, appear: 'fade',
              });
            }
          }
        }
      });
    });
  }

  // ─────────────────────────── 7. 벽 (칸 채움) ───────────────────────────
  // 칸마다 구멍(양쪽 기둥 안쪽 면 × 하방 윗면 ~ 창방 밑면)을 구하고, 꼭 한 가지로만 채운다.
  // 채움은 구멍에 정확히 맞고(틈·겹침 없음), 하방·상인방·문얼굴보다 WALL.setback만큼 들어간다. 치수는 data/wallJoint
  const wd = wallDims(s);
  const bays: BayFill[] = [];
  {
    const finish: MatKey = s.walls.finish === 'plaster' ? 'plaster' : 'clay';
    const plank = s.walls.finish === 'plank';
    const { beamT, fillT, ySill, y0, y1 } = wd;
    const k1 = s.scale;
    /** 문얼굴 겉면 (벽면 가운데에서) */
    const face = beamT / 2;
    type Side = { o: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3; f: Facade };
    type Hole = [number, number, number, number];
    let oSill = 0, oLintel = 3000, oLath = 10000, oClay = 20000, oWin = 40000;
    const wb = s.wallBase;
    const yBaseTop = wb ? y0 + wb.height : y0;
    const courseH = wb?.course ?? 0.2;
    const nCourse = wb ? Math.max(1, Math.round(wb.height / courseH)) : 0;
    const oStone = Array.from({ length: nCourse }, (_, c) => 5000 + c * 800);
    const at = (sd: Side, along: number, y: number, off = 0) =>
      sd.o.clone().addScaledVector(sd.t, along).addScaledVector(sd.n, off).setY(y);

    /** 지금 채우는 칸 (검사용 표식) */
    let bay: BayFill | undefined;
    type BoxOpt = Omit<PartInput, 'stage' | 'geom' | 'mat' | 'matrix' | 'order'> & { off?: number };
    /** 벽면 위 상자: [왼쪽, 오른쪽, 아래, 위] × 두께 (off = 벽 가운데에서 바깥으로) */
    const box = (sd: Side, order: number, mat: MatKey, role: JointRole, r: Hole, t: number, o: BoxOpt) => {
      if (r[1] - r[0] < 1e-4 || r[3] - r[2] < 1e-4) return;
      const { off = 0, ...rest } = o;
      add({
        stage: 'walls', order, geom: 'box', mat, joint: bay && { bay: bay.id, role },
        matrix: boxBasis(at(sd, (r[0] + r[1]) / 2, (r[2] + r[3]) / 2, off), sd.t, sd.n, r[1] - r[0], r[3] - r[2], t), ...rest,
      });
    };
    /** 살 무늬 판 (두께 없음) */
    const panel = (sd: Side, r: Hole, off: number, pattern: LatticePattern) => add({
      stage: 'walls', order: oWin++, geom: 'panel', mat: 'lattice', pattern, joint: bay && { bay: bay.id, role: 'leaf' },
      matrix: boxBasis(at(sd, (r[0] + r[1]) / 2, (r[2] + r[3]) / 2, off), sd.t, sd.n, r[1] - r[0], r[3] - r[2], 1), appear: 'fade',
    });
    /** 이 칸을 무엇으로 채웠는지 적는다. 두 번 채우면 경고 */
    const fillAs = (kind: string) => {
      if (!bay) return;
      bay.fills.push(kind);
      if (bay.fills.length > 1) console.warn(`[벽 맞물림] ${def.id}/${L.variant.id} ${bay.id}: 한 칸을 두 번 채움 (${bay.fills.join(', ')})`);
    };

    // 기와집 창호 (openingStyle 'gentry'): 분합문·머름·살문·쌍창·교창·바라지문 — 살 무늬는 텍스처 판
    const gentry = s.gentry;
    const GO = OPENING.gentry, PO = OPENING.plain;
    const gOpt = def.visual.gentryOpenings ?? {};
    const doorPat: LatticePattern = gOpt.roomDoor ?? 'ttisal';
    const inCells = (cs: { x0: number; x1: number; z0: number; z1: number }[], p: THREE.Vector3) =>
      cs.some((c) => p.x > c.x0 && p.x < c.x1 && p.z > c.z0 && p.z < c.z1);
    const useBehind = (sd: Side, along: number) => {
      const p = at(sd, along, 0, -0.45);
      return L.rooms.find((r) => r && inCells(r.cells, p))?.use;
    };
    const inNumaru = (sd: Side, along: number) => !!L.numaru && inCells(L.numaru.cells, at(sd, along, 0, -0.45));
    let oMeo = 36000;

    L.facades.forEach((f, fi) => {
      const len = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
      const sd: Side = {
        f,
        o: V(f.a[0], 0, f.a[1]),
        t: V((f.b[0] - f.a[0]) / len, 0, (f.b[1] - f.a[1]) / len),
        n: V(f.n[0], 0, f.n[1]),
      };
      const base = { o: f.a, t: [sd.t.x, sd.t.z] as P2, n: f.n };
      bay = undefined;
      // 문설주: 기둥 없는 칸 경계 (하방 밑 ~ 상인방 밑)
      f.posts?.forEach((p, i) => {
        if (p !== 'stud') return;
        bay = { id: `${fi}:p${i}`, name: f.name, kind: 'stud', fills: [], hole: [f.cuts[i] - wd.stud, f.cuts[i] + wd.stud, ySill, y1], ...base, posts: ['stud', 'stud'] };
        box(sd, oSill++, 'wood', 'post', [f.cuts[i] - wd.stud, f.cuts[i] + wd.stud, ySill, y1], beamT, { appear: 'rise', dropH: 0.5 });
      });
      for (let i = 0; i < f.kinds.length; i++) {
        const kind = f.kinds[i];
        const [a0, a1] = baySpan(s, f, i);
        const mid = (a0 + a1) / 2;
        bay = { id: `${fi}:${i}`, name: `${f.name}#${i}`, kind, fills: [], hole: [a0, a1, y0, y1], ...base, posts: [f.posts?.[i] ?? 'pillar', f.posts?.[i + 1] ?? 'pillar'] };
        bays.push(bay);
        if (kind === 'open') {
          // 대청 정면의 트인 칸: 기와집이면 네 짝 분합문 (닫힘 — 사람이 오면 접혀 열린다 / 데이터로 들어 올려 둔 모습)
          if (gentry && !f.interior && useBehind(sd, mid) === 'hall' && !inNumaru(sd, mid) && !(L.gate && inCells([L.gate], at(sd, mid, 0, -0.45)))) {
            const h0 = ySill + GO.bunhapSill;
            bay.hole = [a0, a1, h0, y1];
            box(sd, oSill++, 'woodDark', 'beam', [a0, a1, ySill, h0], beamT, { appear: 'drop', dropH: 0.6 });
            fillAs('bunhap');
            if (gOpt.bunhap === 'lifted') liftedDoors(sd, a0, a1);
            else bunhap(sd, a0, a1, h0);
          } else fillAs('open');
          continue;
        }
        // 고막이: 하방 밑 (띄운 바닥이면 없음). 기둥 자리는 주춧돌 속으로 들어간다
        if (!s.raisedFloor) {
          const g = WALL.underfill;
          box(sd, oSill++, straw ? g.choga : g.tile, 'underfill', [f.cuts[i], f.cuts[i + 1], fH, ySill], beamT - 2 * g.inset, { tint: 0.82 + jitter(0.05), appear: 'rise', dropH: 0.2 });
        }
        // 하방(문지방)
        box(sd, oSill++, 'woodDark', 'beam', [a0, a1, ySill, y0], beamT, { collide: `w:${f.name}:${i}`, appear: 'drop', dropH: 0.6 });
        // 칸막이 상인방: 바깥 벽의 창방 자리 (보 밑까지)
        if (f.interior) box(sd, oLintel++, 'beam', 'beam', [a0, a1, y1, Yt], beamT, { appear: 'drop', dropH: 0.4 });
        if (kind === 'lifted') { fillAs('lifted'); liftedDoors(sd, a0, a1); continue; }
        if (kind === 'low') { fillAs('low'); lowWall(sd, a0, a1); continue; }
        // 기와집: 대청 뒷벽은 두 짝 널판문(바라지문)
        const baraji = gentry && !f.interior && f.name === 'back' && (kind === 'window' || kind === 'wall') && useBehind(sd, mid) === 'hall';
        const ok: BayKind | 'baraji' = baraji ? 'baraji' : kind;
        const rubble = !!wb && (kind === 'wall' || kind === 'window');
        const open = openingRect(s, ok, a0, a1, rubble ? yBaseTop : y0);
        fillAs(open ? ok : plank ? 'plank' : 'wall');
        // 창호 자리를 뺀 나머지를 조각으로 (서로 맞닿기만 한다)
        const rects: Hole[] = [];
        if (!open) rects.push([a0, a1, y0, y1]);
        else {
          const [p0, p1, q0, q1] = open;
          rects.push([a0, p0, y0, y1], [p1, a1, y0, y1], [p0, p1, y0, q0], [p0, p1, q1, y1]);
        }
        // 한 칸의 흙벽은 같은 밝기 (조각 이음매가 보이지 않게)
        const tint = 0.96 + jitter(0.04);
        for (const [r0, r1, h0, h1] of rects) {
          if (r1 - r0 < 1e-3 || h1 - h0 < 1e-3) continue;
          if (rubble && h0 < yBaseTop) {
            const top = Math.min(h1, yBaseTop);
            rubbleWall(sd, [r0, r1, h0, top]);
            if (h1 > top + 1e-3) mudWall(sd, [r0, r1, top, h1], tint);
          } else if (plank) plankWall(sd, [r0, r1, h0, h1]);
          else mudWall(sd, [r0, r1, h0, h1], tint);
        }
        if (open) { if (gentry) gentryOpening(sd, open, ok); else addOpening(sd, open, kind, i); }
      }
      bay = undefined;
      // 현판: 개방 칸 위 처마 밑
      if (f.name === 'front' && s.openBays?.signboard) {
        const k = f.kinds.findIndex((x) => x === 'lifted' || x === 'open');
        if (k >= 0) {
          const mid = (f.cuts[k] + f.cuts[k + 1]) / 2;
          const c = at(sd, mid, Yt + 0.3, pr + 0.2);
          const m = new THREE.Matrix4().makeBasis(sd.t, UP, sd.n);
          m.premultiply(new THREE.Matrix4().makeRotationAxis(sd.t, 0.12));
          const board = (w: number, h: number, d: number, off: number, mat: MatKey, order: number) => {
            const mm = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, off)).multiply(new THREE.Matrix4().makeScale(w, h, d));
            mm.setPosition(c.clone().addScaledVector(sd.n, off));
            add({ stage: 'complete', order, geom: 'box', mat, matrix: mm, appear: 'drop', dropH: 0.6, timed: true, stagger: 0.2 });
          };
          board(1.7, 0.66, 0.07, 0, 'signboard', 0);
          board(1.46, 0.44, 0.02, 0.04, 'ridgePlaster', 1);
          board(1.2, 0.08, 0.02, 0.055, 'signboard', 2);
        }
      }
    });
    bay = undefined;

    // 칸막이: 정면 칸 경계마다 뒷벽에서 앞쪽까지 낮은 널 칸막이 (자재 창고) — 널은 기둥 사이에만 끼운다
    if (s.stalls) {
      const m = L.masses[0];
      const st = s.stalls;
      const zb = m.rect.z0 + wd.post, zf = m.rect.z1 - (st.front ?? 0.3);
      const g0 = fH, pw = 0.06;
      m.lines.slice(1, -1).forEach((x, i) => {
        if (st.at && !st.at.includes(i)) return;
        const id = `stall:${i}`;
        const zm = (zb + zf) / 2;
        for (const z of [zf, zm]) {
          add({
            stage: 'walls', order: oSill++, geom: 'box', mat: 'wood', collide: id,
            matrix: boxAt(x, g0 + (st.height + 0.08) / 2, z, pw * 2, st.height + 0.08, pw * 2),
            appear: 'rise', dropH: 0.5,
          });
        }
        const nB = Math.max(2, Math.round(st.height / 0.22));
        for (let k = 0; k < nB; k++) {
          const y = g0 + 0.1 + (k + 0.5) * ((st.height - 0.1) / nB);
          const tint = 0.86 + jitter(0.1);
          for (const [z0, z1] of [[zb, zm - pw], [zm + pw, zf - pw]]) {
            add({
              stage: 'walls', order: oWin++, geom: 'box', mat: 'rawWood', collide: id,
              matrix: boxAt(x, y, (z0 + z1) / 2, 0.05, (st.height - 0.1) / nB - 0.03, z1 - z0),
              tint, appear: 'drop', dropH: 0.3,
            });
          }
        }
      });
    }

    /** 흙벽: 외엮기(욋가지) → 흙 바르기 (아래에서 위로) */
    function mudWall(sd: Side, r: Hole, tint: number, t = fillT) {
      const [r0, r1, h0, h1] = r;
      const lath = Math.min(0.035, t * 0.4);
      const nV = Math.max(1, Math.floor((r1 - r0) / 0.17));
      for (let k = 0; k < nV; k++) {
        const al = r0 + (r1 - r0) * (k + 0.5) / nV;
        box(sd, oLath++, 'lath', 'core', [al - lath / 2, al + lath / 2, h0, h1], lath, { tint: 0.9 + jitter(0.1), appear: 'grow', growAxis: 'y', pivot: at(sd, al, h0), buried: true });
      }
      const nH = Math.max(1, Math.round((h1 - h0) / 0.45));
      for (let k = 0; k < nH; k++) {
        const y = h0 + (h1 - h0) * (k + 0.5) / nH;
        box(sd, oLath++, 'lath', 'core', [r0, r1, y - lath / 2, y + lath / 2], lath * 0.7, { appear: 'fade', buried: true });
      }
      box(sd, oClay++, finish, 'fill', r, t, { tint, appear: 'grow', growAxis: 'y', pivot: at(sd, (r0 + r1) / 2, h0) });
    }

    /** 판벽: 두꺼운 세로 널빤지를 빈틈없이 세우고 (아래에서 위로) 겉에 띠장 두 줄을 덧댄다 */
    function plankWall(sd: Side, r: Hole) {
      const [r0, r1, h0, h1] = r;
      const n = Math.max(1, Math.round((r1 - r0) / 0.24));
      const w = (r1 - r0) / n;
      for (let k = 0; k < n; k++) {
        const al = r0 + w * k;
        box(sd, oClay++, k % 3 === 1 ? 'woodDark' : 'wood', 'fill', [al, al + w, h0, h1], fillT, { tint: 0.82 + jitter(0.1), appear: 'grow', growAxis: 'y', pivot: at(sd, al + w / 2, h0) });
      }
      if (h1 - h0 < 0.6) return;
      const B = WALL.band;
      for (const f of [0.22, 0.78]) {
        const y = h0 + (h1 - h0) * f;
        box(sd, oWin++, 'woodDark', 'trim', [r0, r1, y - B.h / 2, y + B.h / 2], B.t, { off: fillT / 2 + B.t / 2, appear: 'fade' });
      }
    }

    /** 낮은 흙벽: 하방 위 허리 높이까지 외를 엮고 흙을 바른 뒤 위에 널 한 장을 얹는다 (위는 트임) */
    function lowWall(sd: Side, a0: number, a1: number) {
      const h1 = Math.min(y1, y0 + s.lowWall);
      if (bay) bay.hole = [a0, a1, y0, h1 + 0.06];
      mudWall(sd, [a0, a1, y0, h1], 0.96 + jitter(0.04));
      box(sd, oWin++, 'woodDark', 'fill', [a0, a1, h1, h1 + 0.06], beamT, { appear: 'drop', dropH: 0.3 });
    }

    /** 막돌 쌓기: 가운데 흙심을 채우고, 크기가 조금씩 다른 돌을 켜마다 엇갈려 놓는다 */
    function rubbleWall(sd: Side, r: Hole) {
      const [a0, a1, h0, h1] = r;
      box(sd, oStone[0]++, 'clay', 'fill', r, fillT, { tint: 0.7, appear: 'rise', dropH: 0.2 });
      const depth = 2 * (wd.post - WALL.setback) - 0.03;
      const n = Math.max(1, Math.round((h1 - h0) / courseH));
      for (let c = 0; c < n; c++) {
        const yc = h0 + (c + 0.5) * ((h1 - h0) / n);
        const h = ((h1 - h0) / n) * (0.9 + jitter(0.05));
        let u = a0 - (c % 2 ? 0.18 : 0);
        while (u < a1 - 0.05) {
          const w = 0.3 + rand() * 0.22;
          const u0 = Math.max(a0, u), u1 = Math.min(a1, u + w);
          if (u1 - u0 > 0.06) {
            box(sd, oStone[Math.min(c, nCourse - 1)]++, 'fieldstone', 'stone', [u0 + 0.008, u1 - 0.008, yc - h / 2, yc + h / 2], depth - Math.abs(jitter(0.03)),
              { off: jitter(0.012), tint: 0.8 + jitter(0.14), appear: 'drop', dropH: 0.3 });
          }
          u += w;
        }
      }
    }

    /** 문얼굴: 구멍 가장자리에 맞춘 테두리 (선대는 통으로, 가로대는 그 사이). 안쪽 자리를 돌려준다 */
    function frame(sd: Side, o: Hole, fw: number, sill: boolean): Hole {
      const [p0, p1, q0, q1] = o;
      const B: BoxOpt = { tint: gentry ? 0.78 : 1, appear: 'fade' };
      box(sd, oWin++, 'woodDark', 'frame', [p0, p0 + fw, q0, q1], beamT, B);
      box(sd, oWin++, 'woodDark', 'frame', [p1 - fw, p1, q0, q1], beamT, B);
      box(sd, oWin++, 'woodDark', 'frame', [p0 + fw, p1 - fw, q1 - fw, q1], beamT, B);
      if (sill) box(sd, oWin++, 'woodDark', 'frame', [p0 + fw, p1 - fw, q0, q0 + fw], beamT, B);
      return [p0 + fw, p1 - fw, sill ? q0 + fw : q0, q1 - fw];
    }

    function addOpening(sd: Side, o: Hole, kind: BayKind, bayNo: number) {
      const [i0, i1, j0, j1] = frame(sd, o, PO.frame * k1, kind === 'window' || kind === 'vent');
      // 살창: 세로 나무살만 (창호지 없음 — 바람이 통한다)
      if (kind === 'vent') {
        const nb = Math.max(3, Math.round((i1 - i0) / 0.12));
        for (let k = 1; k < nb; k++) {
          const x = i0 + (i1 - i0) * k / nb;
          box(sd, oWin++, 'woodDark', 'leaf', [x - 0.025, x + 0.025, j0, j1], Math.min(0.05, fillT), { appear: 'fade' });
        }
        return;
      }
      // 여닫이 문: 문짝(창호지·살)은 경첩(i0 쪽)을 축으로 바깥(n)으로 열린다
      if (kind === 'door') doorTag = hinge(sd, bayNo, i0, false);
      // 판벽 건물의 문: 두꺼운 널문 + 띠쇠 + 큰 자물쇠
      if (plank && kind === 'door') {
        const t = Math.min(0.07, fillT);
        const nP = Math.max(3, Math.round((i1 - i0) / 0.2));
        for (let k = 0; k < nP; k++) {
          const a = i0 + (i1 - i0) * k / nP, b = i0 + (i1 - i0) * (k + 1) / nP;
          box(sd, oWin++, 'woodDark', 'leaf', [a, b, j0, j1], t, { tint: 0.85 + jitter(0.1), appear: 'fade' });
        }
        for (const f of [0.18, 0.5, 0.82]) {
          const y = j0 + (j1 - j0) * f;
          box(sd, oWin++, 'iron', 'hardware', [i0 + 0.02, i1 - 0.02, y - 0.025, y + 0.025], 0.02, { off: t / 2 + 0.01, appear: 'fade' });
        }
        // 자물쇠: 문 바깥쪽 가운데 높이, 열쇠 고리와 몸통
        const yl = j0 + (j1 - j0) * 0.5;
        box(sd, oWin++, 'iron', 'hardware', [i1 - 0.22, i1 - 0.02, yl - 0.06, yl + 0.06], 0.07, { off: t / 2 + 0.055, appear: 'fade' });
        box(sd, oWin++, 'iron', 'hardware', [i1 - 0.18, i1 - 0.06, yl + 0.06, yl + 0.15], 0.025, { off: t / 2 + 0.055, appear: 'fade' });
        doorTag = undefined;
        return;
      }
      // 키 큰 분합문은 여러 짝 (사이에 선대, 아래는 널)
      const T = PO.tall;
      const leaves = kind === 'tallDoor' ? Math.max(2, Math.round((i1 - i0) / T.leaf)) : 1;
      const mw = leaves > 1 ? T.mullion : 0;
      const lw = (i1 - i0 - mw * (leaves - 1)) / leaves;
      for (let q = 0; q < leaves; q++) {
        const l0 = i0 + q * (lw + mw), l1 = l0 + lw;
        if (q > 0) box(sd, oWin++, 'woodDark', 'frame', [l0 - mw, l0, j0, j1], beamT, { appear: 'fade' });
        plainLeaf(sd, [l0, l1, j0, j1], kind === 'tallDoor' ? T.board * k1 : 0);
      }
      doorTag = undefined;
    }

    /** 띠살 한 짝: 창호지 + 세로살 촘촘히 + 가로살 세 무리. 아래 board 높이까지는 널 */
    function plainLeaf(sd: Side, r: Hole, board: number) {
      const [l0, l1, h0, h1] = r;
      const pj = h0 + board;
      if (board > 0) box(sd, oWin++, 'woodDark', 'leaf', [l0, l1, h0, pj], Math.min(0.06, fillT), { appear: 'fade' });
      box(sd, oWin++, 'paper', 'leaf', [l0, l1, pj, h1], 0.012, { appear: 'fade' });
      if (gentry) { panel(sd, [l0, l1, pj, h1], 0.02, doorPat); return; }
      const bt = 0.018, o1 = 0.006 + bt / 2;
      const nV = Math.max(3, Math.round((l1 - l0) / s.lattice));
      for (let k = 1; k < nV; k++) {
        const al = l0 + (l1 - l0) * k / nV;
        box(sd, oWin++, 'lattice', 'lattice', [al - 0.011, al + 0.011, pj, h1], bt, { off: o1, appear: 'fade' });
      }
      const hh = h1 - pj;
      const gap = Math.min(0.035, hh * 0.055);   // 낮은 창은 가로살 무리를 좁혀 문얼굴을 뚫지 않게
      for (const g of [0.12, 0.5, 0.88]) for (const d of [-gap, 0, gap]) {
        const y = THREE.MathUtils.clamp(pj + hh * g + d, pj + 0.013, h1 - 0.013);
        box(sd, oWin++, 'lattice', 'lattice', [l0, l1, y - 0.011, y + 0.011], bt, { off: o1 + 0.006, appear: 'fade' });
      }
    }

    /** 머름: 문·창 아래 낮은 나무 판벽 — 위 머름중방 + 머름동자(짧은 세로 기둥) 사이마다 판 */
    function meoreum(sd: Side, p0: number, p1: number, h0: number, h: number) {
      const rail = 0.07, dw = 0.06;
      const n = Math.max(2, Math.round((p1 - p0) / 0.36));
      const top = h0 + h - rail;
      for (let k = 0; k < n; k++) {
        const c0 = p0 + (p1 - p0) * k / n, c1 = p0 + (p1 - p0) * (k + 1) / n;
        box(sd, oMeo++, 'wood', 'fill', [k ? c0 + dw / 2 : c0, k < n - 1 ? c1 - dw / 2 : c1, h0, top], fillT, { tint: 0.78, appear: 'rise', dropH: 0.2 });
        if (k) box(sd, oMeo++, 'woodDark', 'frame', [c0 - dw / 2, c0 + dw / 2, h0, top], beamT - 0.012, { tint: 0.9, appear: 'fade' });
      }
      box(sd, oMeo++, 'woodDark', 'frame', [p0, p1, top, h0 + h], beamT, { tint: 0.85, appear: 'fade' });
    }

    /** 살문 한 짝: 울거미(테두리) + 뒤에 흰 창호지 + 바깥 살 무늬 판. 궁판이 있으면 아래 1/3은 나무 판 */
    function salLeaf(sd: Side, r: Hole, pat: LatticePattern, gung = 0) {
      const c = OPENING.clearance, b = GO.stile * k1;
      const c0 = r[0] + c, c1 = r[1] - c, h0 = r[2] + c, h1 = r[3] - c;
      const t = Math.min(0.06, beamT - 0.02);
      const bar = (a: number, bb: number, ya: number, yb: number) => box(sd, oWin++, 'woodDark', 'leaf', [a, bb, ya, yb], t, { tint: 0.82, appear: 'fade' });
      const x0 = c0 + b, x1 = c1 - b;
      bar(c0, x0, h0, h1); bar(x1, c1, h0, h1); bar(x0, x1, h1 - b, h1); bar(x0, x1, h0, h0 + b);
      let s0 = h0 + b;
      if (gung > 0) {
        const gy = h0 + (h1 - h0) * gung;
        box(sd, oWin++, 'wood', 'leaf', [x0, x1, s0, gy - b / 2], 0.035, { tint: 0.75, appear: 'fade' });
        bar(x0, x1, gy - b / 2, gy + b / 2);
        s0 = gy + b / 2;
      }
      box(sd, oWin++, 'paper', 'leaf', [x0, x1, s0, h1 - b], 0.012, { off: -0.008, appear: 'fade' });
      panel(sd, [x0, x1, s0, h1 - b], 0.012, pat);
    }

    /** 살문을 폭에 맞춰 두 짝 또는 외짝으로. swing이면 여닫이 */
    function salPair(sd: Side, r: Hole, pat: LatticePattern, bayNo?: number) {
      const [i0, i1, h0, h1] = r;
      const pair = i1 - i0 >= (GO.pairMin - 2 * GO.frame) * k1;
      const im = (i0 + i1) / 2;
      if (bayNo !== undefined) doorTag = hinge(sd, bayNo, i0, false);
      salLeaf(sd, [i0, pair ? im : i1, h0, h1], pat);
      if (pair) {
        if (bayNo !== undefined) doorTag = hinge(sd, bayNo, i1, true);
        salLeaf(sd, [im, i1, h0, h1], pat);
      }
      doorTag = undefined;
    }

    /** 문 번호와 경첩 (여닫이 — 바깥으로 열린다) */
    function hinge(sd: Side, bayNo: number, at0: number, flip: boolean): PartSpec['door'] | undefined {
      const id = L.entries.findIndex((en) => en.facade === sd.f.name && en.bay === bayNo && Math.abs((en.p[0] - sd.o.x) * sd.n.x + (en.p[1] - sd.o.z) * sd.n.z) < 0.05
        && (en.p[0] - sd.o.x) * sd.t.x + (en.p[1] - sd.o.z) * sd.t.z > sd.f.cuts[bayNo] && (en.p[0] - sd.o.x) * sd.t.x + (en.p[1] - sd.o.z) * sd.t.z < sd.f.cuts[bayNo + 1]);
      if (id < 0) return undefined;
      const h = at(sd, at0, 0);
      const sg = -Math.sign(sd.t.x * sd.n.z - sd.t.z * sd.n.x || 1);
      return { id, hx: h.x, hz: h.z, sign: flip ? -sg : sg };
    }

    /** 기와집 문·창 (머름 → 문얼굴 → 문짝·살 판 → 교창) */
    function gentryOpening(sd: Side, o: Hole, kind: BayKind | 'baraji') {
      const [p0, p1, q0, q1] = o;
      const fw = GO.frame * k1;
      const bayNo = Number(bay!.id.split(':')[1]);
      if (kind === 'tallDoor' || kind === 'vent') { addOpening(sd, o, kind, bayNo); return; }
      const hM = (kind === 'door' ? GO.door.meoreum : kind === 'window' ? GO.window.meoreum : GO.baraji.meoreum) * k1;
      meoreum(sd, p0, p1, q0, hM);
      const inn = frame(sd, [p0, p1, q0 + hM, q1], fw, false);
      const [i0, i1, h0, h1] = inn;
      if (kind === 'door') {
        // 문상방 위 교창: 가로로 긴 작은 살창 (빛이 든다)
        const yT = h1 - GO.door.gyochang * k1 - fw;
        box(sd, oWin++, 'woodDark', 'frame', [i0, i1, yT, yT + fw], beamT, { tint: 0.78, appear: 'fade' });
        box(sd, oWin++, 'paper', 'leaf', [i0, i1, yT + fw, h1], 0.012, { off: -0.008, appear: 'fade' });
        panel(sd, [i0, i1, yT + fw, h1], 0.012, 'gyochang');
        salPair(sd, [i0, i1, h0, yT], doorPat, bayNo);
        return;
      }
      if (kind === 'window') { salPair(sd, inn, 'yongja'); return; }
      // 바라지문: 대청 뒷벽 두 짝 널판문 (낮은 머름 위, 쇠고리 손잡이)
      const im = (i0 + i1) / 2, c = OPENING.clearance, t = Math.min(0.06, fillT);
      for (const [c0, c1] of [[i0 + c, im - c], [im + c, i1 - c]]) {
        const n = 3;
        for (let k = 0; k < n; k++) {
          box(sd, oWin++, 'wood', 'leaf', [c0 + (c1 - c0) * k / n, c0 + (c1 - c0) * (k + 1) / n, h0 + c, h1 - c], t, { tint: 0.7 + jitter(0.06), appear: 'fade' });
        }
        for (const f2 of [0.2, 0.8]) {
          const y = h0 + (h1 - h0) * f2;
          box(sd, oWin++, 'woodDark', 'trim', [c0 + 0.02, c1 - 0.02, y - 0.035, y + 0.035], 0.02, { off: t / 2 + 0.01, appear: 'fade' });
        }
        const hx = c0 < im - 0.1 ? im - 0.1 : im + 0.1, hy = h0 + (h1 - h0) * 0.5;
        add({
          stage: 'walls', order: oWin++, geom: 'cyl8', mat: 'iron',
          matrix: seg(at(sd, hx, hy, t / 2), at(sd, hx, hy, t / 2 + 0.03), 0.09, 0.09), appear: 'fade',
        });
      }
    }

    /** 분합문 (닫힘): 네 짝 큰 문, 아래 1/3 궁판 + 위 촘촘한 정자살. 왼쪽 두 짝·오른쪽 두 짝이 각각 접혀 열린다 */
    function bunhap(sd: Side, a0: number, a1: number, h0: number) {
      const fw = GO.frame * k1;
      const bayNo = Number(bay!.id.split(':')[1]);
      box(sd, oWin++, 'woodDark', 'frame', [a0, a1, y1 - fw, y1], beamT, { tint: 0.78, appear: 'fade' });
      const lw = (a1 - a0) / 4;
      for (let k = 0; k < 4; k++) {
        doorTag = hinge(sd, bayNo, k < 2 ? a0 : a1, k >= 2);
        salLeaf(sd, [a0 + k * lw, a0 + (k + 1) * lw, h0, y1 - fw], 'jeongja', 0.33);
      }
      doorTag = undefined;
    }

    /** 들어열개: 분합문을 접어 들쇠에 걸어 올린 모습 (칸이 활짝 열려 안쪽 대청이 보인다) */
    function liftedDoors(sd: Side, a0: number, a1: number) {
      const yP = Yt - 0.42;
      const dep = 0.95, off = face + 0.02;
      const leaves = Math.max(2, Math.round((a1 - a0) / 0.75));
      const lw = (a1 - a0) / leaves;
      const flat = (mat: MatKey, c0: number, c1: number, y: number, h: number, d: number, back: number) => add({
        stage: 'walls', order: oWin++, geom: 'box', mat,
        matrix: boxBasis(at(sd, (c0 + c1) / 2, y, -back), sd.t, sd.n, c1 - c0, h, d), appear: 'fade',
      });
      for (let k = 0; k < leaves; k++) {
        const c0 = a0 + k * lw + 0.02, c1 = c0 + lw - 0.04;
        for (const layer of [0, 1]) {
          const y = yP - layer * 0.075;
          flat('woodDark', c0, c1, y, 0.06, dep, dep / 2 + off);                                  // 문짝 테두리
          flat('paper', c0 + 0.05, c1 - 0.05, y - 0.0335, 0.007, dep - 0.1, dep / 2 + off);      // 아랫면 창호지
        }
        for (let q = 1; q < 4; q++) flat('lattice', c0 + 0.03, c1 - 0.03, yP - 0.12, 0.015, 0.02, off + (dep * q) / 4);
      }
      // 들쇠: 서까래에서 내려온 쇠고리
      for (const u of [a0 + 0.3, a1 - 0.3]) {
        const top = at(sd, u, Yt - 0.05, -dep - 0.05), bot = at(sd, u, yP - 0.2, -dep - 0.05);
        add({ stage: 'walls', order: oWin++, geom: 'box', mat: 'iron', matrix: seg(bot, top, 0.025, 0.025), appear: 'fade' });
      }
    }

    // 맞배: 측면 박공벽
    if (s.roof === 'matbae' && !multi) {
      const m0 = L.masses[0];
      const W = m0.rect.x1 - m0.rect.x0, D = m0.rect.z1 - m0.rect.z0;
      for (const sx of [1, -1]) {
        const yE = Ypp - 2 * rr - 0.02, yR = roof0.H - 2 * rr - 0.02;
        const pts = [V(0, Yt, D / 2), V(0, yE, D / 2), V(0, yR, 0), V(0, yE, -D / 2), V(0, Yt, -D / 2)];
        const g = extrudePolygon(pts, V(1, 0, 0), wd.fillT);
        add({
          stage: 'walls', order: 29000 + (sx > 0 ? 0 : 1), geom: custom(g), mat: finish,
          matrix: new THREE.Matrix4().makeTranslation(sx * W / 2, 0, 0), appear: 'fade',
        });
      }
    }
  }

  // ─────────────── 실내 바닥 (벽 단계: 흙벽 다음, 창호 전) ───────────────
  // 방: 구들장 → 흙 → 장판 / 부엌: 낮은 흙바닥 + 부뚜막·아궁이 / 헛간: 다진 흙. 대청·트인 칸은 마루
  {
    const e = wd.beamT / 2;   // 바닥 끝 = 하방 안쪽 면
    const R = FLOORS.room;
    let oStone = 25000, oEarth = 26000, oPaper = 27000, oKitchen = 28000;
    L.rooms.forEach((rm, g) => {
      if (!rm || rm.use === 'hall') return;
      const r = rm.rect;
      const x0 = r.x0 + e, x1 = r.x1 - e, z0 = r.z0 + e, z1 = r.z1 - e;
      const W = x1 - x0, D = z1 - z0;
      if (W < 0.3 || D < 0.3) return;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (rm.use === 'room') {
        // 구들장: 넓적한 돌을 깔고
        const nx = Math.max(1, Math.round(W / FLOORS.slab)), nz = Math.max(1, Math.round(D / FLOORS.slab));
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const sw = W / nx, sdp = D / nz;
          add({
            stage: 'walls', order: oStone++, geom: 'box', mat: 'ondol',
            matrix: boxAt(x0 + sw * (i + 0.5) + jitter(0.02), fH + R.stone / 2, z0 + sdp * (j + 0.5) + jitter(0.02), sw - 0.04, R.stone, sdp - 0.04, jitter(0.06)),
            tint: 0.85 + jitter(0.12), appear: 'drop', dropH: 0.35,
          });
        }
        // 흙: 두 번에 나눠 바른다
        const hE = R.rise - R.stone - R.paper;
        for (let k = 0; k < 2; k++) {
          add({
            stage: 'walls', order: oEarth++, geom: 'box', mat: 'clay',
            matrix: boxAt(cx, fH + R.stone + (hE * (k + 0.5)) / 2, cz, W, hE * (k + 1) / 2, D),
            tint: 0.88 + k * 0.05, appear: 'rise', dropH: 0.1,
          });
        }
        // 장판: 한 장씩
        const nS = Math.max(1, Math.round(W / 0.9));
        for (let k = 0; k < nS; k++) {
          const sw = W / nS;
          add({
            stage: 'walls', order: oPaper++, geom: 'box', mat: 'jangpan', collide: k === nS - 1 ? `flr:${g}` : undefined,
            matrix: boxAt(x0 + sw * (k + 0.5), fH + R.rise - R.paper / 2, cz, sw - 0.008, R.paper, D - 0.01),
            tint: 0.94 + jitter(0.05), appear: 'fade',
          });
        }
        return;
      }
      // 부엌·헛간: 흙바닥
      const rise = rm.use === 'kitchen' ? FLOORS.kitchen.rise : FLOORS.barn.rise;
      add({
        stage: 'walls', order: oKitchen++, geom: 'box', mat: 'earth', collide: `flr:${g}`,
        matrix: boxAt(cx, fH + rise / 2 + 0.002, cz, W, rise, D),
        tint: rm.use === 'kitchen' ? 0.72 : 0.86, appear: 'fade',
      });
      if (rm.use !== 'kitchen') return;
      const b = budumakOf(L, g);
      if (!b) return;
      const B = FLOORS.kitchen.budumak, A = FLOORS.kitchen.agungi;
      const t = V(b.t[0], 0, b.t[1]), n = V(b.n[0], 0, b.n[1]);
      const c = V(b.c[0], fH + rise, b.c[1]);
      const yaw = Math.atan2(-t.z, t.x);
      // 부뚜막 (흙으로 쌓은 단) + 솥
      add({
        stage: 'walls', order: oKitchen++, geom: 'box', mat: 'clay', collide: `agu:${g}`,
        matrix: boxAt(c.x, c.y + B.h / 2, c.z, B.w, B.h, B.d, yaw), tint: 0.82, appear: 'rise', dropH: 0.3,
      });
      add({
        stage: 'walls', order: oKitchen++, geom: 'cyl8', mat: 'iron',
        matrix: seg(c.clone().setY(c.y + B.h - 0.05), c.clone().setY(c.y + B.h + 0.16), 0.5, 0.5), tint: 0.55, appear: 'drop', dropH: 0.3,
      });
      // 아궁이: 부뚜막 앞면 아래, 돌 테두리와 그을린 구멍 (방 쪽 벽 밑으로 불길이 든다)
      const f = c.clone().addScaledVector(n, B.d / 2 + 0.01);
      add({
        stage: 'walls', order: oKitchen++, geom: 'box', mat: 'fieldstone',
        matrix: boxAt(f.x, c.y + A.h / 2, f.z, A.w, A.h, 0.08, yaw), tint: 0.8, appear: 'fade',
      });
      const hole = f.clone().addScaledVector(n, 0.02);
      add({
        stage: 'walls', order: oKitchen++, geom: 'box', mat: 'hearth',
        matrix: boxAt(hole.x, c.y + A.h * 0.38, hole.z, A.w * 0.55, A.h * 0.6, 0.06, yaw), appear: 'fade',
      });
    });
  }

  // 마루: 동바리(기둥 다음) → 귀틀(흙벽 다음) → 마루널(창호 전) → 댓돌
  generateMaru(ctx, L.maru, fH, L.maruHeight);

  // 굴뚝
  let smoke: THREE.Vector3 | undefined;
  if (L.chimney) {
    const [cx, cz] = L.chimney;
    const secs = [{ h: 0.9, d: 0.62, m: 'fieldstone' as MatKey }, { h: 0.9, d: 0.52, m: 'clay' as MatKey }, { h: 0.8, d: 0.44, m: 'clay' as MatKey }];
    let y = 0;
    secs.forEach((sc, i) => {
      add({
        stage: 'walls', order: 50000 + i, geom: 'cyl8', mat: sc.m,
        matrix: seg(V(cx, y, cz), V(cx, y + sc.h, cz), sc.d, sc.d), tint: 0.95 + jitter(0.05),
        appear: 'rise', dropH: 0.4,
      });
      y += sc.h;
    });
    add({
      stage: 'walls', order: 50010, geom: 'box', mat: 'fieldstone',
      matrix: boxAt(cx, y + 0.06, cz, 0.6, 0.12, 0.6, 0.4), appear: 'drop', dropH: 0.5,
    });
    smoke = V(cx, y + 0.3, cz);
  }

  // ─────────────────────────── 8. 지붕 ───────────────────────────
  {
    const nDeck = 5;
    for (let k = 0; k < nDeck; k++) {
      const y0 = Ye + (H - Ye) * k / nDeck, y1 = Ye + (H - Ye) * (k + 1) / nDeck;
      add({
        stage: 'roof', order: k, geom: custom(roofSet.band({ y0, y1, bottom: 0, topLow: 0.045, topHigh: 0.045, coverTop: false, coverBottom: false, withBottom: true })),
        mat: 'deck', appear: 'fade', tint: 0.95 + (k % 2) * 0.05,
      });
    }
    // 적심: 개판 위 서까래 사이를 메우는 굵은 나무 토막 (기와집만 — 보토에 묻힌다)
    if (!straw) {
      for (let k = 0; k < 4; k++) {
        const y0 = Ye + (H - Ye) * k / 4, y1 = Ye + (H - Ye) * (k + 1) / 4;
        add({
          stage: 'roof', order: 5 + k, geom: custom(roofSet.band({ y0, y1, bottom: 0.045, topLow: 0.075, topHigh: 0.075, coverTop: true, coverBottom: false })),
          mat: 'woodDark', appear: 'rise', dropH: 0.12, buried: true, tint: 0.8,
        });
      }
    }
    const nSoil = 4;
    for (let k = 0; k < nSoil; k++) {
      const y0 = Ye + (H - Ye) * k / nSoil, y1 = Ye + (H - Ye) * (k + 1) / nSoil;
      add({
        stage: 'roof', order: 10 + k, geom: custom(roofSet.band({ y0, y1, bottom: 0.045, topLow: 0.1, topHigh: 0.1, coverTop: true, coverBottom: false })),
        mat: 'soil', appear: 'rise', dropH: 0.15, buried: true,
      });
    }
    if (straw) strawRoof();
    else tileRoof();
  }

  function strawRoof() {
    const th = L.vary.straw * s.thatch;
    const courses = Math.max(5, Math.round((H - Ye) / 0.3));
    const dy = (H - Ye) / courses;
    for (let c = 0; c < courses; c++) {
      const y0 = Ye + dy * c - (c === 0 ? 0 : 0.02), y1 = Ye + dy * (c + 1);
      const low = (c === 0 ? 0.58 : 0.4) * th;
      add({
        stage: 'roof', order: 100 + c, geom: custom(roofSet.band({ y0, y1, bottom: 0.1, topLow: 0.1 + low, topHigh: 0.1 + 0.33 * th, coverTop: true, coverBottom: true })),
        mat: 'thatch', tint: 0.94 + (c % 2) * 0.07 + jitter(0.02), appear: 'drop', dropH: 0.5,
      });
    }
    // 용마름: 다른 지붕과 만나는 끝은 늘이지 않는다
    roofs.forEach((R, ri) => {
      const yTop = R.H + 0.1 + 0.33 * th + R.curveOffset(R.H);
      // 날개채 용마름은 몸채 지붕 경사면과 만나는 곳에서 끝난다 (그 너머로 이엉 두께만큼 묻힘)
      const full = R.rx + 0.35;
      const run = multi
        ? freeRun((x) => { const p = R.toWorld(V(x, R.H, 0)); return roofs.some((S, j) => j !== ri && S.heightAt(p.x, p.z) > R.H + 0.005); }, -full, full)
        : ([-full, full] as [number, number]);
      if (!run) return;
      const ends = run.map((x, i) => (Math.abs(x) < full - 1e-3 ? x + (i ? 1 : -1) * (0.45 / R.p.pitch) : x));
      add({
        stage: 'roof', order: 200 + ri, geom: 'cyl6', mat: 'thatch',
        matrix: seg(R.toWorld(V(ends[0], yTop - 0.05, 0)), R.toWorld(V(ends[1], yTop - 0.05, 0)), 0.9, 0.55),
        tint: 0.8, appear: 'drop', dropH: 0.8,
      });
    });
    // 새끼줄 그물: 마루에서 처마로
    let o = 300;
    const ropeSp = 0.95 * L.vary.rope;
    roofs.forEach((R, ri) => {
      R.faces.forEach((f) => {
        const n = Math.max(2, Math.floor(f.eaveLen / ropeSp));
        for (let c = 1; c < n; c++) {
          const u = f.eaveLen * c / n;
          const r = R.sRange(f, u);
          if (!r || r[1] < 0.6) continue;
          const ts = [0, 0.25, 0.5, 0.75, 1];
          const bases = ts.map((t) => R.point(f, u, r[1] * (1 - t) + 0.05));
          const pts = bases.map((b, k) => R.cover(b, 0.1 + 0.36 * th + (ts[k] > 0.9 ? 0.1 : 0)));
          let any = false;
          for (let k = 0; k < pts.length - 1; k++) {
            if (multi && roofSet.hidden(ri, bases[k].clone().lerp(bases[k + 1], 0.5))) continue;
            any = true;
            add({
              stage: 'roof', order: o, geom: 'box', mat: 'rope',
              matrix: seg(pts[k], pts[k + 1], 0.035, 0.035, f.normal), tint: 0.75, appear: 'fade',
            });
          }
          if (any) o++;
        }
      });
    });
  }

  /**
   * 기와 (진단 결과에 따라 다시 짬 — docs 결정 기록 '기와지붕 뭉개짐'):
   * 바탕 판(줄 단위, 처마에서 마루로 — 멀면 기와 줄 텍스처) → 암키와(골마다 오목한 기와 한 장씩, 골 바닥은 정점 음영으로 어둡게)
   * → 수키와(골 사이 반원통, 아래에서 위로) → 처마 끝 암막새·수막새 → 내림·추녀마루 → 용마루(여러 켜, 양 끝 들림).
   * 골 수·장 수는 지붕 길이에 맞춘 정수이고 남는 길이는 겹침으로 흡수한다(늘이지 않는다).
   * 여러 지붕(ㄱ·ㄷ자)은 몸체마다 깔되 다른 지붕에 가려진 곳은 건너뛴다.
   */
  function tileRoof() {
    const grainOut: RoofGrain[] = (grain = []);
    const tl = 0.42;      // 기와 한 장 길이 (경사 방향)
    const colSp = 0.3;    // 기와 골 간격 (처마 방향)
    const sinA = (H - Ye) / Math.hypot(H - Ye, roof0.ez - 0);
    const slopeLen = (H - Ye) / sinA;
    const courses = Math.ceil(slopeLen / tl);
    const dyC = (H - Ye) / courses;
    const tileOff = 0.17;
    const fsl = slopeLen / (H - Ye);
    const courseOf = (s0: number) => Math.min(courses - 1, Math.max(0, Math.floor(s0 / fsl / dyC + 1e-6)));
    const tTint = () => 0.96 + jitter(0.04);
    const amkOrder = new Array(courses).fill(1);
    /**
     * 지붕마다 순서 구간: 몸채 지붕(0번)을 다 덮은 뒤 날개채 지붕. 회첨(다른 지붕에 잘린) 기와는 맨 끝 (VALLEY).
     */
    const ROOF_SPAN = 200000;
    const VALLEY = roofs.length * ROOF_SPAN;
    let valleyN = 0;
    roofs.forEach((roof, ri) => {
      for (let c = 0; c < courses; c++) {
        const geo = roofSet.band({ y0: Ye + dyC * c, y1: Ye + dyC * (c + 1) + 0.01, bottom: 0.1, topLow: tileOff, topHigh: tileOff, coverTop: true, coverBottom: true, uvScale: [colSp, tl], roof });
        if (!geo.getAttribute('position')?.count) continue;
        add({
          stage: 'roof', order: ri * ROOF_SPAN + 100 + c * 1000, geom: custom(geo),
          mat: 'tile', tint: 0.9, appear: 'drop', dropH: 0.35, lod: 'slab',
        });
      }
    });
    /** 한 골의 경사 길이 sMax에 깔 기와 [s0, s1] — 정수 장, 길이는 그대로 두고 겹침으로 맞춘다 */
    const along = (sMax: number): [number, number][] => {
      if (sMax < tl * 0.35) return [];
      const n = Math.max(1, Math.ceil(sMax / tl));
      if (n === 1) return [[0, sMax]];
      const step = (sMax - tl) / (n - 1);
      return Array.from({ length: n }, (_, k) => [k * step, k * step + tl] as [number, number]);
    };
    let oS = 30000, o = 70000;
    /**
     * 기와 한 줄을 깔 경사 구간: 줄 너비(u ± hw) 양 끝이 모두 면 안이고 다른 지붕 아래가 아닌 가장 긴 구간.
     * 골짜기(회첨)에서는 다른 지붕을 만나는 곳에서, 추녀에서는 추녀마루 선에서 잘려 한 면의 결이 다른 면으로 넘어가지 않는다.
     */
    /** 마지막 visibleRun이 다른 지붕(회첨)에 잘렸는가 */
    let runCut = false;
    const visibleRun = (roof: Roof, ri: number, f: RoofFace, u: number, hw: number): [number, number] | null => {
      const r0 = roof.sRange(f, u - hw), r1 = roof.sRange(f, u + hw), rc = roof.sRange(f, u);
      if (!r0 || !r1 || !rc) return null;
      const lo = Math.max(r0[0], r1[0], rc[0]), hi = Math.min(r0[1], r1[1], rc[1]);
      runCut = false;
      if (hi - lo < tl * 0.35) return null;
      if (!multi) return [lo, hi];
      const step = 0.06;
      const vis = (s: number) => !roofSet.hidden(ri, roof.point(f, u - hw, s)) && !roofSet.hidden(ri, roof.point(f, u + hw, s)) && !roofSet.hidden(ri, roof.point(f, u, s));
      let best: [number, number] | null = null, st = -1;
      const N = Math.ceil((hi - lo) / step);
      for (let i = 0; i <= N + 1; i++) {
        const sv = Math.min(hi, lo + i * step);
        const ok = i <= N && vis(sv);
        if (ok && st < 0) st = sv;
        if (!ok && st >= 0) {
          const end = Math.min(hi, lo + (i - 1) * step);
          if (!best || end - st > best[1] - best[0]) best = [st, end];
          st = -1;
        }
      }
      if (!best) return null;
      runCut = best[0] > lo + 1e-3 || best[1] < hi - 1e-3;
      // 끝을 이분법으로 다듬는다 (골짜기 선을 표본 간격보다 더 정확히)
      const refine = (inS: number, outS: number) => {
        for (let k = 0; k < 8; k++) { const m = (inS + outS) / 2; if (vis(m)) inS = m; else outS = m; }
        return inS;
      };
      if (best[0] > lo + 1e-6) best[0] = refine(best[0], Math.max(lo, best[0] - step));
      if (best[1] < hi - 1e-6) best[1] = refine(best[1], Math.min(hi, best[1] + step));
      return best[1] - best[0] >= tl * 0.35 ? best : null;
    };
    const grainOf = new Map<RoofFace, { sum: THREE.Vector3; at: THREE.Vector3; n: number; spill: number; roof: Roof; ri: number }>();
    /** 깐 기와 한 장을 결 기록에 더하고, 양 끝이 다른 지붕 아래·면 밖이면 넘침으로 센다 */
    const note = (roof: Roof, ri: number, f: RoofFace, u: number, s0: number, s1: number, hw: number) => {
      let g = grainOf.get(f);
      if (!g) grainOf.set(f, (g = { sum: V(0, 0, 0), at: V(0, 0, 0), n: 0, spill: 0, roof, ri }));
      const a = roof.point(f, u, s0), b = roof.point(f, u, s1);
      g.sum.add(b.clone().sub(a).normalize());
      g.at.add(a).add(b);
      g.n++;
      for (const uu of [u - hw, u + hw]) for (const ss of [s0 + 0.02, s1 - 0.02]) {
        const r = roof.sRange(f, uu);
        const p = roof.point(f, uu, ss);
        if (!r || ss < r[0] - 0.03 || ss > r[1] + 0.03 || (multi && roofs.some((S, j) => j !== ri && S.heightAt(p.x, p.z) > p.y + 0.03))) { g.spill++; return; }
      }
    };
    roofs.forEach((roof, ri) => {
      const rOff = ri * ROOF_SPAN;
      let oEndR = rOff + 60000;
      roof.faces.forEach((f: RoofFace) => {
        // 수키와 줄: 면 양 끝(박공 끝·추녀 끝)에서 같은 거리(edge)만큼 들인 자리부터 같은 간격 — 맞배 박공 끝은 마지막 수키와 줄로 끝난다
        const edge = 0.12;
        const span = Math.max(0, f.eaveLen - 2 * edge);
        const n = Math.max(1, Math.round(span / colSp) + 1);
        const sp = n > 1 ? span / (n - 1) : 0;
        const start = n > 1 ? edge : f.eaveLen / 2;
        const out = f.up.clone().setY(0).normalize().negate();
        // 암키와: 수키와 줄 사이마다
        for (let c = 0; c + 1 < n; c++) {
          const u = start + (c + 0.5) * sp;
          const hw = (sp + 0.05) / 2;
          const run = visibleRun(roof, ri, f, u, hw);
          if (!run) continue;
          const cut = runCut;
          const atEave = run[0] < roof.sRange(f, u)![0] + 0.05;
          along(run[1] - run[0]).forEach(([d0, d1], k, all) => {
            const s0 = run[0] + d0, s1 = run[0] + d1;
            const a = roof.cover(roof.point(f, u, s0), tileOff + 0.06);
            const b = roof.cover(roof.point(f, u, s1), tileOff + 0.06);
            const course = courseOf(s0);
            note(roof, ri, f, u, s0, s1, hw);
            // 회첨에 잘린 줄의 잘린 끝 기와는 맨 마지막에
            const atCut = cut && (k === 0 || k === all.length - 1);
            add({
              stage: 'roof', order: atCut ? VALLEY + valleyN++ : rOff + 100 + course * 1000 + Math.min(998, amkOrder[course]++), geom: 'amkiwa', mat: 'tile',
              matrix: seg(a, b, sp + 0.05, 0.1, f.normal), tint: tTint(), appear: 'drop', dropH: 0.3, lod: 'detail',
            });
            if (k === 0 && atEave && !eaves.wagutoh) {
              // 암막새: 처마 끝에서 아래로 드리운 넓적한 끝 기와 (와구토 처마에는 없다)
              const p0 = a.clone().addScaledVector(out, 0.03);
              add({
                stage: 'roof', order: oEndR++, geom: 'box', mat: 'tileDark',
                matrix: seg(p0.clone().add(V(0, 0.01, 0)), p0.clone().add(V(0, -0.12, 0)), sp - 0.03, 0.045, out), tint: tTint(), appear: 'fade',
              });
            }
          });
        }
        // 수키와: 암키와 이음 위 반원통
        for (let c = 0; c < n; c++) {
          const u = start + c * sp;
          const run = visibleRun(roof, ri, f, u, 0.08);
          if (!run) continue;
          const cut = runCut;
          const atEave = run[0] < roof.sRange(f, u)![0] + 0.05;
          along(run[1] - run[0]).forEach(([d0, d1], k, all) => {
            const s0 = run[0] + d0, s1 = run[0] + d1;
            const a = roof.cover(roof.point(f, u, s0), tileOff + 0.05);
            const b = roof.cover(roof.point(f, u, s1), tileOff + 0.05);
            note(roof, ri, f, u, s0, s1, 0.08);
            const atCut = cut && (k === 0 || k === all.length - 1);
            add({
              stage: 'roof', order: atCut ? VALLEY + valleyN++ : rOff + oS + courseOf(s0) * 400 + (c % 400), geom: 'sukiwa', mat: 'tileDark',
              matrix: seg(a, b, 0.16, 0.26, f.normal), tint: tTint(), appear: 'drop', dropH: 0.35, lod: 'detail',
            });
            if (k === 0 && atEave) {
              const dir = b.clone().sub(a).normalize();
              if (eaves.wagutoh) {
                // 와구토: 수키와 끝 구멍을 흰 회로 막는다 (막새 없이, 끝에서 조금 들여)
                add({
                  stage: 'roof', order: oEndR++, geom: 'cyl8', mat: 'ridgePlaster',
                  matrix: seg(a.clone().addScaledVector(dir, -0.005), a.clone().addScaledVector(dir, 0.04), 0.15, 0.15, f.normal),
                  tint: 1, appear: 'fade',
                });
              } else {
                // 수막새: 수키와 끝을 막는 둥근 기와
                add({
                  stage: 'roof', order: oEndR++, geom: 'cyl8', mat: 'tileDark',
                  matrix: seg(a.clone().addScaledVector(dir, -0.035), a.clone().addScaledVector(dir, 0.015), 0.2, 0.2, f.normal),
                  tint: 0.9, appear: 'fade',
                });
              }
            }
          });
        }
      });
      oS += courses * 400 + 400;
    });
    // 회첨골: 두 지붕 겉면이 같은 높이로 만나는 선(합친 지붕의 오목한 골)을 따라 암키와 골 줄을 기와보다 살짝 낮게 —
    // 양쪽 기와 줄은 이 선에서 비스듬히 잘려(visibleRun) 맞물리고, 골에는 솟은 마루가 없다
    if (multi) {
      const vStep = 0.05;
      for (let i = 0; i < roofs.length; i++) for (let j = i + 1; j < roofs.length; j++) {
        const A = roofs[i], B = roofs[j];
        for (const f of A.faces) for (const g of B.faces) {
          if (f.normal.dot(g.normal) > 0.999) continue;   // 같은 면으로 이어짐 — 골 없음
          const pf = [-f.normal.x / f.normal.y, -f.normal.z / f.normal.y, f.origin.y + (f.normal.x * f.origin.x + f.normal.z * f.origin.z) / f.normal.y];
          const pg = [-g.normal.x / g.normal.y, -g.normal.z / g.normal.y, g.origin.y + (g.normal.x * g.origin.x + g.normal.z * g.origin.z) / g.normal.y];
          const a = pf[0] - pg[0], b = pf[1] - pg[1], c = pf[2] - pg[2];
          const n2 = a * a + b * b;
          if (n2 < 1e-8) continue;
          const p0x = (-a * c) / n2, p0z = (-b * c) / n2;
          const dl = Math.sqrt(n2), dx = -b / dl, dz = a / dl;
          // 두 지붕 처마 사각형을 덮는 범위만 훑는다
          const reach = Math.hypot(A.ex, A.ez) + Math.hypot(B.ex, B.ez) + Math.hypot(A.cx - B.cx, A.cz - B.cz);
          const tc = (A.cx - p0x) * dx + (A.cz - p0z) * dz;
          let run: THREE.Vector3[] = [];
          // 회첨골은 오목한 꺾임: 골 양옆 합친 지붕 높이의 평균이 골보다 높다 (한 면으로 이어진 곳·볼록한 곳은 골이 아님)
          const U = (x: number, z: number) => Math.max(...roofs.map((S) => S.heightAt(x, z)));
          const concave = (x: number, z: number, y: number) => {
            const e = 0.15, ya = U(x - dz * e, z + dx * e), yb = U(x + dz * e, z - dx * e);
            return ya > -Infinity && yb > -Infinity && ya + yb - 2 * y > 0.02;
          };
          const flush = () => {
            if (run.length >= 6) {
              rc.valleyN++;
              // 평면에서 처마와 45도 (조사 R10)
              const ang = THREE.MathUtils.radToDeg(Math.atan2(Math.abs(dz), Math.abs(dx)));
              if (Math.abs(ang - 45) > 6) { rc.valleyAngleBad++; rcNote(`회첨골 ${i}-${j} 각 ${ang.toFixed(0)}도`); }
              const nrm = f.normal.clone().add(g.normal).normalize();
              const nSeg = Math.max(1, Math.round((run.length - 1) * vStep / 0.4));
              for (let q = 0; q < nSeg; q++) {
                const pa = run[Math.round((q / nSeg) * (run.length - 1))], pb = run[Math.round(((q + 1) / nSeg) * (run.length - 1))];
                add({
                  stage: 'roof', order: VALLEY + valleyN++, geom: 'amkiwa', mat: 'tileDark',
                  matrix: seg(A.cover(pa, tileOff + 0.035), A.cover(pb, tileOff + 0.035), 0.34, 0.08, nrm), tint: 0.82, appear: 'drop', dropH: 0.3, lod: 'detail',
                });
              }
              // 멀리서는 기와 텍스처 판 위에 어두운 골 선
              add({
                stage: 'roof', order: VALLEY + valleyN++, geom: 'box', mat: 'tileDark',
                matrix: seg(A.cover(run[0], tileOff + 0.02), A.cover(run[run.length - 1], tileOff + 0.02), 0.28, 0.03, nrm), tint: 0.7, appear: 'fade', lod: 'slab',
              });
            }
            run = [];
          };
          for (let t = tc - reach; t <= tc + reach; t += vStep) {
            const x = p0x + dx * t, z = p0z + dz * t;
            const ha = A.heightAt(x, z), hb = B.heightAt(x, z);
            const yf = pf[0] * x + pf[1] * z + pf[2], yg = pg[0] * x + pg[1] * z + pg[2];
            const ok = ha > -Infinity && hb > -Infinity && Math.abs(ha - yf) < 2e-3 && Math.abs(hb - yg) < 2e-3
              && !roofs.some((S, k) => k !== i && k !== j && S.heightAt(x, z) > ha + 0.004) && concave(x, z, ha);
            if (ok) run.push(V(x, ha, z));
            else flush();
          }
          flush();
        }
      }
    }
    // 결 기록: 면의 물매 방향은 법선에서 따로 구한다 (면 좌표 up을 쓰지 않음) — 월드 위쪽을 면에 투영한 방향
    for (const [f, g] of grainOf) {
      const slope = V(0, 1, 0).addScaledVector(f.normal, -f.normal.y).normalize();
      const tiles = g.sum.clone().normalize();
      grainOut.push({ at: g.at.multiplyScalar(1 / (2 * g.n)), slope, tiles, angle: THREE.MathUtils.radToDeg(slope.angleTo(tiles)), spill: g.spill, n: g.n });
    }
    /**
     * 지붕 R의 겉면 높이 (기와 덮개층 tileOff 기준). 지붕 밖이면 -Infinity.
     * 마루는 제 지붕 면에 앉는다 (박공 끝 내림마루 바깥쪽 밑에 낮은 날개채 지붕이 있어도 그쪽을 따르지 않는다).
     * 마루 밑 채움(착고·부고)의 아랫면과 마루 들뜸 검사가 이 높이를 따른다.
     */
    const surfY = (R: Roof, x: number, z: number): number => {
      // 덮개층은 귀에서 들리며 바깥으로도 밀린다(lift) → 덮개 위 점의 xz가 (x, z)가 되는 기준면 점을 몇 번 되짚어 찾는다
      let bx = x, bz = z, y = -Infinity;
      // 박공 밖으로 내민 마루 끝처럼 지붕 밖이면 지붕 가장자리 안쪽으로 당겨 잰다 (경사는 그대로 이어진다)
      const clampIn = () => {
        const l = R.toLocal(V(bx, 0, bz));
        l.x = THREE.MathUtils.clamp(l.x, -R.ex + 0.005, R.ex - 0.005);
        l.z = THREE.MathUtils.clamp(l.z, -R.ez + 0.005, R.ez - 0.005);
        const w = R.toWorld(l);
        bx = w.x; bz = w.z;
      };
      for (let it = 0; it < 4; it++) {
        if (R.heightAt(bx, bz) === -Infinity) clampIn();
        const h = R.heightExt(bx, bz);
        if (h === -Infinity) return y;
        const c = R.cover(V(bx, h, bz), tileOff);
        y = c.y;
        bx += x - c.x; bz += z - c.z;
      }
      return y;
    };
    /**
     * 합친 지붕 겉면(몸체 지붕마다의 높이 중 가장 높은 것)에서 지붕 ri가 점 q를 덮는가 (같은 높이 = 한 면으로 이어짐도 덮음).
     * 어느 지붕 사각형에도 없는 곳(처마 밖)도 참.
     */
    const ownTop = (ri: number, q: THREE.Vector3) => {
      const h = roofs[ri].heightAt(q.x, q.z);
      const u = Math.max(...roofs.map((S) => S.heightAt(q.x, q.z)));
      if (h === -Infinity) return u === -Infinity;
      return u <= h + 0.004;
    };
    /** 기준면 선분 a-b가 지붕 ri의 볼록한 꺾임인가: 선 양쪽 조금 옆이 모두 지붕 ri 차지 (골·다른 지붕 아래가 아님) */
    const realCrease = (ri: number, a: THREE.Vector3, b: THREE.Vector3) => {
      if (!multi) return true;
      const m = a.clone().lerp(b, 0.5);
      const d = b.clone().sub(a).setY(0);
      if (d.lengthSq() < 1e-8) return true;
      d.normalize();
      const n = V(-d.z, 0, d.x);
      return [1, -1].every((sg) => ownTop(ri, m.clone().addScaledVector(n, 0.15 * sg)));
    };
    /** 마루를 놓을 토막: 볼록한 꺾임이고, 앞 지붕이 같은 꺾임을 이미 놓지 않았을 때 (두 지붕이 한 면으로 이어지는 바깥 귀 추녀마루는 한 번만) */
    const crease = (ri: number, a: THREE.Vector3, b: THREE.Vector3) => {
      if (!realCrease(ri, a, b)) return false;
      const m = a.clone().lerp(b, 0.5);
      const own = roofs[ri].heightAt(m.x, m.z);
      for (let j = 0; j < ri; j++) {
        const hj = roofs[j].heightAt(m.x, m.z);
        if (Math.abs(hj - own) < 0.004 && realCrease(j, a, b) && roofs[j].hips.some(([c, t]) => distToSeg(m, c, t) < 0.05)) return false;
      }
      return true;
    };
    /** 마루 들뜸 검사 표본: 마루 밑면(채움 아랫면) - 지붕 겉면 (m). 양수면 떠 있다 */
    const ridgeGaps: number[] = [];
    let worstGap = -Infinity, worstAt: [number, number, number] = [0, 0, 0], worstTag = '';
    let ridgeTag = '';
    /**
     * 마루 밑 채움 (착고·부고): 마루 선을 따라, 아랫면은 양쪽 지붕 겉면에 닿고(조금 묻힘) 윗면은 마루 선 높이.
     * 단면은 가운데 꼭짓점과 양쪽 끝 세 점이 지붕 겉면을 따라가는 오각형 — 용마루처럼 양쪽으로 흘러내리는 꼭대기,
     * 추녀마루처럼 볼록한 귀, 들어 올린 용마루 끝 어디서든 밑으로 빛이 새는 틈이 없다.
     */
    const seatGeom = (R: Roof, pts: THREE.Vector3[], mask: boolean[], half: number): THREE.BufferGeometry | null => {
      const bury = 0.05;
      const pos: number[] = [];
      const section = (p: THREE.Vector3, dir: THREE.Vector3) => {
        const lat = V(-dir.z, 0, dir.x);
        const yAt = (q: THREE.Vector3) => {
          const y = surfY(R, q.x, q.z);
          return y === -Infinity ? null : y;
        };
        const L = p.clone().addScaledVector(lat, half), Rr = p.clone().addScaledVector(lat, -half);
        const yc = yAt(p) ?? p.y - 0.25;
        const yl = yAt(L) ?? yc, yr = yAt(Rr) ?? yc;
        const top = p.y + 0.02;
        const bot = (y: number) => Math.min(y - bury, top - 0.04);
        return [
          V(L.x, bot(yl), L.z), V(p.x, bot(yc), p.z), V(Rr.x, bot(yr), Rr.z),
          V(Rr.x, top, Rr.z), V(L.x, top, L.z),
        ];
      };
      const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      let any = false;
      for (let k = 0; k + 1 < pts.length; k++) {
        if (!mask[k]) continue;
        const d = pts[k + 1].clone().sub(pts[k]).setY(0);
        if (d.lengthSq() < 1e-6) continue;
        d.normalize();
        const A = section(pts[k], d), B = section(pts[k + 1], d);
        any = true;
        // 끝 막음 + 옆면
        for (const S of [A, B]) { tri(S[0], S[1], S[2]); tri(S[0], S[2], S[3]); tri(S[0], S[3], S[4]); }
        for (let e = 0; e < 5; e++) {
          const e1 = (e + 1) % 5;
          tri(A[e], B[e], B[e1]); tri(A[e], B[e1], A[e1]);
        }
        // 들뜸 검사: 구간 안쪽 표본(1/4·1/2·3/4)에서 채움 아랫면(양 끝 단면을 잇는 선)과 실제 지붕 겉면
        for (const t of [0.25, 0.5, 0.75]) {
          for (const e of [0, 1, 2]) {
            const q = A[e].clone().lerp(B[e], t);
            const y = surfY(R, q.x, q.z);
            if (y === -Infinity) continue;
            ridgeGaps.push(q.y - y);
            if (q.y - y > worstGap) { worstGap = q.y - y; worstAt = [q.x, q.y, q.z]; worstTag = `${ridgeTag} k${k} e${e} t${t}`; }
          }
        }
      }
      if (!any) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return g;
    };
    /**
     * 마루 한 줄: 채움(착고·부고) 위에 양성(회 바름), 적새(암키와 켜)를 여러 겹, 맨 위 수키와 — pts는 마루 밑면 선, mask는 구간별 보이기
     */
    const ridgeStack = (R: Roof, pts: THREE.Vector3[], mask: boolean[], w: number, layers: number, base: number, kind: 'ridge' | 'hip' | 'gable' = 'hip', basePts?: THREE.Vector3[]) => {
      // 검사: 놓인 토막마다 다른 지붕과의 관계 (기준면 점이 있으면 그것으로 — 덮개 점은 들림으로 바깥에 밀려 있다)
      const ri = roofs.indexOf(R);
      const stackTop = 0.15 + layers * 0.075 + 0.16;
      const ref = basePts ?? pts;
      for (let k = 0; k + 1 < pts.length; k++) {
        if (!mask[k] || !multi) continue;
        const m = ref[k].clone().lerp(ref[k + 1], 0.5);
        const own = R.heightAt(m.x, m.z);
        if (own === -Infinity) continue;
        if (kind === 'ridge') {
          for (let j = 0; j < roofs.length; j++) {
            if (j === ri) continue;
            const hj = roofs[j].heightAt(m.x, m.z);
            if (hj === -Infinity) continue;
            const mc = pts[k].clone().lerp(pts[k + 1], 0.5);
            if (hj > own + RIDGE_PAST_TOL && mc.y + stackTop > roofs[j].cover(V(m.x, hj, m.z), tileOff + 0.06).y) { rc.ridgePast++; rcNote(`용마루 ${ri} (${m.x.toFixed(1)}, ${m.z.toFixed(1)})`); break; }
          }
        } else if (!realCrease(ri, ref[k], ref[k + 1])) {
          // 회첨 위·다른 지붕 아래·두 지붕이 한 면으로 이어진 곳(볼록한 꺾임이 아닌 곳)의 마루
          rc.ridgeValley++; rcNote(`${kind === 'hip' ? '추녀마루' : '내림마루'} ${ri} (${m.x.toFixed(1)}, ${m.z.toFixed(1)})`);
        }
      }
      const seat = seatGeom(R, pts, mask, w * 0.6);
      if (seat) add({ stage: 'roof', order: o++ + base, geom: custom(seat), mat: 'tileDark', tint: 0.9, appear: 'rise' });
      const run = (dy: number, ww: number, hh: number, mat: MatKey, geom: 'box' | 'sukiwa', appear: 'rise' | 'drop') => {
        for (let k = 0; k + 1 < pts.length; k++) {
          if (!mask[k]) continue;
          add({ stage: 'roof', order: o++ + base, geom, mat, matrix: seg(pts[k].clone().add(V(0, dy, 0)), pts[k + 1].clone().add(V(0, dy, 0)), ww, hh), tint: geom === 'box' && mat !== 'ridgePlaster' ? tTint() * 0.97 : 1, appear, dropH: 0.25 });
        }
      };
      run(0.05, w * 1.15, 0.16, 'ridgePlaster', 'box', 'rise');
      for (let k = 0; k < layers; k++) run(0.17 + k * 0.075, w * (1 - k * 0.04), 0.07, 'tileDark', 'box', 'drop');
      run(0.15 + layers * 0.075, w * 0.62, 0.16, 'tileDark', 'sukiwa', 'drop');
      return 0.15 + layers * 0.075;
    };
    const hiddenAt = (ri: number, p: THREE.Vector3) => multi && roofSet.hidden(ri, p);
    roofs.forEach((roof, ri) => {
      const rOff = ri * ROOF_SPAN;
      // 박공 + 내림마루 (맞배·팔작 합각) — 덮이지 않은 끝에만 있다 (덮인 끝은 우진각)
      roof.gables.forEach((g) => {
        const gc = g[0].clone().add(g[1]).multiplyScalar(0.5);
        if (hiddenAt(ri, gc.clone().lerp(g[2], 0.3))) return;
        const gcl = gc.clone().lerp(g[2], 0.3);
        if (L.masses.some((o, j) => j !== ri && gcl.x > o.rect.x0 && gcl.x < o.rect.x1 && gcl.z > o.rect.z0 && gcl.z < o.rect.z1)) { rc.coveredGable++; rcNote(`덮인 끝 합각 ${ri}`); }
        const gn = roof.alongZ ? V(0, 0, Math.sign(g[0].z - roof.cz)) : V(Math.sign(g[0].x - roof.cx), 0, 0);
        // 팔작 합각 판 (맞배 박공은 아래에서 박공널 + 풍판/박공벽으로 따로 — 갈색 삼각 면을 두지 않는다)
        if (roof.p.style !== 'matbae') {
          // 합각 판: 위 두 변은 휜 지붕을 따라 (곧은 삼각이면 오목한 면 아래로 파묻히거나 뜬다)
          const NG = 6;
          const side = (a: THREE.Vector3, b: THREE.Vector3) => Array.from({ length: NG + 1 }, (_, q) => roof.cover(a.clone().lerp(b, q / NG), tileOff).addScaledVector(gn, -0.08));
          const up0 = side(g[0], g[2]), up1 = side(g[2], g[1]);
          const pts = [...up0, ...up1.slice(1)];
          add({ stage: 'roof', order: rOff + o++, geom: custom(extrudePolygon(pts, gn, 0.1)), mat: 'woodDark', appear: 'fade' });
          // 박공널 (합각 위 두 변) — 휜 선을 따라 토막으로
          for (const line of [up0, up1]) for (let q = 0; q < NG; q++) {
            add({
              stage: 'roof', order: rOff + o++, geom: 'box', mat: 'woodDark',
              matrix: seg(line[q].clone().addScaledVector(gn, 0.1).add(V(0, 0.12, 0)), line[q + 1].clone().addScaledVector(gn, 0.1).add(V(0, 0.12, 0)), 0.06, 0.32, gn),
              appear: 'fade',
            });
          }
        }
        for (const p of [g[0], g[1]]) {
          // 처마 끝(귀)으로 갈수록 들림이 급해 촘촘히 — 마루 밑이 굽은 지붕 겉면에서 뜨지 않게
          const N = 10;
          const bl = Array.from({ length: N + 1 }, (_, k) => g[2].clone().lerp(p, 1 - (1 - k / N) ** 2));
          const line = bl.map((b) => roof.cover(b, tileOff));
          const mask = bl.slice(0, -1).map((b, k) => crease(ri, b, bl[k + 1]));
          ridgeTag = 'gable'; ridgeStack(roof, line, mask, 0.26, 2, rOff + 5000, 'gable', bl);
        }
      });
      // 추녀마루 (팔작 아래 우진각 부분의 귀, 덮인 끝의 우진각 귀) — 합친 지붕 겉면이 볼록하게 꺾이는 곳에만.
      // 들림이 큰 귀 쪽은 촘촘히
      roof.hips.forEach(([corner, top]) => {
        const N = 10;
        const ts = Array.from({ length: N + 1 }, (_, k) => 1 - (1 - k / N) ** 2);
        const bl = ts.map((t) => top.clone().lerp(corner, t));
        const line = bl.map((b) => roof.cover(b, tileOff));
        const mask = bl.slice(0, -1).map((b, k) => !hiddenAt(ri, b.clone().lerp(bl[k + 1], 0.5)) && crease(ri, b, bl[k + 1]));
        ridgeTag = 'hip'; ridgeStack(roof, line, mask, 0.28, 3, rOff + 5000, 'hip', bl);
      });
      // 용마루: 이 지붕 자신의 꼭대기에서. 우진각 끝(덮인 끝)은 추녀마루가 모이는 점에서 끝나고,
      // 다른 지붕 경사면에 닿는 끝은 교점에서 끝나 경사면에 묻힌다. 합각·박공 끝만 조금 내밀고 용마루곡으로 오르며 망와를 세운다 (조사 R7)
      const RW = (x: number, y: number) => roof.toWorld(V(x, y, 0));
      const k = roof.p.pitch;
      const fullOf = (i: 0 | 1) => roof.rxE[i] + (roof.endE[i] === 'hip' ? 0 : 0.12);
      const full0 = fullOf(0), full1 = fullOf(1);
      const run = multi
        ? freeRun((x) => { const p = RW(x, roof.H); return roofs.some((S, j) => j !== ri && S.heightAt(p.x, p.z) > roof.H + 0.005); }, -full0, full1)
        : ([-full0, full1] as [number, number]);
      if (!run) return;
      const ends = ([0, 1] as const).map((i) => {
        const sx = i === 0 ? -1 : 1;
        const full = i === 0 ? full0 : full1;
        const edge = Math.abs(run[i]);
        const meets = edge < full - 1e-3;
        // 교점에서 끝난다 — 끝 밑면만 몸채 기준면 아래로 조금(RIDGE_PAST_TOL의 절반) 묻어 틈이 없게
        return { sx, meets, free: !meets && roof.endE[i] !== 'hip', L: meets ? edge + (RIDGE_PAST_TOL * 0.5) / k : full };
      });
      const rise = TILE_ROOF_SHAPE.ridgeRise;
      const x0 = ends[0].sx * ends[0].L, x1 = ends[1].sx * ends[1].L;
      const nSeg = Math.max(6, Math.ceil((x1 - x0) / 0.6));
      const xs = Array.from({ length: nSeg + 1 }, (_, i) => x0 + ((x1 - x0) * i) / nSeg);
      const riseAt = (x: number) => {
        const e = x < 0 ? ends[0] : ends[1];
        return e.free ? rise * (Math.abs(x) / e.L) ** 2 : 0;
      };
      const ridgeLine = xs.map((x) => roof.cover(RW(x, roof.H), tileOff).add(V(0, riseAt(x), 0)));
      ridgeTag = 'ridge'; const top = ridgeStack(roof, ridgeLine, new Array(xs.length - 1).fill(true), 0.42, 5, rOff + 20000, 'ridge', xs.map((x) => RW(x, roof.H)));
      for (const e of ends) {
        if (!e.free) continue;
        // 망와: 용마루 끝에 거의 곧게 세운 막새 (바깥으로 조금 기움)
        const end = ridgeLine[e.sx < 0 ? 0 : ridgeLine.length - 1];
        const out = RW(e.sx, 0).sub(RW(0, 0)).normalize();
        const p = end.clone().addScaledVector(out, 0.04).add(V(0, top + 0.12, 0));
        const m = new THREE.Matrix4().makeRotationY(roof.alongZ ? Math.PI / 2 : 0).multiply(new THREE.Matrix4().makeRotationZ(e.sx * -0.14));
        m.scale(V(0.1, 0.44, 0.46));
        m.setPosition(p);
        add({ stage: 'roof', order: rOff + o++ + 20000, geom: 'box', mat: 'tileDark', matrix: m, appear: 'drop', dropH: 0.5 });
      }
    });
    // 맞배 박공 (지붕마다 — 날개채만 맞배일 수도 있다):
    // 박공널 = 지붕 끝 가장자리를 따라 세운 얇은 판. 위는 기와 켜 위, 아래는 서까래 밑까지 덮어 개판·적심·보토·기와 켜의 단면을 가린다.
    // 박공 삼각형은 풍판(지붕 끝선에서 GABLE_INSET 안쪽, 세로 널, 아래 끝 가지런히) 또는 박공벽(기둥선 위 회벽 + 나무 틀)으로 막는다
    /** 두께 th의 띠 판: top·bot 점 열(같은 개수)을 nrm 방향으로 두께를 주어 닫힌 지오메트리로 */
    const boardStrip = (top: THREE.Vector3[], bot: THREE.Vector3[], nrm: THREE.Vector3, th: number) => {
      const pos: number[] = [];
      const off = nrm.clone().multiplyScalar(th / 2);
      const T0 = top.map((p) => p.clone().add(off)), T1 = top.map((p) => p.clone().sub(off));
      const B0 = bot.map((p) => p.clone().add(off)), B1 = bot.map((p) => p.clone().sub(off));
      const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
      for (let q = 0; q + 1 < top.length; q++) {
        quad(B0[q], B0[q + 1], T0[q + 1], T0[q]);
        quad(B1[q + 1], B1[q], T1[q], T1[q + 1]);
        quad(T0[q], T0[q + 1], T1[q + 1], T1[q]);
        quad(B1[q], B1[q + 1], B0[q + 1], B0[q]);
      }
      const e = top.length - 1;
      quad(B1[0], B0[0], T0[0], T1[0]);
      quad(B0[e], B1[e], T1[e], T0[e]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return g;
    };
    roofs.forEach((roof, ri) => {
      if (roof.p.style !== 'matbae') return;
      const k = roof.p.pitch;
      const RWl = (x: number, y: number, z: number) => roof.toWorld(V(x, y, z));
      const otherTop = (p: THREE.Vector3) => Math.max(-Infinity, ...roofs.map((S, j) => {
        if (j === ri) return -Infinity;
        const h = S.heightAt(p.x, p.z);
        return h === -Infinity ? -Infinity : S.cover(V(p.x, h, p.z), tileOff + 0.12).y;
      }));
      for (const sx of [1, -1]) {
        const xo = sx * roof.ex;
        const outN = RWl(sx, 0, 0).sub(RWl(0, 0, 0)).normalize();
        if (hiddenAt(ri, RWl(xo, roof.H - 0.4, 0))) continue;
        // 박공널: 앞·뒤 두 장 (처마 → 용마루)
        for (const sz of [1, -1]) {
          const N = 10;
          const top: THREE.Vector3[] = [], bot: THREE.Vector3[] = [];
          for (let q = 0; q <= N; q++) {
            const z = sz * roof.ez * (1 - q / N) ** 1.4;
            const pb = RWl(xo, roof.H - k * Math.abs(z), z);
            top.push(roof.cover(pb, tileOff + 0.11));
            bot.push(roof.base(pb, -0.2));
          }
          if (hiddenAt(ri, RWl(xo, roof.H - k * roof.ez * 0.5, sz * roof.ez * 0.5))) { rc.edgeOpen++; continue; }
          add({ stage: 'roof', order: ri * ROOF_SPAN + o++ + 20000, geom: custom(boardStrip(top, bot, outN, 0.05)), mat: 'woodDark', appear: 'fade' });
        }
        // 박공 막음
        const yBot = Math.min(roof.Ye, Yt - 0.15);
        if (gableClose === 'wall') {
          const xw = sx * (roof.p.W / 2), zw = roof.p.D / 2;
          const under = (z: number) => roof.warp(roof.H - k * Math.abs(z)) - 0.05;
          // 위 두 변은 휜 지붕 밑을 따라 (곧은 선이면 오목한 지붕을 뚫는다)
          const NW = 6;
          const topL = Array.from({ length: NW + 1 }, (_, q) => { const z = zw * (1 - q / NW); return RWl(xw, under(z) - (q === NW ? 0.06 : 0), z); });
          const topR = Array.from({ length: NW }, (_, q) => { const z = -zw * ((q + 1) / NW); return RWl(xw, under(z), z); });
          const pts = [RWl(xw, Yt, -zw), RWl(xw, Yt, zw), ...topL, ...topR];
          add({ stage: 'roof', order: ri * ROOF_SPAN + o++ + 20000, geom: custom(extrudePolygon(pts, outN, 0.12)), mat: 'plaster', appear: 'fade' });
          const fo = outN.clone().multiplyScalar(0.07);
          const frame = (a: THREE.Vector3, b: THREE.Vector3) => add({ stage: 'roof', order: ri * ROOF_SPAN + o++ + 20000, geom: 'box', mat: 'beam', matrix: seg(a.clone().add(fo), b.clone().add(fo), 0.13, 0.04, outN), appear: 'fade' });
          frame(RWl(xw, Yt + 0.06, -zw), RWl(xw, Yt + 0.06, zw));
          frame(RWl(xw, Yt, 0), RWl(xw, under(0) - 0.06, 0));
          frame(RWl(xw, under(zw), zw), RWl(xw, under(0) - 0.06, 0));
          frame(RWl(xw, under(zw), -zw), RWl(xw, under(0) - 0.06, 0));
        } else {
          // 풍판: 세로 널 — 위끝은 지붕 밑(개판 아래)을 따라, 아래끝은 가지런히. 다른 지붕 위로는 내려가지 않는다
          const xi = sx * (roof.ex - GABLE_INSET);
          const zMax = roof.ez - 0.05;
          const n = Math.max(4, Math.round((2 * zMax) / 0.26));
          const w = (2 * zMax) / n;
          let zSpan = 0, any = false;
          for (let c = 0; c < n; c++) {
            const zc = -zMax + (c + 0.5) * w;
            const top = roof.warp(roof.H - k * (Math.abs(zc) + w / 2)) - 0.07;
            const at = RWl(xi, top, zc);
            const bottom = Math.max(yBot + ((c * 7) % 3) * 0.004, otherTop(at) + 0.02);
            if (top - bottom < 0.12) continue;
            any = true;
            if (bottom < yBot + 0.02 && top > yBot + 0.45) zSpan = Math.max(zSpan, Math.abs(zc) + w / 2);
            add({
              stage: 'roof', order: ri * ROOF_SPAN + o++ + 20000, geom: 'box', mat: 'wood',
              matrix: seg(RWl(xi, bottom, zc), RWl(xi, top, zc), w - 0.012, 0.035, outN), tint: 0.82 + jitter(0.06), appear: 'fade',
            });
          }
          // 띠장: 아래쪽에 가로로 한 줄
          if (zSpan > 0.4) {
            const bo = outN.clone().multiplyScalar(0.035);
            add({
              stage: 'roof', order: ri * ROOF_SPAN + o++ + 20000, geom: 'box', mat: 'woodDark',
              matrix: seg(RWl(xi, yBot + 0.22, -zSpan + 0.1).add(bo), RWl(xi, yBot + 0.22, zSpan - 0.1).add(bo), 0.1, 0.03, outN), appear: 'fade',
            });
          }
          if (!any) { rc.gableOpen++; rcNote(`맞배 박공 ${ri} ${sx > 0 ? '+' : '-'}: 풍판을 달 자리가 없음`); }
        }
      }
    });
    ridgeCheck = { worst: worstTag, worstAt, n: ridgeGaps.length, over: ridgeGaps.filter((g) => g > RIDGE_GAP_TOL).length, max: ridgeGaps.length ? Math.max(...ridgeGaps) : 0 };
  }

  // ─────────────────────────── 비계 ───────────────────────────
  {
    const ring = offsetPolygon(L.outline, () => s.overhang + 0.38);
    const top = Ye + 0.9;
    const corners = ring.map((p) => V(p[0], 0, p[1]));
    const poles: THREE.Vector3[][] = [];
    let o = 0;
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const n = Math.max(1, Math.ceil(a.distanceTo(b) / 2.3));
      const row: THREE.Vector3[] = [];
      for (let k = 0; k <= n; k++) row.push(a.clone().lerp(b, k / n));
      poles.push(row);
    });
    const scaff = (m: THREE.Matrix4) => add({
      stage: 'pillars', order: o++, geom: 'cyl6', mat: 'bamboo', matrix: m,
      tint: 0.9 + jitter(0.1), appear: 'rise', dropH: 0.6, timed: true, removeAt: 'complete',
    });
    let pk = 0;
    poles.forEach((row) => row.slice(0, -1).forEach((p) => {
      scaff(seg(V(p.x + jitter(0.03), 0, p.z), V(p.x, top + jitter(0.1), p.z), 0.09, 0.09));
      parts[parts.length - 1].collide = `scf:${pk++}`;
    }));
    for (let y = 1.4; y < top - 0.2; y += 1.4) {
      poles.forEach((row) => {
        for (let k = 0; k < row.length - 1; k++) scaff(seg(row[k].clone().setY(y), row[k + 1].clone().setY(y), 0.06, 0.06));
      });
    }
    poles.forEach((row) => {
      if (row.length < 2) return;
      scaff(seg(row[0].clone().setY(0.1), row[1].clone().setY(Math.min(top - 0.3, 2.8)), 0.05, 0.05));
    });
    const geo = siteGeom(L, Ye);
    const yPlank = geo.plankY;
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const d = b.clone().sub(a).normalize();
      const inward = V(d.z, 0, -d.x).multiplyScalar(0.25);
      add({
        stage: 'pillars', order: o++, geom: 'box', mat: 'deck',
        matrix: seg(a.clone().add(inward).setY(yPlank), b.clone().add(inward).setY(yPlank), 0.3, 0.04),
        appear: 'drop', dropH: 0.5, timed: true, removeAt: 'complete',
      });
    });
  }

  // 소품
  generateProps(ctx, L.props, opts.seed);

  // 지붕 검사 (기와): 뼈대가 지붕 밖으로 나가거나 지붕을 뚫는가
  if (!straw) {
    const e0 = V(0, -0.5, 0), e1 = V(0, 0.5, 0);
    for (const q of parts) {
      if ((q.stage !== 'frame' && q.stage !== 'rafters') || !['box', 'cyl8', 'log'].includes(q.geom)) continue;
      const a = e0.clone().applyMatrix4(q.matrix), b = e1.clone().applyMatrix4(q.matrix);
      for (const p of [a, b]) {
        const inside = roofs.some((R) => {
          const l = R.toLocal(p.clone());
          const push = R.liftPush(l.x, l.z);
          return Math.abs(l.x) <= R.ex + push + FRAME_OUT_TOL && Math.abs(l.z) <= R.ez + push + FRAME_OUT_TOL;
        });
        if (!inside) { rc.frameOut++; rcNote(`뼈대 ${q.stage}/${q.order} 끝 (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) 지붕 밖`); }
      }
      for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        const p = a.clone().lerp(b, t);
        const top = Math.max(...roofs.map((R) => R.surfaceY(p.x, p.z)));
        if (top > -Infinity && p.y > top + 0.03) { rc.frameThrough++; rcNote(`뼈대 ${q.stage}/${q.order} 지붕 뚫음 (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) ${(p.y - top).toFixed(2)}m`); break; }
      }
    }
    // 단면 물매 (조사 R1): 몸채 앞면 가운데, 처마 끝과 용마루 바로 밑
    const k0 = s.pitch, d = 0.05;
    rc.slopeEave = (k0 * (roof0.warp(roof0.Ye + d) - roof0.warp(roof0.Ye))) / d;
    rc.slopeRidge = (k0 * (roof0.warp(roof0.H) - roof0.warp(roof0.H - d))) / d;
    if (rc.slopeEave > 0.45 || rc.slopeEave < 0.33 || rc.slopeRidge < 0.7) { rc.slopeBad = 1; rcNote(`단면 물매 처마 ${rc.slopeEave.toFixed(2)} 마루 ${rc.slopeRidge.toFixed(2)}`); }
  }

  const Htop = roof0.warp(H);
  const site = L.site;
  return {
    parts,
    geoms,
    smoke,
    top: V(L.center[0], Htop + 1.6, L.center[1]),
    ridge: roof0.toWorld(V(0, Htop + 0.4, 0)),
    heights: {
      body: Ye - fH,
      roof: Htop + (straw ? 0.1 + 0.33 * L.vary.straw * s.thatch + roof0.curveOffset(H) + 0.25 : 0.7) - Ye,
    },
    site,
    layout: L,
    eave: Ye,
    palette,
    pileOrigin: V(site.x0 + 0.45, 0, site.z1 - 0.7),
    grain,
    ridgeCheck,
    bays,
    roofCheck: straw ? undefined : rc,
    roofs,
    floorY: fH,
    roofTops: roofs.map((r) => r.warp(r.H) - Ye),
  };
}

export type { StageId };
