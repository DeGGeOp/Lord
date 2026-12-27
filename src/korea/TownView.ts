import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { jo } from '../core/josa';
import { samplesIn } from '../core/geom';
import { Registry } from '../core/Registry';
import { mulberry32 } from '../core/rng';
import { buildDays } from '../campaign/sim';
import type { AbsBuilding, CampaignState, RegionSim } from '../campaign/types';
import { FACTION_COLORS, NEUTRAL_COLOR } from '../data/campaign';
import { POPULATION } from '../data/population';
import { region as regionDef } from '../data/regions';
import { UNITS } from '../data/units';
import { fortDef } from '../data/walls';
import { WORLD } from '../data/world';
import { getLayout, polyToWorld } from '../entities/BuildingLayout';
import { BuildingVisual } from '../render/BuildingVisual';
import { generateHanok } from '../render/hanok/HanokGenerator';
import { idlePose, walkPose } from '../render/people/anim';
import { PeopleRenderer, pickColors, type PersonView } from '../render/people/PeopleRenderer';
import { createPose } from '../render/people/Pose';
import type { Terrain } from '../world/Terrain';
import type { OpenWorld } from './OpenWorld';

interface House { key: string; g: THREE.Object3D; v?: BuildingVisual; x: number; z: number }
interface Folk { p: PersonView; from: [number, number]; to: [number, number]; t: number; len: number; wait: number; sp: number }
interface Town { id: string; group: THREE.Group; houses: Map<AbsBuilding | string, House>; folk: Folk[]; guards: PersonView[]; label: HTMLElement; wall: string; check: number }

const fieldMat: Record<string, THREE.Material> = {
  paddy: new THREE.MeshLambertMaterial({ color: 0x7d8f52, side: THREE.DoubleSide }),
  dryfield: new THREE.MeshLambertMaterial({ color: 0x9a7a4c, side: THREE.DoubleSide }),
  hwajeon: new THREE.MeshLambertMaterial({ color: 0x6f5a40, side: THREE.DoubleSide }),
};
const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/** 다 지은 건물 하나를 땅 높이에 맞춰 세운다 (n = 꼴과 결의 번호) */
export function raiseHouse(g: Terrain, defId: string, x: number, z: number, rot: number, n: number): BuildingVisual {
  const def = Registry.building(defId), vid = def.variants?.length ? def.variants[n % def.variants.length].id : undefined, seed = 100 + n * 7;
  let lo = Infinity, hi = -Infinity;
  for (const lp of getLayout(def, vid, seed).core) { const p = polyToWorld(lp, x, z, rot); for (const [px, pz] of [...samplesIn(p, 2), ...p]) { const y = g.heightAt(px, pz); lo = Math.min(lo, y); hi = Math.max(hi, y); } }
  if (!Number.isFinite(lo)) lo = hi = g.heightAt(x, z);
  const v = new BuildingVisual(def, generateHanok(def, { seed, padDepth: hi - lo + 0.5, variantId: vid }));
  v.group.position.set(x, hi + 0.02, z); v.group.rotation.y = rot;
  v.sync(999, 1, {});
  return v;
}

/**
 * 내 고을이 아닌 고을들 (다른 세력 · 내가 다스리지 않는 내 땅): 간추린 셈의 건물·밭·성벽을 지도 위 제자리에 세운다.
 * 카메라가 가까울 때만 세우고 멀어지면 치운다. 셈이 진행되면 그대로 따라 짓고 자란다.
 * 사람은 인구에 맞춰 오가는 모습만 보인다 — 일·자원은 간추린 셈(campaign/sim)이 정한다. 좌표는 내 고을 좌표.
 */
export class TownView {
  readonly group = new THREE.Group();
  readonly labels = document.createElement('div');
  readonly people = new PeopleRenderer();
  private towns = new Map<string, Town>();
  private looks = [Registry.appearance(POPULATION.looks.adult.m), Registry.appearance(POPULATION.looks.adult.f)];
  private v = new THREE.Vector3();
  constructor(private w: OpenWorld, private state: () => CampaignState | null, private onPick: (region: string) => void, private note: (rs: RegionSim) => { text: string; title: string; war: boolean }) {
    this.labels.className = 'town-labels passthrough';
  }
  /** 관아 자리 (내 고을 좌표) */
  hall(rs: RegionSim): [number, number] { return this.w.toHome(rs.id, rs.hall[0], rs.hall[1]); }

  update(dt: number, gameDt: number, cam: THREE.PerspectiveCamera, target: THREE.Vector3, distance: number, map: boolean) {
    const c = this.state(), T = WORLD.towns, show: PersonView[] = [];
    if (!c) return;
    this.marks(c, cam, map);
    let built = false;
    for (const rs of Object.values(c.regions)) {
      const [hx, hz] = this.hall(rs), d = Math.hypot(target.x - hx, target.z - hz);
      let t = this.towns.get(rs.id);
      const want = rs.id !== c.active && !map && distance < T.maxZoom;
      if (t && (!want || d > T.drop)) { this.remove(t); continue; }
      if (!t) {
        if (!want || d > T.show) continue;
        t = { id: rs.id, group: new THREE.Group(), houses: new Map(), folk: [], guards: [], label: document.createElement('div'), wall: '', check: 0 };
        t.label.className = 'town-label'; t.label.addEventListener('click', () => this.onPick(rs.id));
        this.labels.appendChild(t.label); this.group.add(t.group); this.towns.set(rs.id, t);
      }
      t.check -= dt;
      if (t.check <= 0) { t.check = 1; this.sync(t, rs, c); }
      if (!built) built = this.raise(t, rs, hx, hz);
      for (const h of t.houses.values()) if (h.v) { h.v.frame(dt); h.v.setLod(Math.hypot(cam.position.x - h.x, cam.position.y, cam.position.z - h.z) > 130); }
      this.tag(t, hx, hz, cam, d < T.show);
      if (d < T.people && distance < T.people) {
        for (const f of t.folk) { this.walk(f, gameDt); show.push(f.p); }
        for (const g of t.guards) { idlePose(g.pose, performance.now() / 1000 + g.x); show.push(g); }
      }
    }
    this.people.update(show, cam);
  }

  /** 지도 보기: 고을마다 주인 색 표와 사람 수 */
  private pins = new Map<string, HTMLElement>();
  private marks(c: CampaignState, cam: THREE.PerspectiveCamera, map: boolean) {
    this.labels.classList.toggle('map', map);
    if (!map) return;
    for (const rs of Object.values(c.regions)) {
      let e = this.pins.get(rs.id);
      if (!e) { e = document.createElement('div'); e.className = 'town-pin'; e.addEventListener('click', () => this.onPick(rs.id)); this.labels.appendChild(e); this.pins.set(rs.id, e); }
      const [x, z] = this.hall(rs); this.v.set(x, 0, z).project(cam);
      const f = rs.owner ? c.factions[rs.owner] : undefined, n = this.note(rs), text = `${Math.round(rs.pop)}명${n.text}`, k = text + rs.owner + n.title + n.war;
      e.style.transform = `translate(${((this.v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((0.5 - this.v.y * 0.5) * innerHeight).toFixed(1)}px) translate(-9px,-50%)`;
      if (e.dataset.t !== k) { e.dataset.t = k; e.innerHTML = `<i style="background:${f ? FACTION_COLORS[f.id] : NEUTRAL_COLOR}"></i>${text}`; e.title = `${regionDef(rs.id).name} — ${f ? f.name : '주인 없는 고을'}${n.title}`; e.classList.toggle('war', n.war); e.classList.toggle('mine', !!f?.player); }
    }
  }
  /** 1초마다: 없어진 건물 치우기 · 공사 진행 · 성벽 · 사람 수 · 이름표 */
  private sync(t: Town, rs: RegionSim, c: CampaignState) {
    const live = new Set<AbsBuilding | string>(rs.buildings);
    for (const [b, h] of t.houses) {
      if (typeof b === 'string') continue;
      if (!live.has(b)) { this.drop(t, b); continue; }
      if (h.v) this.progress(h.v, b);
    }
    const w = rs.wall, wk = w && w.len > 0 ? `${w.type}:${Math.round(w.len / 6)}:${w.gates}` : '';
    if (wk !== t.wall) { t.wall = wk; this.drop(t, 'wall'); if (w && wk) { const g = this.wall(rs); t.group.add(g); t.houses.set('wall', { key: 'wall', g, x: 0, z: 0 }); } }
    const T = WORLD.towns, spots = rs.buildings.filter((b) => b.done).map((b) => this.w.toHome(rs.id, b.x, b.z));
    spots.push(this.hall(rs));
    const n = Math.min(T.maxFolk, Math.round(rs.pop * T.folkShare)), rand = mulberry32((rs.seed ^ t.folk.length * 77) >>> 0);
    while (t.folk.length > n) t.folk.pop();
    while (t.folk.length < n) {
      const look = this.looks[t.folk.length % 2], a = spots[Math.floor(rand() * spots.length)];
      const p: PersonView = { look, colors: pickColors(look, t.folk.length + rs.seed % 997), x: a[0], y: 0, z: a[1] + 5, heading: 0, pose: createPose() };
      t.folk.push({ p, from: [a[0], a[1] + 5], to: [a[0], a[1] + 5], t: 1, len: 0, wait: rand() * 6, sp: 0.9 + rand() * 0.3 });
    }
    for (const f of t.folk) if (f.t >= 1 && f.wait <= 0) {
      const q = spots[Math.floor(Math.random() * spots.length)], a = Math.random() * 6.28, to: [number, number] = [q[0] + Math.cos(a) * 7, q[1] + Math.sin(a) * 7];
      f.wait = 2 + Math.random() * 8;
      if (this.dry(f.to, to)) { f.from = f.to; f.to = to; f.t = 0; f.len = Math.max(0.5, Math.hypot(to[0] - f.from[0], to[1] - f.from[1])); }
    }
    const g = Math.min(T.maxGuards, Math.round(rs.garrison)), [hx, hz] = this.hall(rs), look = Registry.appearance(UNITS.podol.look);
    while (t.guards.length > g) t.guards.pop();
    while (t.guards.length < g) {
      const i = t.guards.length, x = hx + ((i % 6) - 2.5) * 1.6, z = hz + 13 + Math.floor(i / 6) * 1.8;
      t.guards.push({ look, colors: pickColors(look, i + 5), x, y: this.w.terrain.heightAt(x, z), z, heading: 0, pose: createPose(), weapon: 'dangpa' });
    }
    const own = rs.owner ? c.factions[rs.owner] : undefined, war = own && c.relations.some((r) => r.state === 'war' && [r.a, r.b].includes(c.player) && [r.a, r.b].includes(own.id));
    t.label.innerHTML = `<i style="background:${own ? FACTION_COLORS[own.id] : NEUTRAL_COLOR}"></i><b>${regionDef(rs.id).name}</b> ${own ? (own.player ? '우리 고을' : own.name === regionDef(rs.id).name ? '' : `${own.name} 차지`) : '주인 없는 고을'} · ${Math.round(rs.pop)}명${war ? ' · <em>전쟁 중</em>' : ''}`;
    t.label.title = own ? `${jo(own.name, '이')} 다스리는 고을 — 누르면 자세히` : '누르면 자세히';
  }
  /** 물을 건너지 않는 길인가 */
  private dry(a: [number, number], b: [number, number]) {
    for (let k = 1; k <= 12; k++) if (this.w.terrain.isWater(a[0] + ((b[0] - a[0]) * k) / 12, a[1] + ((b[1] - a[1]) * k) / 12)) return false;
    return true;
  }
  private walk(f: Folk, dt: number) {
    if (f.t < 1) {
      f.t = Math.min(1, f.t + (dt * f.sp * 1.3) / f.len);
      f.p.heading = Math.atan2(f.to[0] - f.from[0], f.to[1] - f.from[1]);
      walkPose(f.p.pose, ((f.t * f.len) / 1.25) * Math.PI * 2);
    } else { f.wait -= dt; idlePose(f.p.pose, performance.now() / 1000 + f.from[0]); }
    f.p.x = f.from[0] + (f.to[0] - f.from[0]) * f.t; f.p.z = f.from[1] + (f.to[1] - f.from[1]) * f.t;
    f.p.y = this.w.terrain.heightAt(f.p.x, f.p.z);
  }
  /** 아직 안 세운 것 하나 세우기 (한 프레임에 하나) */
  private raise(t: Town, rs: RegionSim, hx: number, hz: number): boolean {
    if (!t.houses.has('hall')) { t.houses.set('hall', this.house(t, 'gwana', hx, hz, 0, 1)); return true; }
    for (const b of rs.buildings) {
      if (t.houses.has(b)) continue;
      const [x, z] = this.w.toHome(rs.id, b.x, b.z);
      this.onRaise(x, z, 14);
      if (b.defId.startsWith('field:')) { const g = this.field(b, x, z); t.group.add(g); t.houses.set(b, { key: b.defId, g, x, z }); }
      else { const h = this.house(t, b.defId, x, z, b.rot, t.houses.size); t.houses.set(b, h); if (h.v) this.progress(h.v, b); }
      return true;
    }
    return false;
  }
  /** 건물이 서면 그 자리 숲을 치운다 (main이 잇는다 — 내 고을 좌표) */
  onRaise: (x: number, z: number, r: number) => void = () => {};
  private house(t: Town, defId: string, x: number, z: number, rot: number, n: number): House {
    const v = raiseHouse(this.w.terrain, defId, x, z, rot, n);
    t.group.add(v.group);
    return { key: defId, g: v.group, v, x, z };
  }
  /** 짓는 중이면 남은 날만큼 공정을 되돌린다 */
  private progress(v: BuildingVisual, b: AbsBuilding) {
    if (b.done) { v.sync(999, 1, {}); return; }
    const p = Math.max(0, Math.min(0.999, 1 - (b.left ?? 0) / Math.max(0.1, buildDays(b.defId)))) * v.def.stages.length;
    v.sync(Math.floor(p), p % 1, {});
  }
  /** 밭·논: 땅을 덮는 이랑 */
  private field(b: AbsBuilding, cx: number, cz: number): THREE.Mesh {
    const s = Math.sqrt(b.area ?? 150), n = Math.max(6, Math.round(s * 1.4)), pos: number[] = [], idx: number[] = [], c = Math.cos(b.rot), q = Math.sin(b.rot), kind = b.defId.slice(6);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = (i / n - 0.5) * s, w = (j / n - 0.5) * s, x = cx + u * c + w * q, z = cz - u * q + w * c;
      pos.push(x, this.w.terrain.heightAt(x, z) + 0.08 + (kind === 'paddy' ? 0.05 : (i % 2) * 0.2), z);
      if (i < n && j < n) { const k = j * (n + 1) + i; idx.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, fieldMat[kind] ?? fieldMat.dryfield); m.receiveShadow = true;
    return m;
  }
  /** 관아를 두른 성벽: 쌓은 만큼만 (둘레·종류는 간추린 셈 그대로) */
  private wall(rs: RegionSim): THREE.Mesh {
    const w = rs.wall!, F = fortDef(w.type), span = Math.max(w.span, w.len, 60), R = span / (2 * Math.PI), [hx, hz] = this.hall(rs), n = Math.max(12, Math.round(span / 4)), parts: THREE.BufferGeometry[] = [];
    const col = new THREE.Color(F.color), gates = Math.max(1, w.gates);
    const off = this.ringOff(rs, R, n);
    for (let i = 0; i < Math.round(n * Math.min(1, w.len / span)); i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2 + Math.PI / 2, r0 = R + off[i], r1 = R + off[(i + 1) % n], rm = (r0 + r1) / 2, len = Math.hypot((rm * Math.PI * 2) / n, r1 - r0);
      if (Array.from({ length: gates }, (_, k) => Math.abs(Math.atan2(Math.sin(a - Math.PI / 2 - (k / gates) * Math.PI * 2), Math.cos(a - Math.PI / 2 - (k / gates) * Math.PI * 2))) * R).some((d) => d < 3)) continue;
      const x = hx + Math.cos(a) * rm, z = hz + Math.sin(a) * rm; if (this.w.terrain.isWater(x, z)) continue;
      const h = F.height + (F.parapet?.h ?? 0), g = new THREE.BoxGeometry(len * 1.06, h + 1.6, Math.max(0.4, (F.baseW + F.topW) / 2));
      g.rotateY(-a + Math.PI / 2 + Math.atan2(r1 - r0, (rm * Math.PI * 2) / n)); g.translate(x, this.w.terrain.heightAt(x, z) + h / 2 - 0.8, z);
      const k = 0.92 + ((i * 37) % 10) / 60; g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [col.r * k, col.g * k, col.b * k]).flat(), 3));
      parts.push(g);
    }
    const m = new THREE.Mesh(parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry(), wallMat); m.castShadow = m.receiveShadow = true;
    for (const g of parts) g.dispose();
    return m;
  }
  /** 성벽이 집을 비켜 가게: 각도마다 안팎으로 물린 거리 (이웃한 각도끼리 완만하게) */
  private ringOff(rs: RegionSim, R: number, n: number): number[] {
    const [hx, hz] = this.hall(rs), step = 2, lo = -12, m = 22, homes = rs.buildings.filter((b) => !b.defId.startsWith('field:')).map((b) => this.w.toHome(rs.id, b.x, b.z));
    const bad = (i: number, k: number) => {
      const a = (i / n) * Math.PI * 2 + Math.PI / 2, x = hx + Math.cos(a) * (R + lo + k * step), z = hz + Math.sin(a) * (R + lo + k * step);
      let c = Math.abs(lo + k * step) * 0.05;
      for (const [bx, bz] of homes) { const d = Math.hypot(bx - x, bz - z); if (d < 9) c += 9 - d; }
      return c;
    };
    let cost = Array.from({ length: m }, (_, k) => bad(0, k)); const from: number[][] = [];
    for (let i = 1; i < n; i++) {
      const f: number[] = [], next = cost.map((_, k) => {
        let best = Infinity, at = k;
        for (let q = Math.max(0, k - 1); q <= Math.min(m - 1, k + 1); q++) { const v = cost[q] + Math.abs(q - k) * 0.8; if (v < best) { best = v; at = q; } }
        f.push(at); return best + bad(i, k);
      });
      from.push(f); cost = next;
    }
    let k = cost.indexOf(Math.min(...cost)); const out = new Array<number>(n);
    for (let i = n - 1; i >= 0; i--) { out[i] = lo + k * step; if (i) k = from[i - 1][k]; }
    return out;
  }
  private tag(t: Town, hx: number, hz: number, cam: THREE.PerspectiveCamera, on: boolean) {
    this.v.set(hx, this.w.terrain.heightAt(hx, hz) + 14, hz).project(cam);
    const see = on && this.v.z < 1 && Math.abs(this.v.x) < 1 && Math.abs(this.v.y) < 1;
    t.label.style.display = see ? '' : 'none';
    if (see) t.label.style.transform = `translate(${((this.v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((0.5 - this.v.y * 0.5) * innerHeight).toFixed(1)}px) translate(-50%,-100%)`;
  }
  private drop(t: Town, k: AbsBuilding | string) {
    const h = t.houses.get(k); if (!h) return;
    if (h.v) h.v.dispose(); else (h.g as THREE.Mesh).geometry?.dispose();
    h.g.removeFromParent(); t.houses.delete(k);
  }
  private remove(t: Town) {
    for (const k of [...t.houses.keys()]) this.drop(t, k);
    t.label.remove(); t.group.removeFromParent(); this.towns.delete(t.id);
  }
  /** 화면용 숲을 비울 자리인가 (내 고을 좌표) — 고을 둘레 */
  blocks(x: number, z: number): boolean {
    const c = this.state(); if (!c) return false;
    for (const rs of Object.values(c.regions)) {
      if (rs.id === c.active) continue;
      const [hx, hz] = this.hall(rs); if (Math.abs(x - hx) > WORLD.home / 2 || Math.abs(z - hz) > WORLD.home / 2) continue;
      if (Math.hypot(x - hx, z - hz) < 15) return true;
      for (const b of rs.buildings) { const [bx, bz] = this.w.toHome(rs.id, b.x, b.z), r = b.defId.startsWith('field:') ? Math.sqrt(b.area ?? 150) * 0.72 : 7.5; if ((x - bx) ** 2 + (z - bz) ** 2 < r * r) return true; }
    }
    return false;
  }
  /** 관찰용 */
  get stats() { return [...this.towns.values()].map((t) => ({ id: t.id, houses: t.houses.size, folk: t.folk.length, guards: t.guards.length })); }
}
