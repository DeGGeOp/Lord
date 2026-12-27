import * as THREE from 'three';
import { ROAD_LOOK, roadGrade, type RoadGradeId } from '../data/roads';
import type { RoadEdge } from '../entities/Road';
import type { RoadNetwork } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';
import { RoadMesher, type EndInfo, type NodeLayout, type Piece } from './roads/RoadMesh';

interface Cached { sig: string; piece: Piece | null; ver: number }

/**
 * 길 그리기.
 * - 조각(간선 몸통·노드 교차점/끝 마감)을 서명(모양·등급·잘라 낸 길이)으로 캐시한다.
 *   길이 바뀌면 서명이 달라진 조각만 다시 만든다 → 바뀐 노드 주변만 다시 계산.
 * - 이어진 길 묶음(연결 요소)마다 조각들을 메시 하나로 합친다. 묶음 안 조각이 바뀐 묶음만 다시 합친다.
 * - 지형이 바뀐 곳에 걸친 조각은 다시 만든다.
 * - 놓기·철거 미리보기 띠.
 */
export class RoadRenderer {
  readonly group = new THREE.Group();
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private mesher: RoadMesher;
  private pieces = new Map<string, Cached>();
  private comps = new Map<string, { mesh: THREE.Mesh; sig: string }>();
  private dirty = true;
  private ver = 1;
  private preview: THREE.Mesh;
  private previewMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  /** 마지막으로 다시 만든 조각 수 (디버그) */
  lastRebuilt = 0;

  constructor(private terrain: Terrain, private net: RoadNetwork) {
    this.mesher = new RoadMesher(terrain, (e) => net.lengths(e));
    this.preview = new THREE.Mesh(new THREE.BufferGeometry(), this.previewMat);
    this.preview.renderOrder = 3;
    this.preview.visible = false;
    this.group.add(this.preview);
  }

  /** 길 모양이 바뀜 (놓기·철거·자르기·올리기) */
  changed() { this.dirty = true; }

  /** 지형이 바뀐 곳에 걸친 조각은 버린다 */
  terrainChanged(x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) {
    for (const [k, c] of this.pieces) {
      const b = c.piece?.box;
      if (!b || (b[0] <= x1 + 1 && b[2] >= x0 - 1 && b[1] <= z1 + 1 && b[3] >= z0 - 1)) this.pieces.delete(k);
    }
    this.dirty = true;
  }

  set wireframe(on: boolean) { this.mat.wireframe = on; }
  get wireframe() { return this.mat.wireframe; }

  frame(_dt: number) {
    if (this.dirty) { this.dirty = false; this.rebuild(); }
  }

  private rebuild() {
    const { nodes, edges } = this.net.roads;
    const mesher = this.mesher;
    // 노드 배치
    const lays = new Map<number, NodeLayout>();
    const ends = new Map<string, EndInfo>();
    for (const n of nodes) {
      const all = this.net.edgesAt(n.id), at = all.filter((e) => e.bridge === undefined);
      // 다리머리에 닿은 길 끝은 둥글리지 않고 곧게 잘라 다리 바닥에 맞댄다
      if (!at.length) continue;
      if (at.length === 1 && all.length > 1 && at[0].a !== at[0].b) {
        const br = all.find((e) => e.bridge !== undefined)!, [p, q] = [br.pts[0], br.pts[br.pts.length - 1]], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, atA = at[0].a === n.id;
        // 길이 가는 쪽으로 본 다리 방향
        const g = ((br.a === n.id) === atA ? -1 : 1) / l;
        ends.set(`${at[0].id}:${atA ? 'a' : 'b'}`, { T: 0, tan: [(q[0] - p[0]) * g, (q[1] - p[1]) * g], miter: 1 });
        continue;
      }
      const lay = mesher.layout(n, at);
      lays.set(n.id, lay);
      for (const arm of lay.arms) ends.set(`${arm.e.id}:${arm.atA ? 'a' : 'b'}`, mesher.endInfo(lay, arm));
    }
    const used = new Set<string>();
    let rebuilt = 0;
    const get = (key: string, sig: string, make: () => Piece | null) => {
      used.add(key);
      const c = this.pieces.get(key);
      if (c && c.sig === sig) return c;
      const n: Cached = { sig, piece: make(), ver: this.ver++ };
      this.pieces.set(key, n);
      rebuilt++;
      return n;
    };
    // 연결 요소 (노드 묶음)
    const parent = new Map<number, number>();
    const find = (a: number): number => { let r = a; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(a, r); return r; };
    for (const n of nodes) parent.set(n.id, n.id);
    for (const e of edges) if (e.bridge === undefined && parent.has(e.a) && parent.has(e.b)) { const ra = find(e.a), rb = find(e.b); if (ra !== rb) parent.set(ra, rb); }
    const groups = new Map<number, Cached[]>();
    const keysOf = new Map<number, string[]>();
    const add = (root: number, key: string, c: Cached) => {
      if (!groups.has(root)) { groups.set(root, []); keysOf.set(root, []); }
      groups.get(root)!.push(c);
      keysOf.get(root)!.push(`${key}@${c.ver}`);
    };
    for (const e of edges) {
      if (e.bridge !== undefined) continue;
      const ea = ends.get(`${e.id}:a`) ?? { T: 0 }, eb = ends.get(`${e.id}:b`) ?? { T: 0 };
      const sig = `${e.grade}|${shapeSig(e)}|${endSig(ea)}|${endSig(eb)}`;
      const key = `e${e.id}`;
      add(find(e.a), key, get(key, sig, () => mesher.edgePiece(e, ea, eb)));
    }
    for (const lay of lays.values()) {
      const sig = `${lay.kind}|${lay.grade}|${lay.node.x.toFixed(3)},${lay.node.z.toFixed(3)}|` + lay.arms.map((a) => `${a.e.id}${a.atA ? 'a' : 'b'}:${a.e.grade}:${a.T.toFixed(3)}:${shapeSig(a.e)}`).join(';');
      const key = `n${lay.node.id}`;
      add(find(lay.node.id), key, get(key, sig, () => mesher.nodePiece(lay)));
    }
    for (const k of [...this.pieces.keys()]) if (!used.has(k)) this.pieces.delete(k);
    // 묶음 메시
    const seen = new Set<string>();
    for (const [root, list] of groups) {
      const keys = keysOf.get(root)!.sort();
      // 묶음 이름: 가장 작은 조각 키 (노드 id가 바뀌어도 안정적으로)
      const name = keys[0].split('@')[0];
      const sig = keys.join(',');
      seen.add(name);
      const cur = this.comps.get(name);
      if (cur && cur.sig === sig) continue;
      const geo = merge(list.map((c) => c.piece).filter((p): p is Piece => !!p));
      if (cur) { cur.mesh.geometry.dispose(); cur.mesh.geometry = geo; cur.sig = sig; }
      else {
        const mesh = new THREE.Mesh(geo, this.mat);
        mesh.receiveShadow = true;
        mesh.renderOrder = 2;
        this.group.add(mesh);
        this.comps.set(name, { mesh, sig });
      }
    }
    for (const [name, c] of this.comps) if (!seen.has(name)) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); this.comps.delete(name); }
    this.lastRebuilt = rebuilt;
  }

  /** 디버그: 묶음 메시 수·조각 수 */
  stats() {
    let tris = 0;
    for (const c of this.comps.values()) tris += (c.mesh.geometry.index?.count ?? 0) / 3;
    return { meshes: this.comps.size, pieces: this.pieces.size, tris, lastRebuilt: this.lastRebuilt };
  }

  /** 놓기 미리보기 (bad = 점별 불가) */
  showPreview(pts: [number, number][], bad: boolean[], grade: RoadGradeId, widthOverride?: number) { this.showPreviews([{ pts, bad }], grade, widthOverride); }
  /** 다리로 끊긴 길: 토막마다 하나씩 */
  showPreviews(list: { pts: [number, number][]; bad: boolean[] }[], grade: RoadGradeId, widthOverride?: number) {
    if (!list.some((q) => q.pts.length > 1)) { this.preview.visible = false; return; }
    const W = (widthOverride ?? roadGrade(grade).width) / 2;
    const ok = new THREE.Color(ROAD_LOOK.previewOk), no = new THREE.Color(ROAD_LOOK.previewBad);
    const pos: number[] = [], col: number[] = [];
    const side = (pts: [number, number][], i: number, sgn: number): [number, number, number] => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const x = pts[i][0] - dz * W * sgn, z = pts[i][1] + dx * W * sgn;
      return [x, Math.max(this.terrain.heightAt(x, z), 0) + 0.14, z];
    };
    for (const { pts, bad } of list) for (let i = 1; i < pts.length; i++) {
      const A = side(pts, i - 1, -1), B = side(pts, i, -1), C = side(pts, i, 1), D = side(pts, i - 1, 1);
      pos.push(...A, ...C, ...B, ...A, ...D, ...C);
      const c = bad[i] || bad[i - 1] ? no : ok;
      for (let t = 0; t < 6; t++) col.push(c.r, c.g, c.b);
    }
    const geo = this.preview.geometry;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    this.preview.visible = true;
  }

  hidePreview() { this.preview.visible = false; }

  /** 철거 미리보기: 여러 꺾은선을 빨갛게 */
  showPolys(polys: [number, number][][], width: number) {
    const W = width / 2, c = new THREE.Color(ROAD_LOOK.previewBad);
    const pos: number[] = [], col: number[] = [];
    for (const pts of polys) {
      if (pts.length < 2) continue;
      const side = (i: number, sgn: number): [number, number, number] => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b[0] - a[0], dz = b[1] - a[1];
        const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        const x = pts[i][0] - dz * W * sgn, z = pts[i][1] + dx * W * sgn;
        return [x, Math.max(this.terrain.heightAt(x, z), 0) + 0.16, z];
      };
      for (let i = 1; i < pts.length; i++) {
        const A = side(i - 1, -1), B = side(i, -1), C = side(i, 1), D = side(i - 1, 1);
        pos.push(...A, ...C, ...B, ...A, ...D, ...C);
        for (let t = 0; t < 6; t++) col.push(c.r, c.g, c.b);
      }
    }
    if (!pos.length) { this.preview.visible = false; return; }
    const geo = this.preview.geometry;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    this.preview.visible = true;
  }
}

function shapeSig(e: RoadEdge) {
  let h = 0;
  for (let i = 0; i < e.pts.length; i++) h = (h * 31 + Math.round(e.pts[i][0] * 100) * 7 + Math.round(e.pts[i][1] * 100) * 13) | 0;
  return `${e.pts.length}:${h}`;
}

function endSig(x: EndInfo) {
  return `${x.T.toFixed(3)}:${x.tan ? x.tan[0].toFixed(4) + ',' + x.tan[1].toFixed(4) : ''}:${x.miter?.toFixed(3) ?? ''}:${x.blend ?? ''}`;
}

function merge(list: Piece[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of list) { nv += p.pos.length / 3; ni += p.idx.length; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const p of list) {
    pos.set(p.pos, ov * 3); nrm.set(p.nrm, ov * 3); col.set(p.col, ov * 3);
    for (let i = 0; i < p.idx.length; i++) idx[oi + i] = p.idx[i] + ov;
    ov += p.pos.length / 3; oi += p.idx.length;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}
