import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng';
import { KOREA, RANGES } from '../data/koreaWorld';
import { REGIONS } from '../data/regions';
import { paint } from '../render/NatureMesh';
import type { KoreaTerrain, KoreaVectors } from './KoreaTerrain';
import { geo, type Place } from './places';

/** 지도 보기의 먹 산줄기: 이어진 톱니 봉우리 (옛 지도처럼 줄기를 따라 산을 겹쳐 그린다) */
export function rangeMesh(t: KoreaTerrain): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], rand = mulberry32(5);
  for (const r of RANGES) {
    const p = r.p.map(([a, b]) => geo(t, a, b));
    const unit = 6.2 * t.km * r.w;
    for (let k = 0; k + 1 < p.length; k++) {
      const [ax, az] = p[k], [bx, bz] = p[k + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / (unit * 1.15)));
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n, x = ax + (bx - ax) * f + (rand() - 0.5) * unit * 0.7, z = az + (bz - az) * f + (rand() - 0.5) * unit * 0.4;
        const w = unit * (0.85 + rand() * 0.5), h = unit * (1.25 + rand() * 0.6), top = 340 * t.p.scale * 100;
        // 왼쪽 비탈은 옅게(하늘), 오른쪽은 먹으로
        const peak = x + w * 0.05;
        for (const [q, a] of [[[x - w, z, peak, z - h, x + w * 0.18, z], 0.22], [[x + w * 0.18, z, peak, z - h, x + w, z], 0.72], [[x - w * 1.02, z + unit * 0.06, peak, z - h * 1.03, x - w * 0.86, z + unit * 0.06], 0.85]] as [number[], number][])
          for (let v = 0; v < 3; v++) { pos.push(q[v * 2], top, q[v * 2 + 1]); col.push(0.17, 0.165, 0.15, a * (v === 1 ? 1 : 0.55)); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  m.renderOrder = 6; m.frustumCulled = false;
  return m;
}

/** 고개·나루에 세우는 표지: 장승 한 쌍(고개) · 돌 표지(나루). 한 덩어리로 합친다 */
export function markerMesh(places: Place[]): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const C = { wood: new THREE.Color(0x6d4c35), face: new THREE.Color(0x9b5a3c), dark: new THREE.Color(0x2f2a26), stone: new THREE.Color(0x9b9a90) };
  const jang = [
    paint(new THREE.CylinderGeometry(0.24, 0.3, 2.9, 8).translate(0, 1.35, 0), C.wood), paint(new THREE.CylinderGeometry(0.31, 0.27, 0.85, 8).translate(0, 2.55, 0), C.face),
    paint(new THREE.CylinderGeometry(0.2, 0.42, 0.32, 8).translate(0, 3.1, 0), C.dark), paint(new THREE.ConeGeometry(0.09, 0.34, 4).translate(0, 2.55, 0.33), C.face),
    ...[-1, 1].map((e) => paint(new THREE.SphereGeometry(0.075, 6, 5).translate(e * 0.13, 2.7, 0.27), C.dark)),
  ];
  const slab = [paint(new THREE.BoxGeometry(0.75, 1.5, 0.26).translate(0, 0.95, 0), C.stone), paint(new THREE.BoxGeometry(1.15, 0.35, 0.65).translate(0, 0.14, 0), C.stone)];
  for (const p of places) {
    if (p.kind === 'peak' || p.kind === 'isle' || p.kind === 'zone') continue;
    const m = new THREE.Matrix4().makeRotationY(-p.dir).setPosition(p.x, p.y, p.z);
    if (p.kind === 'pass') for (const s of [-1, 1]) {
      const j = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, -s * 0.25, s * 0.03)).setPosition(s * 2.4, -0.1, 0).premultiply(m);
      for (const g of jang) parts.push(g.clone().applyMatrix4(j));
    } else for (const g of slab) parts.push(g.clone().applyMatrix4(m));
  }
  const o = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  o.castShadow = true;
  return o;
}

interface Label { el: HTMLElement; x: number; y: number; z: number; from: number; to: number; w: number; zone: boolean }

/** 땅·지도 위 글자: 지역 이름(세로쓰기)·산·강·고개·나루. 거리에 따라 나타난다 */
export class Labels {
  readonly el = document.createElement('div');
  private list: Label[] = [];
  /** 정착 지대 이름 보이기 */
  zones = false;
  private v = new THREE.Vector3();
  constructor(t: KoreaTerrain, vec: KoreaVectors, places: Place[], pick: (x: number, z: number) => void) {
    this.el.className = 'korea-labels passthrough';
    const L = KOREA.realLength * t.km, M = KOREA.map;
    const add = (cls: string, text: string, x: number, z: number, y: number, from: number, to: number, w: number) => {
      const e = document.createElement('div'); e.className = `kl ${cls}`; e.textContent = text;
      if (cls === 'region') { e.style.pointerEvents = 'auto'; e.addEventListener('click', () => pick(x, z)); }
      this.el.appendChild(e); this.list.push({ el: e, x, y, z, from, to, w, zone: cls === 'zone' });
    };
    vec.ids.forEach((id, i) => { const [x, z] = LABEL_AT[id] ?? vec.regions[id].c; add('region', REGIONS[i].name, x * t.km, z * t.km, 2, L * M.from, 1e9, 3); });
    for (const p of places) { const big = p.kind === 'peak' || p.kind === 'isle' || p.kind === 'zone'; add(p.kind, p.name, p.x, p.z, p.y + (big ? 6 : 4.5), big ? 160 : 40, big ? 1e9 : L * 0.42, big ? 2 : 1); }
    for (const r of t.p.rivers) if (r.name && r.main) { const k = Math.floor(r.pts.length / 4 * 0.33) * 4; add('river', r.name, r.pts[k], r.pts[k + 1], r.pts[k + 3] + 2, 160, 1e9, 1.5); }
  }
  /** cam = 화면 카메라 (원점 옮긴 자리), origin = 원점 */
  update(cam: THREE.PerspectiveCamera, origin: THREE.Vector3, dist: number, far: number) {
    const W = innerWidth, H = innerHeight, used: [number, number, number, number][] = [];
    for (const l of this.list) {
      let a = dist >= l.from && dist <= l.to && (this.zones || !l.zone) ? 1 : 0;
      if (a) {
        this.v.set(l.x - origin.x, l.y, l.z - origin.z);
        const d = this.v.distanceTo(cam.position); if (l.w < 3 && d > far) a = 0;
        this.v.project(cam);
        if (this.v.z > 1 || Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05) a = 0;
        else {
          const x = (this.v.x * 0.5 + 0.5) * W, y = (0.5 - this.v.y * 0.5) * H, bw = l.w === 3 ? 17 : 22, bh = l.w === 3 ? 34 : 9;
          if (used.some((u) => Math.abs(u[0] - x) < u[2] + bw && Math.abs(u[1] - y) < u[3] + bh)) a = 0;
          else { used.push([x, y, bw, bh]); l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`; }
        }
      }
      if (l.el.style.opacity !== String(a)) { l.el.style.opacity = String(a); l.el.style.visibility = a ? 'visible' : 'hidden'; }
    }
  }
}
/** 지역 이름 자리 (km, 산줄기·강 글자를 비켜) */
const LABEL_AT: Record<string, [number, number]> = { gwanbuk: [95, -330], gwanseo: [-135, -235], haeseo: [-125, -25], gyeonggi: [-28, 60], gwandong: [65, 30], hoseo: [-35, 160], honam: [-60, 290], yeongnam: [110, 215], jeju: [-86, 522] };

/** 작은 한반도: 지역 색 땅 + 지금 자리와 보이는 범위. 누르면 그리로 */
export class Minimap {
  readonly el = document.createElement('div');
  private cv = document.createElement('canvas');
  private bg: HTMLCanvasElement;
  private k: number;
  constructor(private t: KoreaTerrain, onPick: (x: number, z: number) => void, H = 210) {
    const { w, h, reg, x0, z0 } = t.p, k = H / h; this.k = k;
    this.el.className = 'korea-mini hanji'; this.cv.width = Math.round(w * k) * 2; this.cv.height = H * 2; this.cv.style.width = `${Math.round(w * k)}px`; this.cv.style.height = `${H}px`;
    this.bg = document.createElement('canvas'); this.bg.width = w; this.bg.height = h;
    const c = this.bg.getContext('2d')!, d = c.createImageData(w, h);
    const cols = REGIONS.map((r) => parseInt(r.mapColor.slice(1), 16));
    for (let q = 0; q < w * h; q++) {
      const r = reg[q], v = r === 0 ? 0xb9c6bd : r === 10 ? 0xd9d0b8 : cols[r - 1];
      const e = r && r < 10 && (reg[q + 1] !== r || reg[q + w] !== r) ? 0.55 : 1;
      d.data[q * 4] = (v >> 16) * e; d.data[q * 4 + 1] = ((v >> 8) & 255) * e; d.data[q * 4 + 2] = (v & 255) * e; d.data[q * 4 + 3] = 255;
    }
    c.putImageData(d, 0, 0);
    this.el.appendChild(this.cv);
    document.documentElement.style.setProperty('--mini0', `${H + 12}px`);
    this.cv.addEventListener('mousedown', (e) => { const b = this.cv.getBoundingClientRect(), s = b.height / h; onPick(((e.clientX - b.left) / s + x0) * t.km, ((e.clientY - b.top) / s + z0) * t.km); });
  }
  /** view = 화면 네 귀퉁이가 닿는 땅 자리 */
  draw(at: THREE.Vector3, view: [number, number][]) {
    const c = this.cv.getContext('2d')!, { x0, z0 } = this.t.p, s = this.k * 2;
    const P = (x: number, z: number): [number, number] => [(x / this.t.km - x0) * s, (z / this.t.km - z0) * s];
    c.imageSmoothingEnabled = true; c.drawImage(this.bg, 0, 0, this.cv.width, this.cv.height);
    c.strokeStyle = '#8e2f25'; c.lineWidth = 2.5; c.beginPath();
    view.forEach(([x, z], i) => { const [a, b] = P(x, z); if (i) c.lineTo(a, b); else c.moveTo(a, b); }); c.closePath(); c.stroke();
    const [a, b] = P(at.x, at.z); c.fillStyle = '#8e2f25'; c.beginPath(); c.arc(a, b, 5, 0, 7); c.fill();
  }
}
