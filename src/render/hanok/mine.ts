import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import type { BuildingDef } from '../../data/buildings/types';
import { MINE } from '../../data/mine';
import { ORES, type OreId } from '../../data/ores';
import { getLayout } from '../../entities/BuildingLayout';
import { siteGeom } from '../../entities/SiteGeom';
import { hutPosts, hutRect, mineDims } from '../../entities/MineGeom';
import { boxAt, boxBasis, seg } from './geometry';
import type { BayFill, HanokModel, PartInput, PartSpec } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 위치로 정해지는 잡음 (같은 자리 꼭짓점은 같은 값 — 상자 면끼리 틈이 생기지 않는다) */
function hash3(x: number, y: number, z: number, s: number) {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + s * 4.581) * 43758.5453;
  return v - Math.floor(v) - 0.5;
}

/**
 * 모난 바위 덩이: 실제 크기 상자를 나눠 꼭짓점을 조금씩 흔든다 (바닥면은 그대로 — 땅에 붙게).
 * 깎인 면이라 둥글지 않고 각진 느낌.
 */
function rockPiece(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, seed: number, amp = 0.12): THREE.BufferGeometry {
  const sx = Math.max(1, Math.round((x1 - x0) / 1.4)), sy = Math.max(1, Math.round((y1 - y0) / 0.9)), sz = Math.max(1, Math.round((z1 - z0) / 1.4));
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, sx, sy, sz);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = y <= y0 + 1e-4 ? 0.25 : 1;
    p.setXYZ(i, x + hash3(x, y, z, seed) * amp * 2 * k, y + hash3(z, x, y, seed + 1) * amp * 1.4 * (y <= y0 + 1e-4 ? 0 : 1), z + hash3(y, z, x, seed + 2) * amp * 2 * k);
  }
  const out = g.toNonIndexed();
  g.dispose();
  out.deleteAttribute('uv');
  out.computeVertexNormals();
  return out;
}

/** 앞이 트인 굴 (바닥·천장·양옆 벽 — 안쪽을 본다). 끝은 따로 검은 판 */
function tunnelShell(w: number, h: number, d: number): THREE.BufferGeometry {
  const x0 = -w / 2, x1 = w / 2;
  const q: number[] = [];
  const quad = (a: number[], b: number[], c: number[], e: number[]) => q.push(...a, ...b, ...c, ...a, ...c, ...e);
  quad([x0, 0, 0], [x1, 0, 0], [x1, 0, -d], [x0, 0, -d]);            // 바닥
  quad([x0, h, 0], [x0, h, -d], [x1, h, -d], [x1, h, 0]);            // 천장
  quad([x0, 0, 0], [x0, 0, -d], [x0, h, -d], [x0, h, 0]);            // 왼벽
  quad([x1, 0, 0], [x1, h, 0], [x1, h, -d], [x1, 0, -d]);            // 오른벽
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3));
  g.computeVertexNormals();
  return g;
}

/** 둥글둥글 광석 덩이 */
function lump(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(0.5, 0);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/**
 * 광산 부재 생성기 (한옥 생성기 대신 — 우물과 같은 방식). 단계·순서가 붙은 PartSpec을 BuildingVisual이 그대로 쓴다.
 * 지형 깎기 자체는 systems/MineSystem이 단계에 맞춰 한다 — 여기서는 깎인 바위벽(위 켜부터 드러남)·파낸 흙더미.
 * wall: 깎인 벽 높이 (배치 때 잰 값, 고스트는 MINE.ghostWall).
 */
export function generateMine(def: BuildingDef, opts: { seed: number; variantId?: string; mineWall?: number }): HanokModel {
  const L = getLayout(def, opts.variantId, opts.seed);
  const ore = (ORES[opts.variantId as OreId] ?? ORES.copper);
  const rand = mulberry32(opts.seed * 7919 + 307);
  const jit = (a: number) => (rand() * 2 - 1) * a;
  const parts: PartSpec[] = [];
  const geoms = new Map<string, THREE.BufferGeometry>();
  let gid = 0;
  const custom = (g: THREE.BufferGeometry) => { const k = `m${gid++}`; geoms.set(k, g); return k; };
  const add = (p: PartInput) => parts.push({ ...p, matrix: p.matrix ?? new THREE.Matrix4() });
  const G = { lump: custom(lump()) };

  const { hw, hd, wallZ, backZ, sideX } = mineDims();
  // 바위 덩이는 갱구(+갱목)보다 늘 높게 — 벽이 낮은 자리면 바위가 땅 위로 조금 솟는다
  const H = Math.max(MINE.portal.h + MINE.wallOverPortal, Math.min(MINE.maxCut, opts.mineWall ?? MINE.ghostWall));
  const P = MINE.portal;
  const gx0 = P.x - P.w / 2, gx1 = P.x + P.w / 2;

  // ── 1. 터 표시: 마당 둘레 말뚝·새끼줄 + 갱구 자리 말뚝 두 개 (갱구를 파기 시작하면 걷는다) ──
  const ring: [number, number][] = [];
  const per = MINE.stakes;
  const pts: [number, number][] = [[-hw, hd], [hw, hd], [hw, wallZ], [-hw, wallZ]];
  for (let i = 0; i < per; i++) {
    const t = (i / per) * 4, e = Math.floor(t), f = t - e;
    const a = pts[e], b = pts[(e + 1) % 4];
    ring.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  ring.forEach(([x, z], i) => {
    add({ stage: 'mine_mark', order: i * 2, geom: 'cyl8', mat: 'stake', matrix: boxAt(x, 0.3, z, 0.07, 0.6, 0.07, jit(0.3)), appear: 'drop', dropH: 0.5, removeAt: 'mine_dig' });
    const [qx, qz] = ring[(i + 1) % ring.length];
    add({ stage: 'mine_mark', order: i * 2 + 1, geom: 'box', mat: 'rope', matrix: seg(V(x, 0.46, z), V(qx, 0.44, qz), 0.025, 0.025), appear: 'fade', removeAt: 'mine_dig' });
  });
  for (const x of [gx0, gx1]) add({ stage: 'mine_mark', order: 90, geom: 'cyl8', mat: 'stake', matrix: boxAt(x, 0.45, wallZ + 0.4, 0.08, 0.9, 0.08), appear: 'drop', dropH: 0.5, removeAt: 'mine_dig' });

  // ── 2. 산 깎기: 깎인 바위벽이 위 켜부터 드러난다 (뒤 덩이 + 앞으로 갈수록 낮아지는 옆 바위). 파낸 흙은 마당 앞 산 아래로 ──
  const n = MINE.block.layers;
  const lh = H / n;
  for (let i = 0; i < n; i++) {
    const y1 = H - i * lh, y0 = y1 - lh;
    const tint = 0.9 + rand() * 0.16;
    const o = i * 20;
    // 뒤 덩이: 갱구 옆 왼쪽·오른쪽, 갱구 위, 갱구 자리 마개 (갱목을 세울 때 걷어 굴이 열린다)
    add({ stage: 'mine_cut', order: o, geom: custom(rockPiece(-sideX, gx0, y0, y1, backZ, wallZ, opts.seed + i * 7)), mat: 'rockCut', tint, appear: 'fade', collide: 'mwall' });
    add({ stage: 'mine_cut', order: o + 1, geom: custom(rockPiece(gx1, sideX, y0, y1, backZ, wallZ, opts.seed + i * 7 + 3)), mat: 'rockCut', tint: tint * 0.97, appear: 'fade', collide: 'mwall' });
    const top = Math.max(y0, P.h);
    if (y1 > top + 1e-3) add({ stage: 'mine_cut', order: o + 2, geom: custom(rockPiece(gx0, gx1, top, y1, backZ, wallZ, opts.seed + i * 7 + 5, 0.08)), mat: 'rockCut', tint, appear: 'fade' });
    if (y0 < P.h - 1e-3) add({ stage: 'mine_cut', order: o + 3, geom: custom(rockPiece(gx0, gx1, y0, Math.min(y1, P.h), backZ, wallZ, opts.seed + i * 7 + 6, 0.06)), mat: 'rockCut', tint: tint * 1.03, appear: 'fade', removeAt: 'mine_timber' });
    // 옆 바위: 이 켜 위 끝 높이에서 앞으로 얼마나 나오나 (위 켜일수록 짧다)
    const reach = (MINE.yard.d * (1 - y1 / H)) * 0.95 + 0.6;
    for (const s of [-1, 1]) {
      const xa = s < 0 ? -sideX : hw - 0.12, xb = s < 0 ? -hw + 0.12 : sideX;
      add({ stage: 'mine_cut', order: o + 4 + (s > 0 ? 1 : 0), geom: custom(rockPiece(xa, xb, y0, y1, wallZ - 0.2, Math.min(hd - 0.3, wallZ + reach), opts.seed + i * 11 + (s > 0 ? 9 : 2), 0.1)), mat: 'rockCut', tint: tint * (s > 0 ? 0.94 : 1), appear: 'fade', collide: 'mwall' });
    }
  }
  // 파낸 흙: 마당 앞 양옆 산 아래 (출입로는 비운다) — 밑동을 땅속에 묻어 비탈에 붙인다
  for (let i = 0; i < MINE.spoil.n; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (2.6 + (i >> 1) * 1.5 + jit(0.3)), z = hd + 1.3 + rand() * 1.6;
    const k = MINE.spoil.size * (0.7 + rand() * 0.4);
    add({ stage: 'mine_cut', order: 10 + i * 20 + 8, geom: 'dome', mat: i % 3 ? 'soil' : 'earth', tint: 0.9 + rand() * 0.14, matrix: boxAt(x, -0.9, z, k * 1.3, k * 1.6 + 0.9, k * 1.1, rand() * 3), appear: 'rise', dropH: 0.4 });
  }

  // ── 3. 갱구 파기: 마개 앞에 어두운 입구가 커진다 → 굴 안 (어두운 벽·검은 끝) ──
  const steps = MINE.digSteps;
  for (let i = 0; i < steps; i++) {
    const k = (i + 1) / steps;
    const w = P.w * (0.3 + 0.7 * k), h = P.h * (0.3 + 0.7 * k);
    add({ stage: 'mine_dig', order: i * 10, geom: 'box', mat: 'mineDark', tint: 1.6 - k * 0.6, matrix: boxAt(P.x, h / 2, wallZ + 0.16 + i * 0.004, w, h, 0.02), appear: 'fade', removeAt: 'mine_timber' });
    // 깨낸 돌 부스러기 (마당 갱구 앞)
    add({ stage: 'mine_dig', order: i * 10 + 5, geom: G.lump, mat: 'rockCut', tint: 0.85 + rand() * 0.2, matrix: boxAt(P.x + jit(1.6), 0.12, wallZ + 1.2 + rand() * 1.4, 0.34 + rand() * 0.2, 0.22, 0.3 + rand() * 0.2, rand() * 3), appear: 'drop', dropH: 0.3, removeAt: 'complete' });
  }
  add({ stage: 'mine_dig', order: 900, geom: custom(tunnelShell(P.w + 0.02, P.h + 0.02, P.depth)), mat: 'mineDark', tint: 2.6, matrix: new THREE.Matrix4().makeTranslation(P.x, 0.005, wallZ + 0.02), appear: 'fade' });
  add({ stage: 'mine_dig', order: 901, geom: 'box', mat: 'mineDark', matrix: boxAt(P.x, P.h / 2, wallZ - P.depth + 0.02, P.w + 0.1, P.h + 0.1, 0.04), appear: 'fade' });
  // 안쪽으로 갈수록 어두워지게 얇은 검은 막 두 겹
  for (let i = 0; i < 2; i++) add({ stage: 'mine_dig', order: 902 + i, geom: 'box', mat: 'mineDark', tint: 1.5 - i * 0.4, matrix: boxAt(P.x, 0.03, wallZ - P.depth * (0.45 + i * 0.25), P.w, 0.02, P.depth * 0.5), appear: 'fade' });

  // ── 4. 갱목 세우기: 입구 양옆 기둥 → 인방 → 위에 짧은 통나무 ──
  const T = MINE.timber;
  const px = [gx0 + T.post * 0.6, gx1 - T.post * 0.6];
  px.forEach((x, i) => {
    add({ stage: 'mine_timber', order: i, geom: 'log', mat: 'rawWood', matrix: boxAt(x, (P.h + 0.05) / 2, wallZ + 0.12, T.post * 2, P.h + 0.05, T.post * 2, jit(0.2)), appear: 'tilt', pivot: V(x, 0, wallZ + 0.12), axis: V(1, 0, 0), angle: -1.0 });
  });
  add({ stage: 'mine_timber', order: 10, geom: 'log', mat: 'rawWood', matrix: seg(V(gx0 - 0.25, P.h + T.lintel * 0.5, wallZ + 0.12), V(gx1 + 0.25, P.h + T.lintel * 0.5, wallZ + 0.12), T.lintel * 2, T.lintel * 2), appear: 'drop', dropH: 0.5 });
  for (let i = 0; i < T.caps; i++) {
    const x = gx0 - 0.1 + ((P.w + 0.2) * (i + 0.5)) / T.caps;
    const y = P.h + T.lintel * 2 + 0.07;
    add({ stage: 'mine_timber', order: 20 + i, geom: 'log', mat: i % 2 ? 'rawWood' : 'wood', tint: 0.9 + rand() * 0.15, matrix: seg(V(x + jit(0.03), y, wallZ + 0.45), V(x + jit(0.03), y + jit(0.02), wallZ - 0.6), 0.14, 0.14), appear: 'drop', dropH: 0.4 });
  }
  // 등불 기둥 (완공 때 등불을 건다)
  const lampX = gx1 + 0.55;
  add({ stage: 'mine_timber', order: 40, geom: 'cyl8', mat: 'wood', matrix: boxAt(lampX, 1.0, wallZ + 0.35, 0.09, 2.0, 0.09), appear: 'tilt', pivot: V(lampX, 0, wallZ + 0.35), axis: V(1, 0, 0), angle: -1.0 });
  add({ stage: 'mine_timber', order: 41, geom: 'box', mat: 'wood', matrix: seg(V(lampX, 1.92, wallZ + 0.35), V(lampX, 1.92, wallZ + 0.75), 0.05, 0.05), appear: 'drop', dropH: 0.2 });

  // ── 5. 작업막: 주춧돌 → 기둥 → 세 면 낮은 흙벽 (앞이 트임) → 서까래 → 볏짚 지붕 → 용마루 ──
  const hr = hutRect(), Hu = MINE.hut;
  hutPosts().forEach(([x, z], i) => {
    add({ stage: 'mine_hut', order: i, geom: 'plinth', mat: 'fieldstone', matrix: boxAt(x, 0.06, z, 0.3, 0.12, 0.3), appear: 'drop', dropH: 0.3 });
    const h = z > (hr.z0 + hr.z1) / 2 ? Hu.eave : Hu.eave;
    add({ stage: 'mine_hut', order: 20 + i, geom: 'post', mat: 'wood', matrix: boxAt(x, 0.12 + h / 2, z, Hu.post * 2, h, Hu.post * 2), appear: 'tilt', pivot: V(x, 0.12, z), axis: V(1, 0, 0), angle: 1.0, collide: `pil:${i}` });
  });
  const wallH = 1.05;
  const walls: [[number, number], [number, number]][] = [[[hr.x0, hr.z0], [hr.x1, hr.z0]], [[hr.x0, hr.z0], [hr.x0, hr.z1]], [[hr.x1, hr.z0], [hr.x1, hr.z1 - 0.9]]];
  // 기둥 사이마다 흙벽 한 칸 (기둥 납작한 면에 꼭 맞춘다). 앞쪽 트인 끝에는 문설주
  const bays: BayFill[] = [];
  const face = Hu.post * Math.cos(Math.PI / 8), wt = Hu.post * 2 * Math.sin(Math.PI / 8);
  walls.forEach(([a, b], i) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), t: [number, number] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n: [number, number] = [t[1], -t[0]];
    const us = hutPosts().filter(([x, z]) => Math.abs((x - a[0]) * t[1] - (z - a[1]) * t[0]) < 0.01).map(([x, z]) => (x - a[0]) * t[0] + (z - a[1]) * t[1]).filter((u) => u > -0.01 && u < len + 0.01).sort((p, q) => p - q);
    const ends = us.map((u) => ({ u, half: face, stud: false }));
    if (len - us[us.length - 1] > 0.05) ends.push({ u: len, half: wt / 2, stud: true });
    const at = (u: number, y: number) => V(a[0] + t[0] * u, y, a[1] + t[1] * u);
    const T = V(t[0], 0, t[1]), N = V(n[0], 0, n[1]);
    ends.forEach((e, k) => {
      if (e.stud) add({ stage: 'mine_hut', order: 48, geom: 'box', mat: 'wood', matrix: boxBasis(at(e.u, (wallH + 0.06) / 2), T, N, wt, wallH + 0.06, wt), appear: 'rise', dropH: 0.3 });
      if (!k) return;
      const u0 = ends[k - 1].u + ends[k - 1].half, u1 = e.u - e.half, um = (u0 + u1) / 2, id = `h${i}:${k}`;
      bays.push({ id, name: `작업막 벽${i}#${k}`, kind: 'low', fills: ['wall'], hole: [u0, u1, 0, wallH], o: a, t, n, posts: ['pillar', e.stud ? 'stud' : 'pillar'] });
      add({ stage: 'mine_hut', order: 50 + i * 4 + k, geom: 'box', mat: 'clay', tint: 0.94 + rand() * 0.08, matrix: boxBasis(at(um, wallH / 2), T, N, u1 - u0, wallH, wt - 0.012), joint: { bay: id, role: 'fill' }, appear: 'grow', pivot: at(um, 0), growAxis: 'y', collide: 'hwall' });
      add({ stage: 'mine_hut', order: 70 + i * 4 + k, geom: 'box', mat: 'woodDark', matrix: boxBasis(at(um, wallH + 0.03), T, N, u1 - u0, 0.06, wt), appear: 'drop', dropH: 0.2 });
    });
  });
  const cx = (hr.x0 + hr.x1) / 2, cz = (hr.z0 + hr.z1) / 2, ov = 0.4;
  const ridgeY = Hu.ridge, eaveY = Hu.eave + 0.12;
  for (const sz of [-1, 1]) {
    const ze = sz > 0 ? hr.z1 + ov : hr.z0 - ov;
    for (let i = 0; i <= Hu.bays * 2; i++) {
      const x = hr.x0 - 0.2 + ((hr.x1 - hr.x0 + 0.4) * i) / (Hu.bays * 2);
      add({ stage: 'mine_hut', order: 100 + i + (sz > 0 ? 0 : 50), geom: 'cyl6', mat: 'rawWood', matrix: seg(V(x, ridgeY, cz), V(x, eaveY - ov * 0.5, ze), 0.07, 0.07), appear: 'drop', dropH: 0.35 });
    }
    for (let r = 0; r < 3; r++) {
      const t0 = r / 3, t1 = (r + 1) / 3 + 0.08;
      const a = V(cx, eaveY - ov * 0.5, ze).lerp(V(cx, ridgeY, cz), t0), b = V(cx, eaveY - ov * 0.5, ze).lerp(V(cx, ridgeY, cz), Math.min(1.02, t1));
      const m = seg(V(a.x, a.y + 0.1, a.z), V(b.x, b.y + 0.1, b.z), hr.x1 - hr.x0 + 0.9, 0.2);
      add({ stage: 'mine_hut', order: 200 + r * 2 + (sz > 0 ? 0 : 1), geom: 'cyl6', mat: 'thatch', tint: 0.9 + rand() * 0.15, matrix: m, appear: 'drop', dropH: 0.35 });
    }
  }
  add({ stage: 'mine_hut', order: 300, geom: 'cyl6', mat: 'thatch', tint: 0.82, matrix: seg(V(hr.x0 - 0.45, ridgeY + 0.16, cz), V(hr.x1 + 0.45, ridgeY + 0.16, cz), 0.3, 0.26), appear: 'drop', dropH: 0.4 });

  // ── 6. 완공: 소품이 하나씩 — 갱구 앞 널빤지, 선별대와 망치, 곡괭이, 지게, 광석 더미, 등불 ──
  const PL = MINE.planks;
  for (let i = 0; i < PL.n; i++) {
    const x = P.x - ((PL.n - 1) / 2) * PL.w + i * PL.w + jit(0.02);
    add({ stage: 'complete', order: i, geom: 'box', mat: 'deck', tint: 0.85 + rand() * 0.2, matrix: boxAt(x, 0.03, wallZ + 0.15 + PL.len / 2, PL.w * 0.94, 0.05, PL.len + jit(0.1), jit(0.03)), appear: 'drop', dropH: 0.2 });
  }
  const TB = MINE.table;
  for (const s of [-1, 1]) add({ stage: 'complete', order: 10 + (s + 1), geom: 'plinth', mat: 'fieldstone', matrix: boxAt(TB.x + s * TB.w * 0.32, (TB.h - 0.12) / 2, TB.z, 0.28, TB.h - 0.12, TB.d * 0.8), appear: 'drop', dropH: 0.25, collide: 'mtable' });
  add({ stage: 'complete', order: 13, geom: 'plinth', mat: 'stone', tint: 0.95, matrix: boxAt(TB.x, TB.h - 0.06, TB.z, TB.w, 0.12, TB.d, 0.05), appear: 'drop', dropH: 0.25 });
  // 망치 (자루 + 쇠머리) · 선별대 위 광석 몇 덩이
  add({ stage: 'complete', order: 14, geom: 'cyl8', mat: 'wood', matrix: seg(V(TB.x - 0.25, TB.h + 0.03, TB.z + 0.12), V(TB.x + 0.12, TB.h + 0.03, TB.z + 0.2), 0.035, 0.035), appear: 'drop', dropH: 0.2 });
  add({ stage: 'complete', order: 15, geom: 'box', mat: 'iron', matrix: boxAt(TB.x + 0.15, TB.h + 0.05, TB.z + 0.2, 0.08, 0.07, 0.16, 0.2), appear: 'drop', dropH: 0.2 });
  for (let i = 0; i < 4; i++) add({ stage: 'complete', order: 16 + i, geom: G.lump, mat: i % 2 ? 'oreSmall' : 'oreBig', matrix: boxAt(TB.x - 0.3 + i * 0.18, TB.h + 0.06, TB.z - 0.15 + jit(0.05), 0.13, 0.09, 0.12, rand() * 3), appear: 'drop', dropH: 0.2 });
  // 곡괭이 둘 (작업막 벽에 기대) · 지게 하나
  for (let i = 0; i < 2; i++) {
    const x = hr.x1 + 0.2, z = hr.z0 + 0.5 + i * 0.5;
    add({ stage: 'complete', order: 30 + i * 2, geom: 'cyl8', mat: 'wood', matrix: seg(V(x + 0.32, 0.02, z), V(x + 0.03, 0.85, z), 0.04, 0.04), appear: 'drop', dropH: 0.3 });
    add({ stage: 'complete', order: 31 + i * 2, geom: 'box', mat: 'iron', matrix: seg(V(x + 0.03, 0.88, z - 0.22), V(x + 0.03, 0.82, z + 0.22), 0.04, 0.06), appear: 'drop', dropH: 0.3 });
  }
  {
    const x = hr.x0 + 0.7, z = hr.z1 + 0.35;
    for (const s of [-1, 1]) add({ stage: 'complete', order: 40 + (s + 1), geom: 'cyl6', mat: 'rawWood', matrix: seg(V(x + s * 0.2, 0, z + 0.25), V(x + s * 0.17, 1.25, z - 0.05), 0.05, 0.05), appear: 'drop', dropH: 0.3 });
    for (let k = 0; k < 3; k++) add({ stage: 'complete', order: 43 + k, geom: 'box', mat: 'rawWood', matrix: seg(V(x - 0.2, 0.3 + k * 0.32, z + 0.18 - k * 0.07), V(x + 0.2, 0.3 + k * 0.32, z + 0.18 - k * 0.07), 0.03, 0.03), appear: 'drop', dropH: 0.3 });
  }
  // 광석 더미: 바닥 (늘 있음 — 충돌체) + 저장량에 따라 늘어나는 덩이 (아래 큰 덩이 → 위 작은 덩이)
  const Hp = MINE.heap;
  add({ stage: 'complete', order: 50, geom: 'dome', mat: 'earth', tint: 0.72, matrix: boxAt(Hp.x, 0, Hp.z, Hp.r * 2.1, 0.12, Hp.r * 1.8), appear: 'fade', collide: 'heap' });
  const res = ore.resource;
  for (let i = 0; i < Hp.lumps; i++) {
    const t = i / Hp.lumps;
    const rr = Hp.r * (1 - t * 0.85) * Math.sqrt(rand());
    const a = rand() * Math.PI * 2;
    const big = t < 0.55;
    const s = big ? 0.42 + rand() * 0.16 : 0.24 + rand() * 0.12;
    add({ stage: 'complete', order: 60 + i, geom: G.lump, mat: big ? 'oreBig' : 'oreSmall', tint: 0.88 + rand() * 0.22, matrix: boxAt(Hp.x + Math.cos(a) * rr, 0.08 + t * Hp.h + s * 0.25, Hp.z + Math.sin(a) * rr * 0.85, s * 1.15, s * 0.8, s, rand() * 3), appear: 'drop', dropH: 0.3, stock: res, stockRank: i });
  }
  // 등불 (밤에 은은한 빛은 MineView가 덧그린다)
  add({ stage: 'complete', order: 90, geom: 'box', mat: 'lamp', matrix: boxAt(lampX, 1.72, wallZ + 0.72, 0.14, 0.2, 0.14), appear: 'fade' });
  add({ stage: 'complete', order: 91, geom: 'box', mat: 'woodDark', matrix: boxAt(lampX, 1.85, wallZ + 0.72, 0.18, 0.04, 0.18), appear: 'fade' });

  const sg = siteGeom(L);
  return {
    parts, geoms, bays,
    top: V(0, H + 1.4, wallZ + 0.5),
    ridge: V(0, H, wallZ),
    site: L.site,
    layout: L,
    eave: Hu.eave,
    palette: { oreBig: ore.lump[0], oreSmall: ore.lump[1] },
    pileOrigin: V(sg.pile[0], 0, sg.pile[1]),
    heights: { body: H, roof: 0 },
  };
}

/** 등불 자리 (로컬) — MineView 밤 불빛 */
export function mineLampLocal(): THREE.Vector3 {
  const { wallZ } = mineDims();
  return V(MINE.portal.x + MINE.portal.w / 2 + 0.55, 1.72, wallZ + 0.72);
}
