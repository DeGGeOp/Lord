import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { variantsOf, type BuildingDef } from '../data/buildings/types';
import type { AppearanceDef } from '../data/appearance/types';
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
