import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { bufferOf, storageOf, variantsOf } from '../data/buildings/types';
import { getLayout, validateDoorMaru, LAYOUT_WARNS, type Layout } from '../entities/BuildingLayout';
import { buildingColliders, type LShape } from '../entities/BuildingColliders';
import { generateHanok } from '../render/hanok/HanokGenerator';
import type { StageId } from '../data/stages';
import { stageAt } from '../render/BuildingVisual';
import { INTEGRITY as I } from '../data/integrity';
import { UNITS } from '../data/units';
import { WEAPONS } from '../data/weapons';
import { RESOURCES } from '../data/resources';
import { roadGrade } from '../data/roads';
import type { AppearanceDef } from '../data/appearance/types';
import type { GameState } from '../core/GameState';
import type { BuildingState } from '../entities/Building';
import type { FortSystem } from '../systems/FortSystem';
import type { RoadNetwork } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import type { PeopleView } from '../render/people/PeopleView';
import { peopleMaterials } from '../render/people/fabric';
import { TORSO_Y, TORSO_ZSCALE, torsoOuterR } from '../render/people/garments';
import { BODY } from '../render/people/Rig';
import type { weaponCheck } from '../render/people/weapons';
import { WEAPON_CYCLE, type WeaponGallery } from '../ui/WeaponGallery';
import type { HanokModel, PartSpec } from '../render/hanok/types';
import { primitives } from '../render/hanok/geometry';

/**
 * 모양 무결성 검사: 건물·사람·지형의 모양 검사를 한 번에 돌려 '대상 × 항목' 표로 낸다.
 * 항목 값은 어긋난 수이고 모두 0이어야 한다. 시험(scripts/visual.cjs)과 개발자 도구가 함께 쓴다.
 */
export interface Table { name: string; rows: Record<string, string | number>[]; where: string[]; total: number }

/** 표 안의 숫자를 모두 더해 총수를 낸다 (skip = 세지 않는 정보 칸) */
export function table(name: string, rows: Table['rows'], where: string[], skip: string[] = []): Table {
  let total = 0;
  for (const r of rows) for (const [k, v] of Object.entries(r)) if (typeof v === 'number' && !skip.includes(k)) total += v;
  return { name, rows, where, total };
}

type Rows = Record<string, string | number>[];
interface Old { roof: () => { rows: Rows; where: string[] }; joint: () => { rows: Rows; where: string[] } }

/** 부재 하나의 축 정렬 상자 (건물 좌표) */
function boxOf(m: HanokModel, p: PartSpec): THREE.Box3 {
  const g = m.geoms.get(p.geom) ?? primitives()[p.geom as keyof ReturnType<typeof primitives>] as THREE.BufferGeometry;
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox!.clone().applyMatrix4(p.matrix);
}

/** 단계마다: 땅에서부터 닿아 이어지지 않는 부재 */
function floating(m: HanokModel, order: StageId[], note: (s: string) => void): number {
  const all = m.parts.map((p) => ({ p, b: boxOf(m, p), at: stageAt(order, p.stage), off: p.removeAt ? stageAt(order, p.removeAt) : 99 }));
  let bad = 0; const seen = new Set<PartSpec>(), kinds = new Map<string, THREE.Box3[]>();
  for (let s = 0; s < order.length; s++) {
    const live = all.filter((a) => a.at <= s && a.off > s);
    if (!live.some((a) => a.at === s)) continue;
    const ok = live.map((a) => a.b.min.y <= I.ground), q = ok.flatMap((v, i) => (v ? [i] : []));
    const fat = live.map((a) => a.b.clone().expandByScalar(I.float / 2));
    while (q.length) { const i = q.pop()!; for (let j = 0; j < live.length; j++) if (!ok[j] && fat[i].intersectsBox(fat[j])) { ok[j] = true; q.push(j); } }
    live.forEach((a, i) => { if (ok[i] || a.p.stock || seen.has(a.p)) return; seen.add(a.p); bad++; const k = `${order[s]} 단계: ${a.p.mat}/${a.p.geom}`; kinds.set(k, [...(kinds.get(k) ?? []), a.b]); });
  }
  for (const [k, l] of kinds) note(`${k} 부재 ${l.length}개가 떠 있음 (첫째: ${l[0].min.toArray().map((v) => v.toFixed(2))} ~ ${l[0].max.toArray().map((v) => v.toFixed(2))})`);
  return bad;
}

function hits(s: LShape, x: number, z: number, r: number): boolean {
  if (s.k === 'circle') return Math.hypot(s.x - x, s.z - z) < s.r + r;
  if (s.k === 'seg') {
    const vx = s.b[0] - s.a[0], vz = s.b[1] - s.a[1], t = Math.max(0, Math.min(1, ((x - s.a[0]) * vx + (z - s.a[1]) * vz) / (vx * vx + vz * vz || 1)));
    return Math.hypot(s.a[0] + vx * t - x, s.a[1] + vz * t - z) < s.hw + r;
  }
  let c = false;
  for (let i = 0, j = s.pts.length - 1; i < s.pts.length; j = i++) { const [ax, az] = s.pts[i], [bx, bz] = s.pts[j]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; }
  return c;
}
/**
 * 드나들 자리가 충돌체에 막힌 수: 여닫는 문의 바깥 자리, 그리고 안팎이 다 트인 문이 하나도 없는 방
 * (물건을 쟁이는 곳은 문 밖에서 넣고 꺼내므로 안쪽은 보지 않는다 · 공사용 충돌체와 마루 가장자리는 뺀다)
 */
function entryBlocked(L: Layout, store: boolean, note: (s: string) => void): number {
  const shapes = buildingColliders(L).shapes.filter((s) => !/^(scf|pile|fnd|maru)/.test(s.id));
  let n = 0; const rooms = new Map<number, boolean>(), at = (p: [number, number]) => shapes.find((s) => hits(s, p[0], p[1], 0.12));
  for (const e of L.entries) {
    const o = at(e.out), i = at(e.inn);
    if (o && e.hinged) { n++; note(`${e.facade} ${e.bay}번 문 밖 자리가 ${o.id}에 막힘`); }
    if (!store) for (const r of [e.room, e.room2]) if (r !== undefined && r >= 0) rooms.set(r, (rooms.get(r) ?? false) || (!o && !i));
  }
  for (const [r, ok] of rooms) if (!ok) { n++; note(`방 ${r}에 드나들 수 있는 문이 없음`); }
  return n;
}

export function buildings(old: Old): Table {
  const rows: Rows = [], where: string[] = [], roof = old.roof(), joint = old.joint();
  const maru = validateDoorMaru(Registry.buildings()), key = (r: Rows[number]) => `${r.건물}|${r.변형}`;
  const roofBy = new Map(roof.rows.map((r) => [key(r), r])), jointBy = new Map(joint.rows.map((r) => [key(r), r]));
  where.push(...joint.where, ...roof.where, ...maru);
  const n = (r: Rows[number] | undefined, ...k: string[]) => k.reduce((a, x) => a + (Number(r?.[x]) || 0), 0);
  for (const def of Registry.buildings()) for (const v of variantsOf(def)) {
    const id = `${def.id}/${v.id}`, k = `${def.name}|${v.name ?? v.id}`, J = jointBy.get(k), R = roofBy.get(k);
    let fl = 0, en = 0, odd = 0;
    for (const seed of I.seeds) {
      const m = generateHanok(def, { seed, padDepth: 0.3, variantId: v.id }), note = (s: string) => { if (seed === I.seeds[0] && where.length < 400) where.push(`${id}: ${s}`); };
      for (const p of m.parts) if (!p.matrix.elements.every(Number.isFinite)) { odd++; note(`${p.mat} 부재 자리가 숫자가 아님`); }
      fl += floating(m, [...def.stages.map((s) => s.id as StageId), 'complete' as StageId], note);
      en += entryBlocked(getLayout(def, v.id, seed), !!storageOf(def) || !!bufferOf(def, v.id) || def.role.type === 'annex', note);
      for (const g of m.geoms.values()) g.dispose();
    }
    rows.push({
      건물: def.name, 변형: v.name ?? v.id, 벽맞물림: n(J, '틈', '구멍어긋남', '구멍밖', '겹채움', '단면재질'), 부재뚫림: n(J, '통과', '같은평면') + n(R, '지붕뚫림'), 튀어나옴: n(J, '튀어나옴') + n(R, '튀어나온뼈대'),
      기와결: n(R, '어긋난면', '넘침'), 용마루: n(R, '마루들뜸', '교점넘은용마루'), 회첨: n(R, '회첨위마루', '회첨각어긋남'), 박공: n(R, '열린박공', '박공단면', '덮인끝합각'), 귀와물매: n(R, '선자연없는귀', '단면벗어남'),
      문앞마루: maru.filter((s) => s.startsWith(`${id} `)).length, 입구막음: LAYOUT_WARNS.get(id)?.size ?? 0, 문자리: en, 뜬부재: fl, 이상한자리: odd,
    });
    where.push(...(LAYOUT_WARNS.get(id) ?? []));
  }
  return table('건물', rows, where);
}

// ── 사람 · 병사 ─────────────────────────

export interface PeopleHost {
  state: GameState; people: PeopleView; camera: THREE.Camera; looks: AppearanceDef[]; gallery: WeaponGallery; check: typeof weaponCheck;
  /** 카메라를 이 자리 가까이 */
  look(x: number, z: number, distance: number): void;
  at: { x: number; z: number };
}
const WKEYS = ['warns', 'armWarns', 'shaftWarns', 'jointWarns', 'flapWarns'] as const;

export function people(h: PeopleHost): Table {
  const rows: Rows = [], where: string[] = [], W = h.check, P = h.people;
  const zero = () => Object.assign(W, { frames: 0, worst: 0, warns: 0, flapWarns: 0, flapWorst: 0, last: '', armWarns: 0, shaftWarns: 0, jointWarns: 0, armWorst: 0, shaftWorst: 0, turn: 0, polearmFrames: 0 });
  const { x, z } = h.at, on = W.on, cloth = peopleMaterials().cloth;
  W.on = true; h.look(x, z, 14);
  // 병사: 병종 × 무기마다 한 바퀴 (차렷·행진·겨눔·찌르기·막기·맞음·쓰러짐)
  for (const u of Object.values(UNITS)) for (const w of new Set(u.weapons)) {
    zero(); h.gallery.start(x, z, { unitType: u.id, weapon: w });
    for (let t = 0; t < WEAPON_CYCLE; t += 1 / 30) { h.gallery.yaw = t * 0.3; h.gallery.tick(1 / 30); P.frame(1 / 30, h.camera); }
    h.gallery.stop(); h.gallery.yaw = 0;
    if (WKEYS.some((k) => W[k])) where.push(`${u.name} ${WEAPONS[w].name}: ${W.last || '옷자락'}`);
    rows.push({ 대상: `${u.name} · ${WEAPONS[w].name}`, 본프레임: W.frames, 무기쥐기: W.warns, 팔과몸통: W.armWarns, 자루와몸통: W.shaftWarns, 팔꿈치: W.jointWarns, 옷자락: W.flapWarns, 짐과몸: 0, 짐칸밖: 0, 덜그려짐: W.frames ? 0 : 1 });
  }
  // 백성·병사 외형마다 동작과 짐
  const show = P.showcase, motion = P.motion, res0 = P.showRes, v = new THREE.Vector3(), hd = new THREE.Vector3();
  const depth = new Map<string, { d: number; at: string }>(); let tag = '';
  P.renderer.carryProbe = (_v, rig, geo, mat, m) => {
    if (mat === cloth) return;
    const p = geo.attributes.position, step = Math.max(1, Math.floor(p.count / 60)), s = rig.root.scale.x; rig.head.getWorldPosition(hd);
    let d = 0, at = '';
    for (let i = 0; i < p.count; i += step) {
      v.fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(m);
      const e = BODY.HEAD_R - v.distanceTo(hd) / s; if (e > d) { d = e; at = '머리'; }
      rig.torso.worldToLocal(v);
      if (v.y > TORSO_Y[0] && v.y < TORSO_Y[1]) { const R = torsoOuterR(v.y); const e = (1 - Math.hypot(v.x / R, v.z / (R * TORSO_ZSCALE))) * R; if (e > d) { d = e; at = '몸통'; } }
    }
    if (d > I.carryBody && d > (depth.get(tag)?.d ?? 0)) depth.set(tag, { d, at: `${at} (${m.elements.slice(12, 15).map((q, i) => (q - rig.root.position.getComponent(i)).toFixed(2))}, 점 ${p.count}) · 내려놓은 정도 ${(_v.carry!.place).toFixed(2)}${_v.carry!.moving ? ` · 옮기는 중 ${_v.carry!.moving.f.toFixed(2)}` : ''}` });
  };
  const warn = console.warn; let slots = 0;
  console.warn = (...a: unknown[]) => { if (String(a[0]).startsWith('[짐]')) { slots++; where.push(String(a[0])); } else warn(...a); };
  try {
    for (const look of h.looks) {
      zero(); depth.clear(); slots = 0;
      P.showcase = [{ look, seed: 11, x, z, heading: 0 }];
      for (const m of I.motions) for (const r of m.startsWith('carry') || m.endsWith('Cycle') ? RESOURCES.map((q) => q.id) : ['stone' as const]) {
        P.motion = m as typeof P.motion; P.showRes = r; tag = `${look.name ?? look.id} ${m} ${r}`;
        for (let i = 0; i < (m.endsWith('Cycle') ? 240 : 12); i++) P.frame(m.endsWith('Cycle') ? 0.03 : 0.09, h.camera);
      }
      for (const [k, d] of depth) where.push(`${k}: 짐이 몸 속으로 ${(d.d * 100).toFixed(1)}cm (${d.at})`);
      rows.push({ 대상: look.name ?? look.id, 본프레임: I.motions.length, 무기쥐기: 0, 팔과몸통: 0, 자루와몸통: 0, 팔꿈치: 0, 옷자락: W.flapWarns, 짐과몸: depth.size, 짐칸밖: slots, 덜그려짐: P.drawn ? 0 : 1 });
    }
  } finally { console.warn = warn; P.renderer.carryProbe = null; P.showcase = show; P.motion = motion; P.showRes = res0; W.on = on; }
  return table('사람·병사', rows, where, ['본프레임']);
}

// ── 지형 ─────────────────────────

export interface LandHost {
  state: GameState; terrain: Terrain; net: RoadNetwork; forts: FortSystem; roads: THREE.Object3D; walls: THREE.Object3D;
  padDepth(b: BuildingState): number;
}
/** 메시 삼각형을 위에서 내려다본 칸에 [낮은 y, 높은 y]로 적는다 */
function cover(root: THREE.Object3D, cell: number): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), im = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const p = m.geometry.attributes.position as THREE.BufferAttribute, ix = m.geometry.index, n = ix ? ix.count : p?.count ?? 0, inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null;
    for (let q = 0; q < (inst ? inst.count : 1); q++) {
      if (inst) { inst.getMatrixAt(q, im); im.premultiply(m.matrixWorld); } else im.copy(m.matrixWorld);
      for (let i = 0; i < n; i += 3) {
        [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(im));
        const y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y);
        const i0 = Math.floor(Math.min(a.x, b.x, c.x) / cell), i1 = Math.floor(Math.max(a.x, b.x, c.x) / cell), j0 = Math.floor(Math.min(a.z, b.z, c.z) / cell), j1 = Math.floor(Math.max(a.z, b.z, c.z) / cell);
        for (let u = i0; u <= i1; u++) for (let w = j0; w <= j1; w++) { const k = (u + 32768) * 65536 + w + 32768, e = out.get(k); if (!e) out.set(k, [y0, y1]); else { e[0] = Math.min(e[0], y0); e[1] = Math.max(e[1], y1); } }
      }
    }
  });
  return out;
}

export function land(h: LandHost): Table {
  const rows: Rows = [], where: string[] = [], T = h.terrain, C = 0.25;
  const add = (r: Rows[number]) => rows.push({ 대상: '', 표본: 0, 땅에서뜸: 0, 파묻힘: 0, 길틈: 0, 길들뜸: 0, 성벽틈: 0, ...r });
  // 건물 아래 땅
  const byDef = new Map<string, { n: number; up: number; down: number }>();
  for (const b of h.state.buildings) {
    if (Registry.building(b.defId).structure === 'mine') continue;
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid), r = byDef.get(b.defId) ?? { n: 0, up: 0, down: 0 }, pad = h.padDepth(b), fh = L.spec.foundation?.height ?? 0, c = Math.cos(b.rot), s = Math.sin(b.rot);
    let up = 0, down = 0;
    for (const q of L.foundationRects ?? []) for (let u = 0; u <= 4; u++) for (let w = 0; w <= 4; w++) {
      const lx = q.x0 + ((q.x1 - q.x0) * u) / 4, lz = q.z0 + ((q.z1 - q.z0) * w) / 4, g = T.heightAt(b.x + lx * c + lz * s, b.z - lx * s + lz * c);
      if (g < b.baseY - pad - I.lifted) up = Math.max(up, b.baseY - pad - g);
      if (g > b.baseY + fh + I.buried) down = Math.max(down, g - b.baseY - fh);
    }
    r.n++; if (up) { r.up++; where.push(`${b.defId} #${b.uid}: 땅에서 ${(up * 100).toFixed(0)}cm 뜸`); } if (down) { r.down++; where.push(`${b.defId} #${b.uid}: 땅이 바닥보다 ${(down * 100).toFixed(0)}cm 높음`); }
    byDef.set(b.defId, r);
  }
  for (const [id, r] of byDef) add({ 대상: Registry.building(id).name, 표본: r.n, 땅에서뜸: r.up, 파묻힘: r.down });
  // 길: 가운데와 양옆을 훑어 메시가 덮는가 · 땅에서 떴는가
  const rc = cover(h.roads, C); let n = 0, gap = 0, high = 0;
  for (const e of h.net.roads.edges) {
    if (e.bridge !== undefined) continue;
    const w = roadGrade(e.grade).width * I.roadSide;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l;
      for (let d = 0; d < l; d += I.roadStep) for (const o of [-w, 0, w]) {
        const x = ax + ((bx - ax) * d) / l + nx * o, z = az + ((bz - az) * d) / l + nz * o, q = rc.get((Math.floor(x / C) + 32768) * 65536 + Math.floor(z / C) + 32768); n++;
        if (!q) { gap++; if (gap < 12) where.push(`길 ${e.id}: 메시가 없는 자리 (${x.toFixed(1)}, ${z.toFixed(1)})`); }
        else if (q[0] - T.heightAt(x, z) > I.roadUp) { high++; if (high < 12) where.push(`길 ${e.id}: 땅에서 ${((q[0] - T.heightAt(x, z)) * 100).toFixed(0)}cm 뜸 (${x.toFixed(1)}, ${z.toFixed(1)})`); }
      }
    }
  }
  add({ 대상: '길과 교차점', 표본: n, 길틈: gap, 길들뜸: high });
  // 성벽: 다 쌓은 구간의 밑이 땅에 닿는가
  if (h.forts.lines.length) {
    const wc = cover(h.walls, C);
    for (const l of h.forts.lines) {
      let k = 0, open = 0; const name = l.type;
      for (const s of l.segs) {
        if (l.gates.some((g) => g.s + 6 > s.s0 && g.s - 6 < s.s1)) continue;   // 성문은 아래가 트여 있다
        // 벽은 속이 비어 있으므로 안쪽·바깥쪽 반마다 땅에 가장 가까운 면을 본다
        for (let t = s.s0; t < s.s1; t += 0.5) for (const side of [-1, 1]) {
          const p = h.forts.at(l, t); let near = Infinity;
          for (let u = 0; u <= 5; u += C) { const x = p.x + p.nx * u * side, z = p.z + p.nz * u * side, q = wc.get((Math.floor(x / C) + 32768) * 65536 + Math.floor(z / C) + 32768); if (q) near = Math.min(near, q[0] - T.heightAt(x, z)); }
          if (near === Infinity) continue;   // 문·빈 구간
          k++; if (near > I.wallGap) { open++; if (open < 6) where.push(`${name} ${t.toFixed(0)}m ${side < 0 ? '안' : '밖'}: 밑이 땅에서 ${(near * 100).toFixed(0)}cm 뜸`); }
        }
      }
      add({ 대상: `성벽 ${name}`, 표본: k, 성벽틈: open });
    }
  }
  return table('지형', rows, where, ['표본']);
}
