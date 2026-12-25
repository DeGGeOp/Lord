import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import type { BuildingDef, MatKey } from '../../data/buildings/types';
import { WELL } from '../../data/water';
import { getLayout } from '../../entities/BuildingLayout';
import { siteGeom } from '../../entities/SiteGeom';
import { wellPosts, wellSpots } from '../../entities/WellGeom';
import { boxAt, seg } from './geometry';
import type { BayFill, HanokModel, PartInput, PartSpec } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 안쪽을 보는 열린 원통 (우물 안벽) — 면 방향을 뒤집는다 */
function innerTube(r: number, h: number, seg = 18): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, h, seg, 1, true).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i + 1), ay = p.getY(i + 1), az = p.getZ(i + 1);
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    p.setXYZ(i + 2, ax, ay, az);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/** 둥근 흙더미 (반구를 눌러 놓은 꼴) */
function mound(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 11 + z * 7) * 0.08;
    p.setXYZ(i, x * k, p.getY(i), z * k);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/** 둥근 막돌 (살짝 찌그러진 둥근 덩이) */
function rubble(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.5, 8, 6).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 9.1 + z * 5.3 + y * 3) * 0.07;
    // 위아래는 조금 평평하게 (쌓이게)
    p.setXYZ(i, x * k, Math.max(-0.42, Math.min(0.42, y)), z * k);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/**
 * 우물 부재 생성기 (한옥 생성기 대신). 단계·순서가 붙은 PartSpec을 만들고 BuildingVisual이 그대로 쓴다
 * (InstancedMesh 묶음 → 완공 뒤 병합). 두레박·수면·물독은 WaterRenderer가 따로 그린다 (움직이므로).
 * 좌표: 원점 = 우물 가운데 땅, +Z = 정면, 기둥은 ±X, 지붕 용마루는 X 방향.
 */
export function generateWell(def: BuildingDef, opts: { seed: number; variantId?: string }): HanokModel {
  const L = getLayout(def, opts.variantId, opts.seed);
  const W = WELL;
  const rand = mulberry32(opts.seed * 7919 + 211);
  const jit = (a: number) => (rand() * 2 - 1) * a;
  const parts: PartSpec[] = [];
  const geoms = new Map<string, THREE.BufferGeometry>();
  let gid = 0;
  const custom = (g: THREE.BufferGeometry) => { const k = `w${gid++}`; geoms.set(k, g); return k; };
  const add = (p: PartInput) => parts.push({ ...p, matrix: p.matrix ?? new THREE.Matrix4() });
  const G = { rubble: custom(rubble()), mound: custom(mound()) };

  // ── 1. 터 표시: 말뚝과 새끼줄 (돌 쌓기가 시작되면 걷는다) ──
  const stakes: THREE.Vector3[] = [];
  for (let i = 0; i < W.stakes; i++) {
    const a = (i / W.stakes) * Math.PI * 2 + 0.2;
    stakes.push(V(Math.cos(a) * W.markR, 0, Math.sin(a) * W.markR));
  }
  stakes.forEach((p, i) => {
    add({ stage: 'well_mark', order: i * 2, geom: 'cyl8', mat: 'stake', matrix: boxAt(p.x, 0.28, p.z, 0.06, 0.56, 0.06, jit(0.3)), appear: 'drop', dropH: 0.5, removeAt: 'well_stone' });
    const q = stakes[(i + 1) % stakes.length];
    add({ stage: 'well_mark', order: i * 2 + 1, geom: 'box', mat: 'rope', matrix: seg(V(p.x, 0.42, p.z), V(q.x, 0.4, q.z), 0.025, 0.025), appear: 'fade', removeAt: 'well_stone' });
  });

  // ── 2. 우물 파기: 어두운 구멍이 커지고 옆에 흙더미 ──
  const holes = 6;
  for (let i = 0; i < holes; i++) {
    const r = W.holeR * (0.35 + (0.65 * (i + 1)) / holes);
    add({ stage: 'well_dig', order: i * 10, geom: 'cyl8', mat: i === holes - 1 ? 'wellDark' : 'soil', tint: 1 - i * 0.12, matrix: boxAt(0, 0.012 + i * 0.004, 0, r * 2, 0.02, r * 2, i * 0.4), appear: 'fade' });
  }
  const sa = (W.spoil.ang * Math.PI) / 180, scx = Math.cos(sa) * W.spoil.r, scz = Math.sin(sa) * W.spoil.r;
  for (let i = 0; i < 5; i++) {
    const k = W.spoil.size * (0.55 + i * 0.12);
    const ox = jit(0.35), oz = jit(0.35);
    add({ stage: 'well_dig', order: i * 10 + 5, geom: G.mound, mat: i % 2 ? 'soil' : 'earth', tint: 0.92 + rand() * 0.12, matrix: boxAt(scx + ox, 0, scz + oz, k * 1.3, k * 0.55, k * 1.1, rand() * 3), appear: 'rise', dropH: 0.3, removeAt: 'complete' });
  }

  // ── 3. 돌 쌓기: 아래 켜부터 둘레를 따라 하나씩 (첫 돌이 놓이면 몸체 충돌체) + 안벽 어둠 + 테두리 마감돌 ──
  const ch = W.height / W.courses, midR = (W.innerR + W.outerR) / 2, thick = W.outerR - W.innerR;
  const n = W.stonesPerCourse;
  for (let c = 0; c < W.courses; c++) {
    const y = ch * (c + 0.5);
    const off = (c % 2) * 0.5;
    for (let i = 0; i < n; i++) {
      const a = ((i + off) / n) * Math.PI * 2 + jit(0.04);
      const len = ((Math.PI * 2 * midR) / n) * 1.08;
      const m = new THREE.Matrix4().makeRotationY(-a + Math.PI / 2);
      m.scale(V(len * (0.95 + rand() * 0.1), ch * (1.02 + rand() * 0.12), thick * (0.95 + rand() * 0.1)));
      m.setPosition(Math.cos(a) * (midR + jit(0.02)), y, Math.sin(a) * (midR + jit(0.02)));
      add({ stage: 'well_stone', order: c * 100 + i, geom: G.rubble, mat: 'fieldstone', tint: 0.82 + rand() * 0.3, matrix: m, appear: 'drop', dropH: 0.35, collide: 'wbody' });
    }
    add({ stage: 'well_stone', order: c * 100 + 99, geom: custom(innerTube(W.innerR + 0.03, ch * 1.02)), mat: 'wellDark', matrix: boxAt(0, y, 0, 1, 1, 1), appear: 'fade' });
  }
  const rimR = W.outerR + W.rimOver - (W.outerR + W.rimOver - W.innerR + 0.02) / 2;
  const rimT = W.outerR + W.rimOver - W.innerR + 0.02;
  for (let i = 0; i < W.rimStones; i++) {
    const a = (i / W.rimStones) * Math.PI * 2 + 0.15;
    const len = ((Math.PI * 2 * rimR) / W.rimStones) * 1.05;
    const m = new THREE.Matrix4().makeRotationY(-a + Math.PI / 2);
    m.scale(V(len, W.rimThick, rimT));
    m.setPosition(Math.cos(a) * rimR, W.height + W.rimThick / 2 - 0.01, Math.sin(a) * rimR);
    add({ stage: 'well_stone', order: 900 + i, geom: 'plinth', mat: 'stone', tint: 0.9 + rand() * 0.15, matrix: m, appear: 'drop', dropH: 0.3 });
  }

  // ── 4. 기둥과 가로대: 주춧돌 → 기둥 → 도르래 가로대 → 용마루 도리 ──
  const posts = wellPosts();
  const top = W.roof.ridgeY - 0.06;
  posts.forEach(([x, z], i) => {
    add({ stage: 'well_post', order: i, geom: 'plinth', mat: 'fieldstone', matrix: boxAt(x, 0.06, z, 0.34, 0.12, 0.34), appear: 'drop', dropH: 0.3 });
    const pivot = V(x, 0.12, z), axis = V(0, 0, x > 0 ? -1 : 1);
    add({ stage: 'well_post', order: 10 + i, geom: 'cyl8', mat: 'wood', matrix: boxAt(x, 0.12 + top / 2, z, W.post.r * 2, top, W.post.r * 2), appear: 'tilt', pivot, axis, angle: 1.1, collide: `pil:${i}` });
  });
  const px = Math.abs(posts[0][0]);
  add({ stage: 'well_post', order: 30, geom: 'log', mat: 'wood', matrix: seg(V(-px - 0.12, W.barY, 0), V(px + 0.12, W.barY, 0), 0.11, 0.11), appear: 'drop', dropH: 0.5 });
  add({ stage: 'well_post', order: 31, geom: 'box', mat: 'beam', matrix: seg(V(-W.roof.span / 2, top + 0.02, 0), V(W.roof.span / 2, top + 0.02, 0), 0.12, 0.13), appear: 'drop', dropH: 0.5 });

  // ── 5. 지붕: 박공 서까래 → 판재(또는 이엉) 아래 줄부터 → 용마루 ──
  const R = W.roof, thatch = R.material === 'thatch';
  const roofMat: MatKey = thatch ? 'thatch' : 'deck';
  const hz = R.depth / 2, rise = R.ridgeY - R.eaveY;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (R.span / 2 - 0.12);
    add({ stage: 'well_roof', order: (sx + 1) + (sz + 1) / 2, geom: 'box', mat: 'beam', matrix: seg(V(x, R.ridgeY - 0.05, 0), V(x, R.eaveY - 0.06, sz * hz), 0.07, 0.07), appear: 'drop', dropH: 0.4 });
  }
  const rows = 2, nb = R.boards;
  const slope = Math.hypot(hz, rise);
  for (let row = 0; row < rows; row++) for (let i = 0; i < nb; i++) for (const sz of [1, -1]) {
    // 아래 줄(처마 쪽)부터: row 0 = 처마 쪽 절반, row 1 = 용마루 쪽 절반 (조금 겹친다)
    const t0 = row === 0 ? 0 : 0.45, t1 = row === 0 ? 0.6 : 1.04;
    const ea = V(0, R.eaveY, sz * hz), ri = V(0, R.ridgeY, 0);
    const p0 = ea.clone().lerp(ri, t0), p1 = ea.clone().lerp(ri, t1);
    const x = -R.span / 2 + (R.span / nb) * (i + 0.5) + jit(0.015);
    const lift = row * 0.025 + (thatch ? 0.06 : 0.025);
    const w = (R.span / nb) * (thatch ? 1.12 : 0.97);
    const m = seg(V(x, p0.y + lift, p0.z), V(x, p1.y + lift, p1.z), w, thatch ? 0.13 : 0.035);
    add({ stage: 'well_roof', order: 10 + row * 100 + i * 2 + (sz > 0 ? 0 : 1), geom: thatch ? 'cyl6' : 'box', mat: roofMat, tint: 0.88 + rand() * 0.2, matrix: m, appear: 'drop', dropH: 0.35 });
  }
  void slope;
  add({ stage: 'well_roof', order: 900, geom: thatch ? 'cyl6' : 'log', mat: thatch ? 'thatch' : 'woodDark', matrix: seg(V(-R.span / 2 - 0.05, R.ridgeY + 0.06, 0), V(R.span / 2 + 0.05, R.ridgeY + 0.06, 0), thatch ? 0.24 : 0.12, thatch ? 0.2 : 0.12), appear: 'drop', dropH: 0.4 });

  // ── 6. 두레박 걸기 → 완공: 도르래 고리·줄 걸이, 우물가 받침돌·빨래돌·젖은 바닥 (두레박·수면은 WaterRenderer) ──
  add({ stage: 'well_bucket', order: 0, geom: 'cyl8', mat: 'iron', matrix: boxAt(0, W.barY - 0.07, 0, 0.09, 0.1, 0.09), appear: 'fade' });
  add({ stage: 'well_bucket', order: 1, geom: 'cyl8', mat: 'woodDark', matrix: seg(V(0, W.barY - 0.12, -0.08), V(0, W.barY - 0.12, 0.08), 0.16, 0.16), appear: 'fade' });
  wellSpots().forEach((s, i) => {
    add({ stage: 'well_bucket', order: 10 + i, geom: 'plinth', mat: 'stone', tint: 0.92 + rand() * 0.12, matrix: boxAt(s.sx, W.restStone.h / 2, s.sz, W.restStone.r * 2.2, W.restStone.h, W.restStone.r * 2, rand() * 3), appear: 'drop', dropH: 0.25 });
  });
  const la = (W.laundry.ang * Math.PI) / 180;
  add({ stage: 'well_bucket', order: 20, geom: 'plinth', mat: 'stone', tint: 1.05, matrix: boxAt(Math.cos(la) * W.laundry.r, W.laundry.h / 2, Math.sin(la) * W.laundry.r, W.laundry.w, W.laundry.h, W.laundry.d, -la + Math.PI / 2), appear: 'drop', dropH: 0.3 });
  add({ stage: 'complete', order: 0, geom: 'cyl8', mat: 'wet', matrix: boxAt(0.15, 0.008, 0.25, W.wet.r * 2, 0.012, W.wet.r * 1.8, 0.3), appear: 'fade', buried: false });

  const g = siteGeom(L);
  // 우물 지붕은 기둥 사이를 막지 않는다 (트인 칸)
  const bays: BayFill[] = [{ id: 'w0', name: '우물 기둥 사이', kind: 'open', fills: ['open'], hole: [0, px * 2, 0.12, top], o: [posts[0][0], posts[0][1]], t: [posts[0][0] > 0 ? -1 : 1, 0], n: [0, 1], posts: ['pillar', 'pillar'] }];
  return {
    parts, geoms, bays,
    top: V(0, R.ridgeY + 0.6, 0),
    ridge: V(0, R.ridgeY, 0),
    site: L.site,
    layout: L,
    eave: R.eaveY,
    palette: {},
    pileOrigin: V(g.pile[0], 0, g.pile[1]),
    heights: { body: W.height, roof: R.ridgeY - W.height },
  };
}
