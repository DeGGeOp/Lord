import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { INK, type InkLook, type InkTier } from '../data/lobbyInk';
import { REGIONS } from '../data/regions';
import { type LobbyLand } from './lobbyData';
import { COMMON, COMPOSITE, FLAG_F, FLAG_V, LABEL_F, LABEL_V, LAND_F, LAND_V, QUAD_V, SEA_F, SEA_V } from './inkShaders';

const rad = THREE.MathUtils.degToRad;
/** 게임 한반도 자료와 같은 투영 (tools/korea/build.py) */
const lonLat = (lon: number, lat: number): [number, number] => [(lon - 127.5) * Math.cos(rad(lat)) * 111.195, (38.05 - lat) * 111.195];
/** 화면 위 옛 지도의 자리: 지도 원점(px) · 지도 한 칸의 크기(px) */
export interface ChartFit { x: number; y: number; k: number }
interface Pose { x: number; z: number; from: number; dist: number; pitch: number; side: number }
const cat = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/** 두 번 흐린 높이 (칸 r) */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = src, b = new Float32Array(src.length);
  for (let p = 0; p < 2; p++) {
    const t = new Float32Array(src.length);
    for (let j = 0; j < h; j++) { let s = 0; for (let i = -r; i < w; i++) { if (i + r < w) s += a[j * w + i + r]; if (i - r - 1 >= 0) s -= a[j * w + i - r - 1]; if (i >= 0) t[j * w + i] = s / (2 * r + 1); } }
    b = new Float32Array(src.length);
    for (let i = 0; i < w; i++) { let s = 0; for (let j = -r; j < h; j++) { if (j + r < h) s += t[(j + r) * w + i]; if (j - r - 1 >= 0) s -= t[(j - r - 1) * w + i]; if (j >= 0) b[j * w + i] = s / (2 * r + 1); } }
    a = b;
  }
  return b;
}

/** 이어 붙는 잡음 네 장 (굵은 구름 · 잔 구름 · 붓결 · 종이결) */
function noiseTex(): THREE.DataTexture {
  const N = 256, out = new Uint8Array(N * N * 4), rnd = mulberry32(77);
  const layer = (freqs: number[]) => {
    const a = new Float32Array(N * N); let amp = 1;
    for (const f of freqs) {
      const g = Float32Array.from({ length: f * f }, () => rnd());
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const u = (i / N) * f, v = (j / N) * f, i0 = u | 0, j0 = v | 0; let x = u - i0, y = v - j0; x = x * x * (3 - 2 * x); y = y * y * (3 - 2 * y);
        const i1 = (i0 + 1) % f, j1 = (j0 + 1) % f;
        a[j * N + i] += amp * ((g[j0 * f + i0] * (1 - x) + g[j0 * f + i1] * x) * (1 - y) + (g[j1 * f + i0] * (1 - x) + g[j1 * f + i1] * x) * y);
      }
      amp *= 0.55;
    }
    let lo = 1e9, hi = -1e9; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return a.map((v) => (v - lo) / (hi - lo));
  };
  const L = [layer([4, 8, 16, 32]), layer([8, 16, 32, 64]), layer([32, 64, 128]), layer([64, 128, 256])];
  for (let k = 0; k < N * N; k++) for (let c = 0; c < 4; c++) out[k * 4 + c] = L[c][k] * 255;
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/**
 * 수묵화풍 한반도: 지형 한 장 + 바다 한 장을 그린 뒤, 화면 한 번에 먹 윤곽선·흐르는 구름·한지 결을 얹는다.
 * 게임 본편(시뮬레이션·AI)과 상관없이 혼자 돈다.
 */
export class InkKorea {
  readonly renderer: THREE.WebGLRenderer;
  readonly cam = new THREE.PerspectiveCamera(INK.fov, 1, 8, 6000);
  private scene = new THREE.Scene();
  private over = new THREE.Scene();
  private quad = new THREE.Scene();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private rt!: THREE.WebGLRenderTarget;
  private u!: Record<string, THREE.IUniform>;
  private labels: { id: string; at: THREE.Vector3; mat: THREE.ShaderMaterial; mesh: THREE.Mesh }[] = [];
  private ground = new THREE.Group();
  private size = [1, 1];
  /** 새 게임에서 겹칠 지역 선택 지도 */
  chart: ChartFit | null = null;
  private poses: Pose[] = [];
  private times: number[] = [];
  mouse = new THREE.Vector2();
  /** 0 = 수묵 연출, 1 = 위에서 본 옛 지도 */
  map = 0;

  constructor(host: HTMLElement, private land: LobbyLand, readonly look: InkLook, public tier: InkTier) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    r.autoClear = false; host.appendChild(r.domElement);
    let t = 0; const sum = INK.path.reduce((s, p) => s + p.w, 0);
    for (const p of INK.path) { const [x, z] = lonLat(p.at[0], p.at[1]); this.poses.push({ x, z, from: p.from, dist: p.dist, pitch: p.pitch, side: p.side }); this.times.push(t); t += p.w / sum; }
    this.times.push(1);
    this.build(); this.setTier(tier);
  }
dispose() { this.rt?.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer.domElement.remove(); }

  private build() {
    const { land } = this, { w, h, cell, x0, z0 } = land, n = w * h, c = (s: string) => ({ value: new THREE.Color().setStyle(s, THREE.LinearSRGBColorSpace) });
    const km = land.height, wide = blur(km, w, h, Math.round(14 / cell)), near = blur(km, w, h, Math.round(4 / cell)), half = new Uint16Array(n * 4), H = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < n; k++) { half[k * 4] = H(km[k]); half[k * 4 + 1] = H(wide[k]); half[k * 4 + 2] = H(near[k]); half[k * 4 + 3] = H(land.sdf[k]); }
    const tex = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    const reg = new THREE.DataTexture(land.reg as Uint8Array<ArrayBuffer>, w, h, THREE.RedFormat); reg.needsUpdate = true; reg.unpackAlignment = 1;
    const L = INK.looks[this.look], s = INK.sun;
    this.u = {
      uLand: { value: tex }, uReg: { value: reg }, uLines: { value: this.lines() }, uNoise: { value: noiseTex() },
      uOrg: { value: new THREE.Vector2(x0, z0) }, uSize: { value: new THREE.Vector2(w * cell, h * cell) }, uCell: { value: cell }, uSlices: { value: 8 }, uLift: { value: INK.lift }, uTime: { value: 0 }, uMap: { value: 0 },
      uCam: { value: this.cam.position }, uLit: { value: new THREE.Vector3(...(this.look === 'dusk' ? [-0.85, 0.35, -0.4] : [-0.5, 0.75, -0.45]) as [number, number, number]).normalize() },
      uHot: { value: -1 }, uHotK: { value: 0 }, uTints: { value: REGIONS.map((r) => c(r.mapColor).value) },
      uSun: { value: new THREE.Vector3(Math.sin(rad(s.az)) * Math.cos(rad(s.alt)), Math.sin(rad(s.alt)), -Math.cos(rad(s.az)) * Math.cos(rad(s.alt))) }, uSunR: { value: Math.cos(rad(s.r)) }, uGlow: { value: L.glow },
      cPaper: c(L.paper), cSky: c(L.sky), cFar: c(L.far), cInk: c(L.ink), cWash: c(L.wash), cSea: c(L.sea), cSeaInk: c(L.seaInk), cCloud: c(L.cloud), cCloudLow: c(L.cloudLow), cSun: c(L.sun),
      tColor: { value: null }, tDepth: { value: null }, uPx: { value: new THREE.Vector2() }, uInv: { value: new THREE.Matrix4() },
    };
    const mat = (v: string, f: string, o: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: COMMON + v, fragmentShader: COMMON + f, ...o });
    this.landMat = mat(LAND_V, LAND_F); this.scene.add(this.ground);
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), mat(SEA_V, SEA_F)));
    // 깃발
    const fg = new THREE.PlaneGeometry(1, 1, 8, 1).translate(0.5, 0, 0), fm = mat(FLAG_V, FLAG_F, { side: THREE.DoubleSide });
    const flags = new THREE.InstancedMesh(fg, fm, REGIONS.length * 2), O = new THREE.Object3D(); flags.frustumCulled = false;
    REGIONS.forEach((r, i) => {
      const [x, z] = land.at[land.ids.indexOf(r.id)], y = km[Math.floor((z - z0) / cell) * w + Math.floor((x - x0) / cell)] * INK.lift;
      O.position.set(x, y, z); O.updateMatrix(); flags.setMatrixAt(i * 2, O.matrix); flags.setColorAt(i * 2, c(INK.flags[r.id]).value); flags.setMatrixAt(i * 2 + 1, O.matrix); flags.setColorAt(i * 2 + 1, c(L.ink).value);
      this.label(r.id, r.name, new THREE.Vector3(x, y + 24, z));
    });
    const kind = new Float32Array(REGIONS.length * 2).map((_, i) => i % 2); fg.setAttribute('kind', new THREE.InstancedBufferAttribute(kind, 1)); this.scene.add(flags);
    this.quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat(QUAD_V, COMPOSITE, { depthTest: false, depthWrite: false })));
  }

  /** 강(r) · 지역 경계(g) 붓선: 1km = 2점 */
  private lines(): THREE.Texture {
    const v = this.land, K = 2, cw = Math.floor(v.w * v.cell * K), ch = Math.floor(v.h * v.cell * K), draw = (f: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.scale(K, K); g.translate(-v.x0, -v.z0); f(g); return g.getImageData(0, 0, c.width, c.height).data; };
    const river = draw((g) => { for (const q of v.rivers) { for (let i = 0; i + 1 < q.length; i++) { const a = q[Math.max(0, i - 1)], b = q[i], c = q[i + 1]; g.lineWidth = 0.5 + Math.sqrt(b[2]) * 0.014; g.beginPath(); g.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); g.quadraticCurveTo(b[0], b[1], (b[0] + c[0]) / 2, (b[1] + c[1]) / 2); g.stroke(); } } });
    const line = draw((g) => { g.lineWidth = 1.5; for (const b of v.borders) { g.beginPath(); b.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); g.stroke(); } });
    const n = cw * ch, out = new Uint8Array(n * 2); for (let k = 0; k < n; k++) { out[k * 2] = river[k * 4]; out[k * 2 + 1] = line[k * 4]; }
    const t = new THREE.DataTexture(out, cw, ch, THREE.RGFormat); t.unpackAlignment = 1; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }

  /** 세로로 쓴 붓글씨: 먹이 번지듯 드러낸다 */
  private label(id: string, name: string, at: THREE.Vector3) {
    const c = document.createElement('canvas'); c.width = 192; c.height = 384; const g = c.getContext('2d')!;
    g.font = "170px 'Sangryang Title EastSea'"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    const put = () => [...name].forEach((ch, i) => g.fillText(ch, 96, 108 + i * 165));
    // 흐린 바탕 위에 또렷한 글씨: 문턱을 낮추며 번져 나온다
    g.filter = 'blur(14px)'; put(); put(); g.filter = 'none'; put();
    const tex = new THREE.CanvasTexture(c), mat = new THREE.ShaderMaterial({ uniforms: { ...this.u, tText: { value: tex }, uAt: { value: at }, uK: { value: 0 }, uAsp: { value: 1 }, uSide: { value: 1 } }, vertexShader: COMMON + LABEL_V, fragmentShader: COMMON + LABEL_F, transparent: true, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 2), mat); mesh.frustumCulled = false; mesh.visible = false; this.over.add(mesh); this.labels.push({ id, at, mat, mesh });
  }

  private landMat!: THREE.Material;
  /** 단계를 바꾼다: 땅 촘촘함 · 구름 겹 · 화면 배율 */
  setTier(tier: InkTier) {
    this.tier = tier; const { w, h, cell, x0, z0, sdf } = this.land, T = INK.tiers[tier], S = 96, n = Math.round(S / cell); this.u.uSlices.value = T.slices;
    for (const m of this.ground.children) (m as THREE.Mesh).geometry.dispose(); this.ground.clear();
    // 조각마다 화면 밖이면 그리지 않고, 바다뿐인 조각은 만들지 않는다
    for (let j = 0; j < h; j += n) for (let i = 0; i < w; i += n) {
      let any = false; for (let b = j; b < Math.min(h, j + n) && !any; b += 3) for (let a = i; a < Math.min(w, i + n); a += 3) if (sdf[b * w + a] > -4) { any = true; break; }
      if (!any) continue;
      const q = Math.round(S / T.cell), cx = x0 + i * cell + S / 2, cz = z0 + j * cell + S / 2, g = new THREE.PlaneGeometry(S, S, q, q).rotateX(-Math.PI / 2).translate(cx, 0, cz);
      g.deleteAttribute('normal'); g.deleteAttribute('uv'); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 15, cz), S * 0.95);
      this.ground.add(new THREE.Mesh(g, this.landMat));
    }
    this.resize();
  }

  resize(w = innerWidth, h = innerHeight) {
    this.size = [w, h]; const T = INK.tiers[this.tier], pr = Math.min(devicePixelRatio * Math.min(1, T.ratio), T.ratio); this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const W = Math.round(w * pr), H = Math.round(h * pr); this.rt?.dispose();
    this.rt = new THREE.WebGLRenderTarget(W, H, { samples: T.msaa, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) });
    this.u.tColor.value = this.rt.texture; this.u.tDepth.value = this.rt.depthTexture; this.u.uPx.value.set(1 / W, 1 / H);
  }

  private pose(t: number): Pose {
    const f = ((t / INK.loop) % 1 + 1) % 1, n = this.poses.length; let i = 0; while (this.times[i + 1] <= f) i++;
    const q = (f - this.times[i]) / (this.times[i + 1] - this.times[i]), P = (k: number) => this.poses[(i + k + n) % n], o = {} as Pose;
    for (const k of ['x', 'z', 'from', 'dist', 'pitch', 'side'] as const) o[k] = k === 'dist' ? Math.exp(cat(Math.log(P(-1)[k]), Math.log(P(0)[k]), Math.log(P(1)[k]), Math.log(P(2)[k]), q)) : cat(P(-1)[k], P(0)[k], P(1)[k], P(2)[k], q);
    return o;
  }

  /** 카메라를 그 순간의 자리에 놓는다 */
  private aim(t: number) {
    const p = this.pose(t), mix = THREE.MathUtils.lerp, s = THREE.MathUtils.smootherstep(this.map, 0, 0.8), [W, H] = this.size;
    // 옛 지도의 자리에 땅이 꼭 겹치는 높이와 화면 치우침 (지도가 아직 없으면 화면 가운데 가득)
    const f = this.chart ?? { k: H / 1040, x: W / 2 - (H / 1040) * 270, y: 0 }, C = INK.chart, tall = H / (2 * Math.tan(rad(INK.fov / 2)) * C.k * f.k);
    const a = rad(mix(p.from + this.mouse.x * INK.parallax.yaw, 180, s)), b = rad(mix(p.pitch + this.mouse.y * INK.parallax.pitch, 89.99, s)), d = Math.exp(mix(Math.log(p.dist), Math.log(tall), s)), x = mix(p.x, 0, s), z = mix(p.z, 0, s), y = mix(8, 0, s);
    this.cam.setViewOffset(W, H, -mix(p.side * W, f.x + C.x * f.k - W / 2, s), -mix(0, f.y + C.y * f.k - H / 2, s), W, H);
    this.cam.position.set(x + Math.sin(a) * Math.cos(b) * d, y + Math.sin(b) * d, z - Math.cos(a) * Math.cos(b) * d); this.cam.lookAt(x, y, z); this.cam.updateMatrixWorld();
  }

  render(t: number) {
    const e = this.map, r = this.renderer; this.cast(t); this.aim(t);
    this.u.uTime.value = t; this.u.uMap.value = THREE.MathUtils.smoothstep(e, 0.4, 0.95);
    this.u.uInv.value.multiplyMatrices(this.cam.matrixWorld, this.cam.projectionMatrixInverse);
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.cam); r.setRenderTarget(null); r.render(this.quad, this.flat); r.render(this.over, this.cam);
  }

  private turn = -1; private who = -1;
  /** 한 지역씩: 화면에서 메뉴에 가리지 않는 곳에 있는 이름을 고른다 */
  private cast(t: number) {
    const C = INK.label, T = C.gap + C.inn + C.hold + C.out, n = Math.floor(t / T), q = t - n * T - C.gap;
    if (n !== this.turn) {
      this.turn = n; const last = this.who, v = new THREE.Vector3(), score = this.labels.map(() => 0), side = this.labels.map(() => 0); let best = -1e9; this.who = -1;
      // 카메라가 흐르므로 나타날 때·한창일 때·사라질 때를 미리 보고, 내내 화면 안에 있는 지역만 (메뉴에 가리면 셰이더가 옆으로 비킨다)
      for (const f of [0, 0.35, 0.7, 1]) { this.aim(n * T + C.gap + f * (T - C.gap)); this.labels.forEach((l, i) => { v.copy(l.at).project(this.cam); const ax = Math.abs(v.x); side[i] += v.x; score[i] += v.z < 1 && ax < 0.95 && Math.abs(v.y) < 0.9 ? (i === last ? -2 : 0) - Math.abs(ax - 0.55) - Math.abs(v.y) * 0.4 : -1e3; }); }
      score.forEach((q, i) => { if (q > -900 && q > best) { best = q; this.who = i; } });
      if (this.who >= 0) this.labels[this.who].mat.uniforms.uSide.value = side[this.who] < 0 ? -1 : 1;
    }
    const k = q < 0 ? 0 : q < C.inn ? q / C.inn : q < C.inn + C.hold ? 1 : Math.max(0, 1 - (q - C.inn - C.hold) / C.out);
    this.labels.forEach((l, i) => { l.mesh.visible = i === this.who && k > 0 && this.map < 0.05; l.mat.uniforms.uK.value = k; l.mat.uniforms.uAsp.value = this.cam.aspect; });
    this.u.uHot.value = this.who < 0 ? -1 : this.who + 1; this.u.uHotK.value = k * (1 - this.u.uMap.value);
  }
}
