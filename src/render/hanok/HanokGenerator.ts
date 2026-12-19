import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { resolveSpec, siteSize, type BayKind, type BuildingDef, type MatKey } from '../../data/buildings/types';
import type { StageId } from '../../data/stages';
import { boxAt, boxBasis, extrudePolygon, seg, UP } from './geometry';
import { Roof, type RoofFace } from './roof';
import type { HanokModel, PartSpec } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * 파라메트릭 한옥 부재 생성기.
 * 칸 수(footprint)와 지붕 형식만으로 기단·주초·기둥·가구·서까래·벽·지붕 부재를
 * 모두 계산해 단계(stage)와 순서(order)가 붙은 PartSpec 목록을 만든다.
 *
 * 좌표: 건물 로컬, 원점 = 터 중심의 지면(터 닦은 높이), +Z = 정면.
 */
export function generateHanok(def: BuildingDef, opts: { seed: number; padDepth: number }): HanokModel {
  const s = resolveSpec(def);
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
  const add = (p: Omit<PartSpec, 'matrix'> & { matrix?: THREE.Matrix4 }) =>
    parts.push({ ...p, matrix: p.matrix ?? new THREE.Matrix4() });

  const straw = s.roof === 'choga';
  const [nx, nz] = def.footprint;
  const [bw, bd] = s.bay;
  const W = nx * bw, D = nz * bd;
  const xs = Array.from({ length: nx + 1 }, (_, i) => -W / 2 + i * bw);
  const zs = Array.from({ length: nz + 1 }, (_, j) => -D / 2 + j * bd);

  const fH = s.foundation.height;
  const fm = s.foundation.margin;
  const plinthH = 0.22;
  const pr = s.pillarRadius;
  const yBase = fH + plinthH;
  const Yt = yBase + s.pillarHeight;

  // 부재 치수
  const bh = straw ? 0.3 : 0.4;        // 보 높이
  const bwid = straw ? 0.26 : 0.34;    // 보 너비
  const rd = straw ? 0.1 : 0.13;       // 도리 반지름
  const rr = straw ? 0.07 : 0.065;     // 서까래 반지름
  const Ypp = Yt + bh + 2 * rd + 2 * rr;
  const fiveBeam = nz >= 3;            // 5량가 여부

  const site = siteSize(def);
  const roof = new Roof({
    style: s.roof, W, D, Ypp, pitch: s.pitch, overhang: s.overhang,
    lift: s.lift, curve: s.curve, beamXs: xs.map(Math.abs),
  });

  // ─────────────────────────── 1. 터 닦기 ───────────────────────────
  {
    const n = 3;
    const tw = site.w / n, td = site.d / n;
    const depth = opts.padDepth;
    let o = 0;
    // 가운데부터 바깥으로 흙을 고른다
    const cells: [number, number][] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cells.push([i, j]);
    cells.sort((a, b) => Math.hypot(a[0] - 1, a[1] - 1) - Math.hypot(b[0] - 1, b[1] - 1));
    for (const [i, j] of cells) {
      add({
        stage: 'site', order: o++, geom: 'box', mat: 'earth',
        matrix: boxAt(-site.w / 2 + tw * (i + 0.5), 0.02 - depth / 2, -site.d / 2 + td * (j + 0.5), tw + 0.02, depth, td + 0.02),
        tint: 0.95 + jitter(0.05), appear: 'rise', dropH: 0.35,
      });
    }
    // 말뚝과 새끼줄로 기단 경계 표시
    const hx = W / 2 + fm, hz = D / 2 + fm;
    const stakes = [V(-hx, 0, hz), V(0, 0, hz), V(hx, 0, hz), V(hx, 0, 0), V(hx, 0, -hz), V(0, 0, -hz), V(-hx, 0, -hz), V(-hx, 0, 0)];
    stakes.forEach((p, i) => {
      add({
        stage: 'site', order: 100 + i * 2, geom: 'box', mat: 'stake',
        matrix: boxAt(p.x, 0.3, p.z, 0.07, 0.6, 0.07, jitter(0.3)),
        appear: 'drop', dropH: 0.8, removeAt: 'pillars',
      });
      if (i > 0) ropeBetween(stakes[i - 1], p, 100 + i * 2 + 1);
    });
    ropeBetween(stakes[stakes.length - 1], stakes[0], 100 + stakes.length * 2);

    function ropeBetween(a: THREE.Vector3, b: THREE.Vector3, order: number) {
      const A = a.clone().setY(0.48), B = b.clone().setY(0.48);
      add({
        stage: 'site', order, geom: 'box', mat: 'rope',
        matrix: seg(A, B, 0.025, 0.025), appear: 'fade', removeAt: 'pillars',
      });
    }
  }

  // ─────────────────────────── 2. 기단 ───────────────────────────
  {
    const stone = s.foundation.material === 'stone';
    const courses = Math.max(2, Math.round(fH / (stone ? 0.24 : 0.18)));
    const hc = fH / courses;
    const Wf = W + 2 * fm, Df = D + 2 * fm;
    const depth = stone ? 0.42 : 0.38;
    for (let c = 0; c < courses; c++) {
      const y = hc * (c + 0.5);
      let o = c * 1000;
      // 네 변을 따라 돌을 한 개씩 (앞 → 오른쪽 → 뒤 → 왼쪽)
      const sides: { a: THREE.Vector3; b: THREE.Vector3; inset: number }[] = [
        { a: V(-Wf / 2, y, Df / 2 - depth / 2), b: V(Wf / 2, y, Df / 2 - depth / 2), inset: 0 },
        { a: V(Wf / 2 - depth / 2, y, Df / 2 - depth), b: V(Wf / 2 - depth / 2, y, -Df / 2 + depth), inset: 0 },
        { a: V(Wf / 2, y, -Df / 2 + depth / 2), b: V(-Wf / 2, y, -Df / 2 + depth / 2), inset: 0 },
        { a: V(-Wf / 2 + depth / 2, y, -Df / 2 + depth), b: V(-Wf / 2 + depth / 2, y, Df / 2 - depth), inset: 0 },
      ];
      for (const sd of sides) {
        const len = sd.a.distanceTo(sd.b);
        const dir = sd.b.clone().sub(sd.a).normalize();
        let t = c % 2 ? -0.35 : 0;
        while (t < len - 0.05) {
          const L = stone ? 0.9 + rand() * 0.6 : 0.45 + rand() * 0.4;
          const t0 = Math.max(0, t), t1 = Math.min(len, t + L);
          t += L;
          if (t1 - t0 < 0.15) continue;
          const mid = sd.a.clone().addScaledVector(dir, (t0 + t1) / 2);
          const yaw = Math.atan2(-dir.z, dir.x) + (stone ? 0 : jitter(0.08));
          const hJ = stone ? 0 : jitter(0.03);
          add({
            stage: 'foundation', order: o++, geom: 'box', mat: stone ? 'stone' : 'fieldstone',
            matrix: boxAt(mid.x, mid.y + hJ / 2, mid.z, t1 - t0 - 0.03, hc - 0.012 + hJ, depth + (stone ? 0 : jitter(0.06)), yaw),
            tint: 0.86 + rand() * 0.22, appear: 'drop', dropH: 0.6,
          });
        }
      }
      // 속채움 흙
      add({
        stage: 'foundation', order: c * 1000 + 900, geom: 'box', mat: 'fill',
        matrix: boxAt(0, y - 0.004, 0, Wf - depth * 1.6, hc - 0.01, Df - depth * 1.6),
        tint: c === courses - 1 ? 1.12 : 1, appear: 'rise', dropH: hc,
      });
    }
    // 계단 / 댓돌
    if (s.steps) {
      for (let k = 0; k < courses; k++) {
        const h = fH * (courses - k) / courses;
        const zc = Df / 2 + (k + 0.5) * 0.34;
        add({
          stage: 'foundation', order: 9000 + k, geom: 'box', mat: 'stone',
          matrix: boxAt(0, h / 2, zc, 2.2, h, 0.34), tint: 0.95 + jitter(0.05), appear: 'drop', dropH: 0.5,
        });
      }
    } else {
      add({
        stage: 'foundation', order: 9000, geom: 'box', mat: 'fieldstone',
        matrix: boxAt(xs[1] - bw / 2, 0.12, Df / 2 + 0.3, 0.9, 0.24, 0.5, jitter(0.1)),
        tint: 0.95, appear: 'drop', dropH: 0.5,
      });
    }
  }

  // ─────────────────────── 3·4. 주춧돌과 기둥 ───────────────────────
  const perim: THREE.Vector3[] = [];
  for (let i = 0; i <= nx; i++) perim.push(V(xs[i], 0, D / 2));
  for (let j = nz - 1; j >= 0; j--) perim.push(V(W / 2, 0, zs[j]));
  for (let i = nx - 1; i >= 0; i--) perim.push(V(xs[i], 0, -D / 2));
  for (let j = 1; j < nz; j++) perim.push(V(-W / 2, 0, zs[j]));

  perim.forEach((p, i) => {
    add({
      stage: 'plinth', order: i, geom: 'plinth', mat: 'fieldstone',
      matrix: boxAt(p.x, fH + plinthH / 2, p.z, pr * 4 + jitter(0.04), plinthH, pr * 4 + jitter(0.04), rand() * 3),
      tint: 0.9 + jitter(0.08), appear: 'drop', dropH: 0.9,
    });
    // 기둥: 바깥쪽으로 누운 채 주춧돌을 축으로 일으켜 세운다
    const out = V(p.x, 0, p.z).normalize();
    const axis = new THREE.Vector3().crossVectors(UP, out).normalize();
    add({
      stage: 'pillars', order: i, geom: 'cyl8', mat: 'wood',
      matrix: seg(V(p.x, yBase, p.z), V(p.x, Yt, p.z), pr * 2, pr * 2),
      tint: 0.94 + jitter(0.06), appear: 'tilt',
      pivot: V(p.x, yBase, p.z), axis, angle: 1.25,
    });
  });

  // ─────────────────────────── 5. 가구 ───────────────────────────
  {
    // 창방: 기둥머리를 둘러 잇는다
    perim.forEach((p, i) => {
      const q = perim[(i + 1) % perim.length];
      add({
        stage: 'frame', order: i, geom: 'box', mat: 'beam',
        matrix: seg(V(p.x, Yt - 0.15, p.z), V(q.x, Yt - 0.15, q.z), 0.16, 0.28),
        appear: 'drop', dropH: 1.2,
      });
    });

    const dori = (a: THREE.Vector3, b: THREE.Vector3, order: number, tag?: 'sangryang') =>
      add({
        stage: 'frame', order, geom: straw ? 'log' : 'cyl8', mat: 'wood',
        matrix: seg(a, b, rd * 2, rd * 2), tint: 0.97 + jitter(0.04), appear: 'drop', dropH: 1.5, tag,
      });

    const yDori = (z: number) => Ypp + s.pitch * (D / 2 - Math.abs(z)) - 2 * rr - rd;
    const ridgeHalf = roof.rx;
    const hipX = (z: number) => {
      // 그 z에서 지붕이 덮는 x 한계 (추녀선)
      const az = Math.abs(z);
      if (s.roof === 'matbae') return roof.ex;
      if (az <= roof.zg) return roof.rx;
      return roof.rx + (roof.ex - roof.rx) * (az - roof.zg) / (roof.ez - roof.zg);
    };

    // 대들보
    const beamY = Yt + bh / 2;
    xs.forEach((x, i) => {
      add({
        stage: 'frame', order: 100 + i, geom: 'box', mat: 'beam',
        matrix: seg(V(x, beamY, D / 2 + 0.28), V(x, beamY, -D / 2 - 0.28), bwid, bh),
        appear: 'drop', dropH: 1.4,
      });
    });

    // 대공·동자주·종보가 설 자리: 마루 범위 안의 보 + 마루 끝 (보가 없으면 충량을 건다)
    const supports: { x: number; onBeam: boolean }[] = xs
      .filter((x) => Math.abs(x) <= ridgeHalf + 0.05)
      .map((x) => ({ x, onBeam: true }));
    for (const sx of [-1, 1]) {
      const x = sx * Math.min(ridgeHalf, W / 2);
      if (!supports.some((p) => Math.abs(p.x - x) < 0.3)) {
        supports.push({ x, onBeam: false });
        add({
          stage: 'frame', order: 150 + (sx > 0 ? 1 : 0), geom: 'box', mat: 'beam',
          matrix: seg(V(x, beamY, D / 2), V(x, beamY, -D / 2), bwid * 0.85, bh * 0.85),
          appear: 'drop', dropH: 1.4,
        });
      }
    }

    // 주심도리 (팔작·우진각은 네 면을 두른다)
    const yP = yDori(D / 2);
    const xEnd = s.roof === 'matbae' ? roof.ex : W / 2 + 0.18;
    dori(V(-xEnd, yP, D / 2), V(xEnd, yP, D / 2), 400);
    dori(V(xEnd, yP, -D / 2), V(-xEnd, yP, -D / 2), 401);
    if (s.roof !== 'matbae') {
      dori(V(W / 2, yP, D / 2 + 0.18), V(W / 2, yP, -D / 2 - 0.18), 402);
      dori(V(-W / 2, yP, -D / 2 - 0.18), V(-W / 2, yP, D / 2 + 0.18), 403);
    }

    const yRidge = yDori(0);
    let kingBase = beamY + bh / 2;
    if (fiveBeam) {
      // 5량가: 중도리를 동자주가 받치고, 그 위에 종보를 건다
      const zm = D / 4;
      const yM = yDori(zm);
      const jongTop = yM - rd;
      const jongH = bh * 0.8;
      const jongY = jongTop - jongH / 2;
      supports.forEach((sp, i) => {
        if (jongTop - jongH > kingBase + 0.05) {
          for (const sz of [1, -1]) {
            add({
              stage: 'frame', order: 200 + i * 2 + (sz > 0 ? 0 : 1), geom: 'box', mat: 'beam',
              matrix: seg(V(sp.x, kingBase, sz * zm), V(sp.x, jongTop - jongH, sz * zm), 0.2, 0.2),
              appear: 'drop', dropH: 1,
            });
          }
        }
        add({
          stage: 'frame', order: 250 + i, geom: 'box', mat: 'beam',
          matrix: seg(V(sp.x, jongY, zm + 0.2), V(sp.x, jongY, -zm - 0.2), bwid * 0.85, jongH),
          appear: 'drop', dropH: 1.2,
        });
      });
      for (const sz of [1, -1]) {
        const lim = Math.min(hipX(zm) - 0.25, s.roof === 'matbae' ? roof.ex : W / 2 + 0.2);
        dori(V(-lim, yM, sz * zm), V(lim, yM, sz * zm), 500 + (sz > 0 ? 0 : 1));
      }
      kingBase = jongTop;
    }
    // 대공
    supports.forEach((sp, i) => {
      const top = yRidge - rd;
      if (top - kingBase < 0.05) return;
      add({
        stage: 'frame', order: 300 + i, geom: 'box', mat: 'beam',
        matrix: seg(V(sp.x, kingBase, 0), V(sp.x, top, 0), 0.24, 0.3),
        appear: 'drop', dropH: 1,
      });
    });
    // 종도리 — 이것을 올리는 것이 '상량'
    const rL = s.roof === 'matbae' ? roof.ex : Math.max(ridgeHalf, 0.4) + 0.12;
    dori(V(-rL, yRidge, 0), V(rL, yRidge, 0), 900, 'sangryang');
  }

  // ─────────────────────────── 6. 서까래 ───────────────────────────
  {
    // 추녀 (팔작·우진각)
    roof.hips.forEach(([corner, top], i) => {
      const dir = corner.clone().sub(top).normalize();
      const a = roof.base(top.clone(), -0.14);
      const b = roof.base(corner.clone().addScaledVector(dir, straw ? 0.02 : 0.45), -0.14);
      add({
        stage: 'rafters', order: i, geom: straw ? 'log' : 'box', mat: 'wood',
        matrix: seg(a, b, 0.22, 0.26), appear: 'slide', slide: dir.clone().multiplyScalar(-1.2),
      });
    });
    const sp = straw ? 0.48 : 0.36;
    roof.faces.forEach((f, fi) => {
      const n = Math.floor(f.eaveLen / sp);
      const start = (f.eaveLen - (n - 1) * sp) / 2;
      for (let c = 0; c < n; c++) {
        const u = start + c * sp;
        const r = roof.sRange(f, u);
        if (!r || r[1] < 0.3) continue;
        const top = roof.base(roof.point(f, u, r[1] - 0.03).addScaledVector(f.normal, -rr), 0);
        const bot = roof.base(roof.point(f, u, 0).addScaledVector(f.normal, -rr).addScaledVector(f.up, -0.06), 0);
        const centerRank = Math.round(Math.abs(u - f.eaveLen / 2) / sp);
        add({
          stage: 'rafters', order: 10 + centerRank * 8 + fi, geom: straw ? 'log' : 'cyl8', mat: 'wood',
          matrix: seg(top, bot, rr * 2, rr * 2, f.normal), tint: 0.92 + jitter(0.08),
          appear: 'slide', slide: f.up.clone().multiplyScalar(1.1),
        });
      }
    });
  }

  // ─────────────────────────── 7. 벽 ───────────────────────────
  {
    const finish: MatKey = s.walls.finish === 'plaster' ? 'plaster' : 'clay';
    const ySill = yBase;
    const sillH = 0.18;
    const y0 = ySill + sillH;
    const y1 = Yt - 0.29;
    const thick = 0.14;
    type Side = { o: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3; bays: number; bay: number; kinds: BayKind[] };
    const defaults = (count: number, front: boolean): BayKind[] =>
      Array.from({ length: count }, (_, i) => (front ? (i === Math.floor(count / 2) ? 'door' : 'window') : 'wall'));
    const sides: Side[] = [
      { o: V(-W / 2, 0, D / 2), t: V(1, 0, 0), n: V(0, 0, 1), bays: nx, bay: bw, kinds: s.walls.front ?? defaults(nx, true) },
      { o: V(W / 2, 0, D / 2), t: V(0, 0, -1), n: V(1, 0, 0), bays: nz, bay: bd, kinds: s.walls.right ?? defaults(nz, false) },
      { o: V(W / 2, 0, -D / 2), t: V(-1, 0, 0), n: V(0, 0, -1), bays: nx, bay: bw, kinds: s.walls.back ?? defaults(nx, false) },
      { o: V(-W / 2, 0, -D / 2), t: V(0, 0, 1), n: V(-1, 0, 0), bays: nz, bay: bd, kinds: s.walls.left ?? defaults(nz, false) },
    ];
    let oSill = 0, oLath = 1000, oClay = 2000, oWin = 3000;
    const at = (sd: Side, along: number, y: number, off = 0) =>
      sd.o.clone().addScaledVector(sd.t, along).addScaledVector(sd.n, off).setY(y);

    for (const sd of sides) {
      for (let i = 0; i < sd.bays; i++) {
        const kind = sd.kinds[i] ?? 'wall';
        const a0 = i * sd.bay + pr * 0.9, a1 = (i + 1) * sd.bay - pr * 0.9;
        if (kind === 'open') continue;
        // 하방(문지방)
        add({
          stage: 'walls', order: oSill++, geom: 'box', mat: 'woodDark',
          matrix: boxBasis(at(sd, (a0 + a1) / 2, ySill + sillH / 2), sd.t, sd.n, a1 - a0, sillH, 0.17),
          appear: 'drop', dropH: 0.6,
        });
        // 개구부
        let open: [number, number, number, number] | null = null; // along0, along1, y0, y1
        const mid = (a0 + a1) / 2;
        if (kind === 'door') {
          const w = Math.min(0.95, a1 - a0 - 0.4);
          open = [mid - w / 2, mid + w / 2, y0, y1 - 0.32];
        } else if (kind === 'window') {
          const w = Math.min(0.85, a1 - a0 - 0.5);
          open = [mid - w / 2, mid + w / 2, y0 + 0.75, Math.min(y1 - 0.3, y0 + 1.5)];
        } else if (kind === 'tallDoor') {
          open = [a0, a1, y0, y1];
        }
        // 흙벽 영역 = 칸 전체 - 개구부
        const rects: [number, number, number, number][] = [];
        if (!open) rects.push([a0, a1, y0, y1]);
        else {
          const [p0, p1, q0, q1] = open;
          if (p0 - a0 > 0.05) rects.push([a0, p0, y0, y1]);
          if (a1 - p1 > 0.05) rects.push([p1, a1, y0, y1]);
          if (q0 - y0 > 0.05) rects.push([p0, p1, y0, q0]);
          if (y1 - q1 > 0.05) rects.push([p0, p1, q1, y1]);
        }
        for (const [r0, r1, h0, h1] of rects) {
          // 외엮기: 욋가지를 세로로 촘촘히, 가로로 몇 줄
          const nV = Math.max(1, Math.floor((r1 - r0) / 0.17));
          for (let k = 0; k < nV; k++) {
            const al = r0 + (r1 - r0) * (k + 0.5) / nV;
            add({
              stage: 'walls', order: oLath++, geom: 'box', mat: 'lath',
              matrix: boxBasis(at(sd, al, (h0 + h1) / 2), sd.t, sd.n, 0.035, h1 - h0, 0.035),
              tint: 0.9 + jitter(0.1), appear: 'grow', growAxis: 'y', pivot: at(sd, al, h0), buried: true,
            });
          }
          const nH = Math.max(1, Math.round((h1 - h0) / 0.45));
          for (let k = 0; k < nH; k++) {
            const y = h0 + (h1 - h0) * (k + 0.5) / nH;
            add({
              stage: 'walls', order: oLath++, geom: 'box', mat: 'lath',
              matrix: boxBasis(at(sd, (r0 + r1) / 2, y, 0.025), sd.t, sd.n, r1 - r0, 0.035, 0.03),
              appear: 'fade', buried: true,
            });
          }
          // 흙벽 바르기 (아래에서 위로)
          add({
            stage: 'walls', order: oClay++, geom: 'box', mat: finish,
            matrix: boxBasis(at(sd, (r0 + r1) / 2, (h0 + h1) / 2), sd.t, sd.n, r1 - r0 + 0.01, h1 - h0, thick),
            tint: 0.96 + jitter(0.04), appear: 'grow', growAxis: 'y', pivot: at(sd, (r0 + r1) / 2, h0),
          });
        }
        if (open) addOpening(sd, open, kind);
      }
    }

    function addOpening(sd: Side, o: [number, number, number, number], kind: BayKind) {
      const [p0, p1, q0, q1] = o;
      const fw = 0.07;
      const frame = (a: number, b: number, ya: number, yb: number) =>
        add({
          stage: 'walls', order: oWin++, geom: 'box', mat: 'woodDark',
          matrix: boxBasis(at(sd, (a + b) / 2, (ya + yb) / 2), sd.t, sd.n, b - a, yb - ya, thick + 0.04),
          appear: 'fade',
        });
      frame(p0, p0 + fw, q0, q1);
      frame(p1 - fw, p1, q0, q1);
      frame(p0, p1, q1 - fw, q1);
      if (kind !== 'door' && kind !== 'tallDoor') frame(p0, p1, q0, q0 + fw);
      const i0 = p0 + fw, i1 = p1 - fw, j0 = q0 + (kind === 'window' ? fw : 0), j1 = q1 - fw;
      // 분합문은 아래에 궁판(나무판)
      let pj0 = j0;
      if (kind === 'tallDoor') {
        pj0 = j0 + 0.45;
        add({
          stage: 'walls', order: oWin++, geom: 'box', mat: 'woodDark',
          matrix: boxBasis(at(sd, (i0 + i1) / 2, (j0 + pj0) / 2), sd.t, sd.n, i1 - i0, pj0 - j0, 0.06),
          appear: 'fade',
        });
      }
      // 창호지
      add({
        stage: 'walls', order: oWin++, geom: 'box', mat: 'paper',
        matrix: boxBasis(at(sd, (i0 + i1) / 2, (pj0 + j1) / 2), sd.t, sd.n, i1 - i0, j1 - pj0, 0.02),
        appear: 'fade',
      });
      // 띠살: 세로살 촘촘히 + 가로살 세 무리
      const leaves = kind === 'tallDoor' ? Math.max(2, Math.round((i1 - i0) / 0.6)) : 1;
      const lw = (i1 - i0) / leaves;
      for (let L = 0; L < leaves; L++) {
        const l0 = i0 + L * lw, l1 = l0 + lw;
        if (L > 0) frame(l0 - 0.02, l0 + 0.02, pj0, j1);
        const nV = Math.max(3, Math.round((l1 - l0) / 0.11));
        for (let k = 1; k < nV; k++) {
          const al = l0 + (l1 - l0) * k / nV;
          add({
            stage: 'walls', order: oWin++, geom: 'box', mat: 'lattice',
            matrix: boxBasis(at(sd, al, (pj0 + j1) / 2, 0.035), sd.t, sd.n, 0.022, j1 - pj0, 0.025),
            appear: 'fade',
          });
        }
        const hh = j1 - pj0;
        for (const g of [0.12, 0.5, 0.88]) for (const d of [-0.035, 0, 0.035]) {
          add({
            stage: 'walls', order: oWin++, geom: 'box', mat: 'lattice',
            matrix: boxBasis(at(sd, (l0 + l1) / 2, pj0 + hh * g + d, 0.04), sd.t, sd.n, l1 - l0, 0.022, 0.025),
            appear: 'fade',
          });
        }
      }
    }

    // 맞배: 측면 박공벽
    if (s.roof === 'matbae') {
      for (const sx of [1, -1]) {
        const yE = Ypp - 2 * rr - 0.02, yR = roof.H - 2 * rr - 0.02;
        const pts = [V(0, Yt, D / 2), V(0, yE, D / 2), V(0, yR, 0), V(0, yE, -D / 2), V(0, Yt, -D / 2)];
        const g = extrudePolygon(pts, V(1, 0, 0), thick);
        add({
          stage: 'walls', order: 2900 + (sx > 0 ? 0 : 1), geom: custom(g), mat: finish,
          matrix: new THREE.Matrix4().makeTranslation(sx * W / 2, 0, 0), appear: 'fade',
        });
      }
    }
  }

  // 굴뚝
  let smoke: THREE.Vector3 | undefined;
  if (s.chimney) {
    const cx = -W / 2 + 0.55, cz = -(D / 2 + fm + 0.5);
    const secs = [{ h: 0.9, d: 0.62, m: 'fieldstone' as MatKey }, { h: 0.9, d: 0.52, m: 'clay' as MatKey }, { h: 0.8, d: 0.44, m: 'clay' as MatKey }];
    let y = 0;
    secs.forEach((sc, i) => {
      add({
        stage: 'walls', order: 4000 + i, geom: 'cyl8', mat: sc.m,
        matrix: seg(V(cx, y, cz), V(cx, y + sc.h, cz), sc.d, sc.d), tint: 0.95 + jitter(0.05),
        appear: 'rise', dropH: 0.4,
      });
      y += sc.h;
    });
    add({
      stage: 'walls', order: 4010, geom: 'box', mat: 'fieldstone',
      matrix: boxAt(cx, y + 0.06, cz, 0.6, 0.12, 0.6, 0.4), appear: 'drop', dropH: 0.5,
    });
    smoke = V(cx, y + 0.3, cz);
  }

  // ─────────────────────────── 8. 지붕 ───────────────────────────
  const H = roof.H, Ye = roof.Ye;
  {
    // 개판
    const nDeck = 5;
    for (let k = 0; k < nDeck; k++) {
      const y0 = Ye + (H - Ye) * k / nDeck, y1 = Ye + (H - Ye) * (k + 1) / nDeck;
      add({
        stage: 'roof', order: k, geom: custom(roof.band({ y0, y1, bottom: 0, topLow: 0.045, topHigh: 0.045, coverTop: false, coverBottom: false, withBottom: true })),
        mat: 'deck', appear: 'fade', tint: 0.95 + (k % 2) * 0.05,
      });
    }
    // 적심·보토 (기와는 이 흙이 지붕 곡선을 만든다)
    const nSoil = 4;
    for (let k = 0; k < nSoil; k++) {
      const y0 = Ye + (H - Ye) * k / nSoil, y1 = Ye + (H - Ye) * (k + 1) / nSoil;
      add({
        stage: 'roof', order: 10 + k, geom: custom(roof.band({ y0, y1, bottom: 0.045, topLow: 0.1, topHigh: 0.1, coverTop: true, coverBottom: false })),
        mat: 'soil', appear: 'rise', dropH: 0.15, buried: true,
      });
    }

    if (straw) strawRoof();
    else tileRoof();
  }

  function strawRoof() {
    const courses = Math.max(5, Math.round((H - Ye) / 0.3));
    const dy = (H - Ye) / courses;
    for (let c = 0; c < courses; c++) {
      const y0 = Ye + dy * c - (c === 0 ? 0 : 0.02), y1 = Ye + dy * (c + 1);
      // 켜마다 아랫단을 살짝 두껍게 해 볏짚을 겹쳐 인 결만 보이게 한다
      const low = c === 0 ? 0.58 : 0.4;
      add({
        stage: 'roof', order: 100 + c, geom: custom(roof.band({ y0, y1, bottom: 0.1, topLow: 0.1 + low, topHigh: 0.1 + 0.33, coverTop: true, coverBottom: true })),
        mat: 'thatch', tint: 0.94 + (c % 2) * 0.07 + jitter(0.02), appear: 'drop', dropH: 0.5,
      });
    }
    // 용마름
    const yTop = H + 0.1 + 0.33 + roof.curveOffset(H);
    const ext = roof.rx + 0.35;
    add({
      stage: 'roof', order: 200, geom: 'cyl6', mat: 'thatch',
      matrix: seg(V(-ext, yTop - 0.05, 0), V(ext, yTop - 0.05, 0), 0.9, 0.55), tint: 0.8, appear: 'drop', dropH: 0.8,
    });
    // 새끼줄 그물: 마루에서 처마로
    let o = 300;
    roof.faces.forEach((f) => {
      const n = Math.max(2, Math.floor(f.eaveLen / 0.95));
      for (let c = 1; c < n; c++) {
        const u = f.eaveLen * c / n;
        const r = roof.sRange(f, u);
        if (!r || r[1] < 0.6) continue;
        const pts = [0, 0.25, 0.5, 0.75, 1].map((t) => {
          const base = roof.point(f, u, r[1] * (1 - t) + 0.05);
          return roof.cover(base, 0.1 + 0.36 + (t > 0.9 ? 0.1 : 0));
        });
        for (let k = 0; k < pts.length - 1; k++) {
          add({
            stage: 'roof', order: o, geom: 'box', mat: 'rope',
            matrix: seg(pts[k], pts[k + 1], 0.035, 0.035, f.normal), tint: 0.75, appear: 'fade',
          });
        }
        o++;
      }
    });
  }

  function tileRoof() {
    const tl = 0.42;                 // 기와 한 장 길이(경사 방향)
    const sinA = (H - Ye) / Math.hypot(H - Ye, roof.ez - 0);
    const slopeLen = (H - Ye) / sinA;
    const courses = Math.ceil(slopeLen / tl);
    const dyC = (H - Ye) / courses;
    const tileOff = 0.17;
    // 암키와 켜: 높이 띠
    for (let c = 0; c < courses; c++) {
      add({
        stage: 'roof', order: 100 + c * 1000, geom: custom(roof.band({ y0: Ye + dyC * c, y1: Ye + dyC * (c + 1) + 0.01, bottom: 0.1, topLow: tileOff, topHigh: tileOff, coverTop: true, coverBottom: true })),
        mat: 'tile', tint: 0.97 + jitter(0.03), appear: 'drop', dropH: 0.35,
      });
    }
    // 수키와: 면마다 골 방향으로 한 장씩
    const colSp = 0.3;
    roof.faces.forEach((f: RoofFace) => {
      const n = Math.floor(f.eaveLen / colSp);
      const start = (f.eaveLen - (n - 1) * colSp) / 2;
      for (let c = 0; c < n; c++) {
        const u = start + c * colSp;
        const r = roof.sRange(f, u);
        if (!r) continue;
        const sMax = r[1];
        const fsl = slopeLen / (H - Ye); // 이 면의 경사길이/높이
        for (let s0 = 0; s0 < sMax - tl * 0.35; s0 += tl) {
          const s1 = Math.min(sMax, s0 + tl);
          const a = roof.cover(roof.point(f, u, s0), tileOff);
          const b = roof.cover(roof.point(f, u, s1), tileOff);
          const course = Math.min(courses - 1, Math.floor(s0 / fsl / dyC + 1e-6));
          add({
            stage: 'roof', order: 100 + course * 1000 + 1 + c, geom: 'sukiwa', mat: 'tileDark',
            matrix: seg(a, b, 0.17, 0.2, f.normal), tint: 0.92 + jitter(0.08), appear: 'drop', dropH: 0.35,
          });
          if (s0 === 0) {
            // 막새
            const dir = b.clone().sub(a).normalize();
            add({
              stage: 'roof', order: 100 + 600 + c, geom: 'cyl8', mat: 'tileDark',
              matrix: seg(a.clone().addScaledVector(dir, -0.03), a.clone().addScaledVector(dir, 0.02), 0.19, 0.19, f.normal),
              appear: 'fade',
            });
          }
        }
      }
    });
    let o = 100 + courses * 1000;
    // 합각벽과 박공 (팔작)
    roof.gables.forEach((g) => {
      const sx = Math.sign(g[0].x);
      const pts = g.map((p) => roof.cover(p, tileOff).add(V(-sx * 0.08, 0, 0)));
      add({ stage: 'roof', order: o++, geom: custom(extrudePolygon(pts, V(1, 0, 0), 0.1)), mat: 'woodDark', appear: 'fade' });
      for (const [p, q] of [[pts[0], pts[2]], [pts[1], pts[2]]] as const) {
        add({
          stage: 'roof', order: o++, geom: 'box', mat: 'woodDark',
          matrix: seg(p.clone().add(V(sx * 0.1, 0.12, 0)), q.clone().add(V(sx * 0.1, 0.12, 0)), 0.06, 0.32, V(sx, 0, 0)),
          appear: 'fade',
        });
      }
    });
    // 맞배 박공판
    if (s.roof === 'matbae') {
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        const p = roof.cover(V(sx * roof.ex, Ye, sz * roof.ez), tileOff - 0.05);
        const q = roof.cover(V(sx * roof.ex, H, 0), tileOff - 0.05);
        add({ stage: 'roof', order: o++, geom: 'box', mat: 'woodDark', matrix: seg(p, q, 0.06, 0.34, V(sx, 0, 0)), appear: 'fade' });
      }
    }
    // 추녀마루
    roof.hips.forEach(([corner, top]) => {
      const N = 4;
      const pts = Array.from({ length: N + 1 }, (_, k) => roof.cover(top.clone().lerp(corner, k / N), tileOff + 0.1));
      for (let k = 0; k < N; k++) {
        add({ stage: 'roof', order: o++, geom: 'box', mat: 'tileDark', matrix: seg(pts[k], pts[k + 1], 0.28, 0.2), appear: 'drop', dropH: 0.4 });
      }
    });
    // 내림마루 (팔작 합각 가장자리)
    roof.gables.forEach((g) => {
      for (const p of [g[0], g[1]]) {
        const a = roof.cover(g[2], tileOff + 0.12), b = roof.cover(p, tileOff + 0.12);
        add({ stage: 'roof', order: o++, geom: 'box', mat: 'tileDark', matrix: seg(a, b, 0.24, 0.18), appear: 'drop', dropH: 0.4 });
      }
    });
    // 용마루: 양성 → 적새 켜 → 수키와 → 망와
    const yR = H + tileOff + roof.curveOffset(H);
    const L = roof.rx + 0.12;
    add({ stage: 'roof', order: o++, geom: 'box', mat: 'ridgePlaster', matrix: seg(V(-L, yR + 0.08, 0), V(L, yR + 0.08, 0), 0.4, 0.2), appear: 'rise', dropH: 0.2 });
    for (let k = 0; k < 3; k++) {
      const y = yR + 0.2 + k * 0.08;
      add({ stage: 'roof', order: o++, geom: 'box', mat: 'tileDark', matrix: seg(V(-L, y + 0.04, 0), V(L, y + 0.04, 0), 0.34 - k * 0.02, 0.08), appear: 'drop', dropH: 0.3 });
    }
    const yCap = yR + 0.2 + 3 * 0.08;
    add({ stage: 'roof', order: o++, geom: 'sukiwa', mat: 'tileDark', matrix: seg(V(-L, yCap, 0), V(L, yCap, 0), 0.22, 0.16), appear: 'drop', dropH: 0.3 });
    for (const sx of [1, -1]) {
      const m = new THREE.Matrix4().makeRotationZ(sx * -0.5);
      m.scale(V(0.12, 0.42, 0.36));
      m.setPosition(sx * (L + 0.02), yCap + 0.12, 0);
      add({ stage: 'roof', order: o++, geom: 'box', mat: 'tileDark', matrix: m, appear: 'drop', dropH: 0.5 });
    }
  }

  // ─────────────────────────── 비계 ───────────────────────────
  {
    const off = s.overhang + 0.38;
    const hx = W / 2 + off, hz = D / 2 + off;
    const top = Ye + 0.9;
    const corners = [V(-hx, 0, hz), V(hx, 0, hz), V(hx, 0, -hz), V(-hx, 0, -hz)];
    const poles: THREE.Vector3[][] = [];
    let o = 0;
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % 4];
      const n = Math.max(1, Math.ceil(a.distanceTo(b) / 2.3));
      const row: THREE.Vector3[] = [];
      for (let k = 0; k <= n; k++) row.push(a.clone().lerp(b, k / n));
      poles.push(row);
    });
    const scaff = (m: THREE.Matrix4) => add({
      stage: 'pillars', order: o++, geom: 'cyl6', mat: 'bamboo', matrix: m,
      tint: 0.9 + jitter(0.1), appear: 'rise', dropH: 0.6, timed: true, removeAt: 'complete',
    });
    poles.forEach((row) => row.slice(0, -1).forEach((p) => scaff(seg(V(p.x + jitter(0.03), 0, p.z), V(p.x, top + jitter(0.1), p.z), 0.09, 0.09))));
    for (let y = 1.4; y < top - 0.2; y += 1.4) {
      poles.forEach((row) => {
        for (let k = 0; k < row.length - 1; k++) {
          scaff(seg(row[k].clone().setY(y), row[k + 1].clone().setY(y), 0.06, 0.06));
        }
      });
    }
    poles.forEach((row) => {
      if (row.length < 2) return;
      scaff(seg(row[0].clone().setY(0.1), row[1].clone().setY(Math.min(top - 0.3, 2.8)), 0.05, 0.05));
    });
    // 발판
    const yPlank = Math.floor((top - 0.2) / 1.4) * 1.4 + 0.05;
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % 4];
      const inward = V(-a.x - b.x, 0, -a.z - b.z).normalize().multiplyScalar(0.25);
      add({
        stage: 'pillars', order: o++, geom: 'box', mat: 'deck',
        matrix: seg(a.clone().add(inward).setY(yPlank), b.clone().add(inward).setY(yPlank), 0.3, 0.04),
        appear: 'drop', dropH: 0.5, timed: true, removeAt: 'complete',
      });
    });
  }

  // 깃발 (관아)
  if (s.flag) {
    const fx = site.w / 2 - 0.8, fz = site.d / 2 - 0.8;
    add({ stage: 'complete', order: 0, geom: 'cyl8', mat: 'pole', matrix: seg(V(fx, 0, fz), V(fx, 7, fz), 0.1, 0.1), appear: 'rise', dropH: 2, timed: true });
    add({ stage: 'complete', order: 1, geom: 'box', mat: 'flag', matrix: boxAt(fx - 0.75, 6.3, fz, 1.4, 1.0, 0.03), appear: 'grow', growAxis: 'x', pivot: V(fx, 6.3, fz), timed: true });
  }

  return {
    parts,
    geoms,
    smoke,
    top: V(0, H + 1.6, 0),
    ridge: V(0, H + 0.4, 0),
    site,
  };
}

export type { StageId };
