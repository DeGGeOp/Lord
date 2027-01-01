import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { variantsOf, type BuildingDef } from '../data/buildings/types';
import type { AppearanceDef } from '../data/appearance/types';
import { BOATS } from '../data/ferries';
import { boatMesh } from '../render/FerryRenderer';
import { BuildingVisual } from '../render/BuildingVisual';
import { generateHanok } from '../render/hanok/HanokGenerator';
import type { PeopleView } from '../render/people/PeopleView';

/**
 * 화면 비교 시험용 견본 판: 정해진 빛·카메라로 건물·공정·사람을 한 장씩 그려 바둑판으로 모은다.
 * 게임 화면과 따로 그리므로 지형·시간·날씨에 흔들리지 않는다 (scripts/visual.cjs가 기준 그림과 견준다).
 */
export interface Sheet { name: string; url: string; cols: number; w: number; h: number; labels: string[] }
const W = 200, H = 150, COLS = 8;

export class Sheets {
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(32, W / H, 0.1, 400);
  private sun = new THREE.DirectionalLight(0xfff2dc, 2.4);
  private rt = new THREE.WebGLRenderTarget(W * 2, H * 2, { colorSpace: THREE.SRGBColorSpace, samples: 0 });
  constructor(private r: THREE.WebGLRenderer) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xb9b48c }));
    ground.position.y = -0.02; ground.receiveShadow = true;
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024);
    this.scene.background = new THREE.Color(0xe9e2d0);
    this.scene.add(ground, new THREE.HemisphereLight(0xf4efe2, 0x8d8566, 1.5), this.sun, this.sun.target);
  }
  private aim(cx: number, cy: number, cz: number, size: number, yaw: number, pitch: number) {
    const d = (size / 2) / Math.tan((this.cam.fov * Math.PI) / 360) * 1.25;
    this.cam.position.set(cx + Math.sin(yaw) * Math.cos(pitch) * d, cy + Math.sin(pitch) * d, cz + Math.cos(yaw) * Math.cos(pitch) * d);
    this.cam.lookAt(cx, cy, cz); this.cam.updateMatrixWorld();
    this.sun.position.set(cx + size, cy + size * 1.6, cz + size * 0.8); this.sun.target.position.set(cx, cy, cz);
    const s = this.sun.shadow.camera; s.left = s.bottom = -size; s.right = s.top = size; s.near = 0.1; s.far = size * 5; s.updateProjectionMatrix();
  }
  /** 그려서 판의 k번째 칸에 (두 배로 그린 것을 줄여 붙인다) */
  private shoot(ctx: CanvasRenderingContext2D, k: number, label: string) {
    this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.cam);
    const buf = new Uint8Array(W * H * 16); this.r.readRenderTargetPixels(this.rt, 0, 0, W * 2, H * 2, buf); this.r.setRenderTarget(null);
    const img = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
      const at = (u: number, v: number) => buf[((H * 2 - 1 - (y * 2 + v)) * W * 2 + x * 2 + u) * 4 + c];
      img.data[(y * W + x) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4; img.data[(y * W + x) * 4 + 3] = 255;
    }
    const X = (k % COLS) * W, Y = Math.floor(k / COLS) * (H + 14);
    ctx.putImageData(img, X, Y); ctx.fillStyle = '#3a3226'; ctx.font = '11px sans-serif'; ctx.fillText(label.slice(0, 26), X + 4, Y + H + 11);
  }
  private board(n: number) { const c = document.createElement('canvas'); c.width = COLS * W; c.height = Math.ceil(n / COLS) * (H + 14); const x = c.getContext('2d')!; x.fillStyle = '#efe8d6'; x.fillRect(0, 0, c.width, c.height); return { c, x }; }
  private out(name: string, c: HTMLCanvasElement, labels: string[]): Sheet { return { name, url: c.toDataURL('image/png'), cols: COLS, w: W, h: H, labels }; }

  private building(def: BuildingDef, variantId: string, stage: number, frac: number, back = false) {
    const v = new BuildingVisual(def, generateHanok(def, { seed: 7, padDepth: 0.3, variantId }));
    v.sync(stage, frac, {}); for (let i = 0; i < 40; i++) v.frame(0.5);
    this.scene.add(v.group); v.group.updateMatrixWorld(true);
    const s = v.model.site, top = v.model.top.y;
    this.aim((s.x0 + s.x1) / 2, top * 0.4, (s.z0 + s.z1) / 2, Math.max(s.x1 - s.x0, s.z1 - s.z0, top) * 0.95 + 0.6, back ? Math.PI - 0.6 : 0.6, 0.42);
    return () => { this.scene.remove(v.group); v.dispose(); for (const g of v.model.geoms.values()) g.dispose(); };
  }
  /** 모든 건물·변형의 완공 모습 (back = 뒤쪽) */
  buildings(back = false): Sheet {
    const all = Registry.buildings().flatMap((def) => variantsOf(def).map((v) => ({ def, v }))), { c, x } = this.board(all.length);
    const labels = all.map(({ def, v }, k) => { const off = this.building(def, v.id, 99, 1, back), l = `${def.name} ${v.name ?? v.id}`; this.shoot(x, k, l); off(); return l; });
    return this.out(back ? 'buildings_back' : 'buildings', c, labels);
  }
  /** 카드 한 장의 장면: 건물 + 딸린 것(연무장의 마당과 세 채, 나루의 배) */
  private scene3(def: BuildingDef) {
    const all = new THREE.Group(), made: BuildingVisual[] = [], extra: THREE.Mesh[] = [];
    const put = (d: BuildingDef, x = 0, z = 0, rot = 0) => {
      const v = new BuildingVisual(d, generateHanok(d, { seed: 7, padDepth: 0.3, variantId: variantsOf(d)[0].id }));
      // 나무는 꽃이나 열매 가운데 하나만 (감나무는 감, 나머지는 꽃)
      v.setStock(d.id === 'gamnamu' ? 'season:flower' : 'season:fruit', 0);
      v.sync(99, 1, {}); for (let i = 0; i < 40; i++) v.frame(0.5);
      v.group.position.set(x, 0, z); v.group.rotation.y = (rot * Math.PI) / 180; all.add(v.group); made.push(v); return v;
    };
    const main = put(def), s = main.model.site;
    for (const a of def.annexes ?? []) put(Registry.building(a.defId), a.x, a.z, a.rot);
    if (def.annexes) { const yard = new THREE.Mesh(new THREE.BoxGeometry(s.x1 - s.x0 + 3, 0.12, s.z1 - s.z0 + 3), new THREE.MeshLambertMaterial({ color: 0xc2a47a })); yard.position.set((s.x0 + s.x1) / 2, -0.05, (s.z0 + s.z1) / 2); yard.receiveShadow = true; extra.push(yard); }
    if (def.role.type === 'ferry') {
      const B = BOATS[def.role.boat], boat = boatMesh(B), sea = new THREE.Mesh(new THREE.BoxGeometry(Math.max(B.len + 1, s.x1 - s.x0), 0.1, B.width + 1.6), new THREE.MeshLambertMaterial({ color: 0x86aebb }));
      sea.position.set((s.x0 + s.x1) / 2, 0, s.z1 + B.width / 2 + 0.6); boat.position.set((s.x0 + s.x1) / 2, 0.06, sea.position.z); boat.castShadow = true; extra.push(sea, boat);
    }
    if (extra.length) all.add(...extra);
    this.scene.add(all); all.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(all), c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3());
    this.aim(c.x, c.y, c.z, Math.hypot(z.x, z.y, z.z) * 1.05, 0.6, def.annexes ? 0.62 : 0.42);
    return () => { this.scene.remove(all); for (const v of made) { v.dispose(); for (const g of v.model.geoms.values()) g.dispose(); } for (const m of extra) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } };
  }
  /** 메뉴·사전 카드: 완공 모습을 비스듬히, 배경 없이 그림자만 (scripts/building-cards.cjs가 파일로 둔다) */
  card(id: string, w = 264, h = 198, k0 = 3): string {
    const def = Registry.building(id), off = this.scene3(def), ground = this.scene.children[0] as THREE.Mesh, g0 = ground.material, bg = this.scene.background;
    const shade = new THREE.ShadowMaterial({ opacity: 0.28 }), rt = new THREE.WebGLRenderTarget(w * k0, h * k0, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
    ground.material = shade; this.scene.background = null;
    const a0 = this.r.getClearAlpha(), c0 = this.r.getClearColor(new THREE.Color()); this.r.setClearColor(0x000000, 0);
    this.r.setRenderTarget(rt); this.r.clear(); this.r.render(this.scene, this.cam);
    const buf = new Uint8Array(w * h * k0 * k0 * 4); this.r.readRenderTargetPixels(rt, 0, 0, w * k0, h * k0, buf); this.r.setRenderTarget(null);
    this.r.setClearColor(c0, a0); ground.material = g0; this.scene.background = bg; shade.dispose(); rt.dispose(); off();
    // 그린 데만 남겨 두 배 그림으로 (투명도에 곱해진 색을 되돌린다)
    const W2 = w * k0, H2 = h * k0, big = document.createElement('canvas'); big.width = W2; big.height = H2;
    const x = big.getContext('2d')!, img = x.createImageData(W2, H2); let x0 = W2, x1 = 0, y0 = H2, y1 = 0;
    for (let y = 0; y < H2; y++) for (let u = 0; u < W2; u++) {
      const i = ((H2 - 1 - y) * W2 + u) * 4, k = (y * W2 + u) * 4, a = buf[i + 3];
      for (let c = 0; c < 3; c++) img.data[k + c] = a ? Math.min(255, (buf[i + c] * 255) / a) : 0;
      img.data[k + 3] = a; if (a > 100) { x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
    x.putImageData(img, 0, 0);
    // 건물이 칸에 꽉 차게 (여백 4%)
    const c = document.createElement('canvas'), o = c.getContext('2d')!, k = Math.min((w * 0.92) / (x1 - x0 + 1), (h * 0.92) / (y1 - y0 + 1)); c.width = w; c.height = h; o.imageSmoothingQuality = 'high';
    o.translate(w / 2, h / 2); o.scale(k, k); o.drawImage(big, -(x0 + x1) / 2, -(y0 + y1) / 2);
    return c.toDataURL('image/webp', 0.86);
  }
  /** 짓는 단계마다 (대표 건물) */
  stages(ids: string[]): Sheet {
    const all = ids.flatMap((id) => { const def = Registry.building(id); return def.stages.map((s, i) => ({ def, s, i })); }), { c, x } = this.board(all.length);
    const labels = all.map(({ def, s, i }, k) => { const off = this.building(def, variantsOf(def)[0].id, i, 0.7), l = `${def.name} ${s.id}`; this.shoot(x, k, l); off(); return l; });
    return this.out('stages', c, labels);
  }
  /** 사람 외형 × 동작 (게임의 사람 그리기를 잠시 빌린다) */
  people(P: PeopleView, looks: AppearanceDef[], at: { x: number; y: number; z: number }): Sheet {
    const motions = ['idle', 'walk', 'run', 'carryJige', 'carryHead', 'tap:stand', 'fidget:squat', 'water'] as string[];
    const all = looks.flatMap((look) => motions.map((m) => ({ look, m }))), { c, x } = this.board(all.length);
    const keep = { s: P.showcase, m: P.motion, r: P.showRes, p: P.group.parent }, y0 = this.scene.children[0].position.y;
    this.scene.add(P.group); this.scene.children[0].position.set(at.x, at.y, at.z);
    const labels = all.map(({ look, m }, k) => {
      P.showcase = [{ look, seed: 11, x: at.x, z: at.z, heading: 0 }]; P.motion = m as typeof P.motion; P.showRes = 'stone';
      P.restart(); this.aim(at.x, at.y + 0.95, at.z, 2.3, 0.7, 0.18);
      for (let i = 0; i < 25; i++) P.frame(1 / 30, this.cam);
      const l = `${look.name ?? look.id} ${m}`; this.shoot(x, k, l); return l;
    });
    P.showcase = keep.s; P.motion = keep.m; P.showRes = keep.r; keep.p?.add(P.group); this.scene.children[0].position.set(0, y0, 0);
    return this.out('people', c, labels);
  }
}
