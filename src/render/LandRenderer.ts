import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameState } from '../core/GameState';
import { centroid } from '../core/geom';
import { LAND } from '../data/land';
import type { LandParcel } from '../entities/Land';
import type { Terrain } from '../world/Terrain';

type P2 = [number, number];

/**
 * 자작지 경계와 가구 표식.
 * - 논: 흙 논두렁 / 밭: 낮은 돌 경계 (가장자리를 따라 짧은 토막 — 지형 높이를 따른다)
 * - 첫 꼭짓점에 가구 색 띠를 두른 나무 푯말 (글자 없음)
 * - 새로 나눠 준 땅은 경계가 땅에서 솟아오른다 (LAND.border.rise 초)
 * - '땅 소유' 보기: 나라 땅 연회색 · 자작지 가구 색 덮개
 */
export class LandRenderer {
  readonly group = new THREE.Group();
  private items = new Map<number, { key: string; g: THREE.Group; born: number; tint: THREE.Mesh }>();
  private stateTint = new Map<number, { key: string; m: THREE.Mesh }>();
  private earth = new THREE.MeshLambertMaterial({ color: 0x8a6a45 });
  private stone = new THREE.MeshLambertMaterial({ color: 0x9a968c });
  private wood = new THREE.MeshLambertMaterial({ color: 0x8a6440 });
  private t = 0;
  /** 땅 소유 보기 */
  overlay = false;
  /** 가구 색 (LandSystem.colorOf) */
  colorOf: (hid: number) => number = () => 0xffffff;
  /** 논·밭 부지 다각형 (나라 땅 덮개) */
  fields: () => { id: number; poly: P2[] }[] = () => [];

  constructor(private state: GameState, private terrain: Terrain) {
    this.group.name = 'land';
  }

  private y(x: number, z: number) { return this.terrain.heightAt(x, z); }

  private build(p: LandParcel): THREE.Group {
    const g = new THREE.Group();
    const B = LAND.border, paddy = p.kind === 'paddy';
    const h = paddy ? B.ridgeH : B.stoneH, w = paddy ? B.ridgeW : B.stoneW;
    const parts: THREE.BufferGeometry[] = [];
    const n = p.poly.length;
    for (let i = 0; i < n; i++) {
      const a = p.poly[i], b = p.poly[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const seg = paddy ? 1.6 : 0.55;
      const k = Math.max(1, Math.round(len / seg));
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let j = 0; j < k; j++) {
        const t = (j + 0.5) / k;
        const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
        // 돌은 크기를 조금씩 다르게 (해시)
        const r = paddy ? 1 : 0.75 + 0.5 * frac(Math.sin((x * 12.9898 + z * 78.233) * 0.5) * 43758.5);
        const geo = paddy ? new THREE.BoxGeometry(len / k + 0.05, h, w) : new THREE.DodecahedronGeometry(w * 0.5 * r, 0);
        if (!paddy) geo.scale(1, (h / w) * 1.2, 1);
        geo.rotateY(-ang);
        geo.translate(x, this.y(x, z) + (paddy ? h / 2 - 0.03 : h * 0.3), z);
        parts.push(geo);
      }
    }
    const merged = mergeGeometries(parts, false);
    parts.forEach((q) => q.dispose());
    if (merged) g.add(new THREE.Mesh(merged, paddy ? this.earth : this.stone));
    // 푯말: 첫 꼭짓점 조금 안쪽
    const M = LAND.marker, c = centroid(p.poly), v = p.poly[0];
    const mx = v[0] + (c[0] - v[0]) * 0.08, mz = v[1] + (c[1] - v[1]) * 0.08;
    const post = new THREE.Mesh(new THREE.BoxGeometry(M.w, M.h, M.w), this.wood);
    post.position.set(mx, this.y(mx, mz) + M.h / 2, mz);
    const band = new THREE.Mesh(new THREE.BoxGeometry(M.w * 1.18, M.band, M.w * 1.18), new THREE.MeshLambertMaterial({ color: this.colorOf(p.owner) }));
    band.position.set(mx, this.y(mx, mz) + M.h * 0.78, mz);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(M.w * 0.8, M.w * 0.9, 4), this.wood);
    cap.rotation.y = Math.PI / 4;
    cap.position.set(mx, this.y(mx, mz) + M.h + M.w * 0.4, mz);
    g.add(post, band, cap);
    return g;
  }

  private tint(poly: P2[], color: number, opacity: number): THREE.Mesh {
    const v: number[] = [];
    const sub = (a: P2, b: P2, c: P2) => { for (const [x, z] of [a, b, c]) v.push(x, this.y(x, z) + 0.12, z); };
    const c = centroid(poly);
    for (let i = 0; i < poly.length; i++) sub(c, poly[i], poly[(i + 1) % poly.length]);
    const m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 3;
    return m;
  }

  frame(dt: number) {
    this.t += dt;
    const alive = new Set<number>();
    for (const p of this.state.parcels) {
      alive.add(p.id);
      const key = `${p.owner}|${p.poly.map((q) => q.join(',')).join(';')}`;
      let it = this.items.get(p.id);
      if (it && it.key !== key) { this.drop(p.id); it = undefined; }
      if (!it) {
        const g = this.build(p);
        const tint = this.tint(p.poly, this.colorOf(p.owner), 0.38);
        g.add(tint);
        this.group.add(g);
        // 불러온 땅은 바로, 새로 나눠 준 땅은 솟아오르며
        it = { key, g, born: this.state.time - p.given < 0.05 ? this.t : -1e9, tint };
        this.items.set(p.id, it);
      }
      const a = Math.min(1, (this.t - it.born) / LAND.border.rise);
      const e = 1 - Math.pow(1 - a, 3);
      // 땅속에서 솟아오른다 (경계 높이 + 푯말 높이만큼 묻혀 있다가)
      it.g.position.y = (1 - e) * -(LAND.marker.h + 0.3);
      it.tint.position.y = -it.g.position.y;
      it.tint.visible = this.overlay;
    }
    for (const id of [...this.items.keys()]) if (!alive.has(id)) this.drop(id);
    // 나라 땅 덮개 (보기 켤 때만)
    const fs = this.overlay ? this.fields() : [];
    const fa = new Set(fs.map((f) => f.id));
    for (const f of fs) {
      const key = f.poly.map((q) => q.join(',')).join(';');
      const cur = this.stateTint.get(f.id);
      if (cur && cur.key === key) continue;
      if (cur) { this.group.remove(cur.m); cur.m.geometry.dispose(); }
      const m = this.tint(f.poly, 0xd8d8d0, 0.32);
      m.renderOrder = 2;
      this.group.add(m);
      this.stateTint.set(f.id, { key, m });
    }
    for (const [id, cur] of this.stateTint) if (!fa.has(id)) { this.group.remove(cur.m); cur.m.geometry.dispose(); this.stateTint.delete(id); }
  }

  private drop(id: number) {
    const it = this.items.get(id);
    if (!it) return;
    this.group.remove(it.g);
    it.g.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.items.delete(id);
  }

  clear() { for (const id of [...this.items.keys()]) this.drop(id); for (const [, c] of this.stateTint) this.group.remove(c.m); this.stateTint.clear(); }
}

function frac(v: number) { return v - Math.floor(v); }
