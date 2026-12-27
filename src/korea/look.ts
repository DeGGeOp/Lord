import * as THREE from 'three';
import { KOREA } from '../data/koreaWorld';
import { REGIONS } from '../data/regions';
import { PALETTE } from '../render/palette';
import { lonLat, type KoreaPrep, type KoreaVectors } from './KoreaTerrain';

/** 지형·바다·강이 함께 쓰는 셰이더 값 */
export interface KoreaUniforms {
  uOrigin: { value: THREE.Vector2 };
  /** 지역 색(rgb) + 안개(a) · 국경까지 거리(r)·해안까지(g) */
  uRegion: { value: THREE.Texture };
  uLines: { value: THREE.Texture };
  /** 지도 크기 (m) */
  uSize: { value: THREE.Vector2 };
  /** 지도 보기 0~1 · 지역 색 켜기 0~1 · 국경 켜기 0~1 · 1픽셀 크기(거리 1m당) · 국경 띠 폭 */
  uMap: { value: number }; uTint: { value: number }; uBorder: { value: number }; uPx: { value: number };
  uKm: { value: number };
  /** 정착 지대 짙기 · 표시 켜기 0~1 */
  uSettle: { value: THREE.Texture }; uZones: { value: number };
  /** 큰물로 강이 불어 오른 정도 0~1 */
  uFlood: { value: number };
}

/** 국경 거리 글(texture) 해상도: 실제 1km당 점 */
const LINE_K = 2;
/** 국경까지 담는 거리 (실제 km) · 해안까지 */
const B_MAX = 8, C_MAX = 24;

export function makeUniforms(prep: KoreaPrep, v: KoreaVectors, sdf: Float32Array): KoreaUniforms {
  const { w, h } = prep, n = w * h;
  const a = new Uint8Array(n * 4);
  const cols = REGIONS.map((r) => new THREE.Color(r.mapColor).convertLinearToSRGB());
  const M = KOREA.beyond.mist;
  // 바다 칸은 가까운 지역 색 (물가에서 색이 섞이지 않게)
  const near = Uint8Array.from(prep.reg);
  for (let pass = 0; pass < 6; pass++) { const s = Uint8Array.from(near); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; if (!s[k]) near[k] = s[k - 1] || s[k + 1] || s[k - w] || s[k + w]; } }
  for (let k = 0; k < n; k++) {
    const c = near[k] >= 1 && near[k] <= 9 ? cols[near[k] - 1] : PALETTE.paper;
    a[k * 4] = c.r * 255; a[k * 4 + 1] = c.g * 255; a[k * 4 + 2] = c.b * 255;
    a[k * 4 + 3] = THREE.MathUtils.smoothstep(prep.beyond[k] * prep.km, M[0], M[1]) * 255;
  }
  const region = new THREE.DataTexture(a, w, h, THREE.RGBAFormat);
  region.colorSpace = THREE.SRGBColorSpace;
  const lw = w * LINE_K, lh = h * LINE_K, b = new Uint8Array(lw * lh * 2);
  for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) {
    const u = Math.min(w - 1.001, i / LINE_K), t = Math.min(h - 1.001, j / LINE_K), i0 = u | 0, j0 = t | 0, fx = u - i0, fz = t - j0, k = j0 * w + i0;
    const s = (sdf[k] * (1 - fx) + sdf[k + 1] * fx) * (1 - fz) + (sdf[k + w] * (1 - fx) + sdf[k + w + 1] * fx) * fz;
    b[(j * lw + i) * 2] = 255; b[(j * lw + i) * 2 + 1] = THREE.MathUtils.clamp(s / C_MAX * 0.5 + 0.5, 0, 1) * 255;
  }
  for (const l of v.borders) {
    if (!l.a) continue;   // 나라 밖 경계는 강과 안개가 대신한다
    for (let q = 0; q + 1 < l.p.length; q++) {
      const [ax, az] = l.p[q], [bx, bz] = l.p[q + 1], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - B_MAX - prep.x0) * LINE_K)), i1 = Math.min(lw - 1, Math.ceil((Math.max(ax, bx) + B_MAX - prep.x0) * LINE_K));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - B_MAX - prep.z0) * LINE_K)), j1 = Math.min(lh - 1, Math.ceil((Math.max(az, bz) + B_MAX - prep.z0) * LINE_K));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i / LINE_K + prep.x0, z = j / LINE_K + prep.z0, t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1);
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t), m = (d / B_MAX) * 255, k = (j * lw + i) * 2;
        if (m < b[k]) b[k] = m;
      }
    }
  }
  for (const [, lon, lat] of KOREA.islets) {   // 작은 섬은 지도에 점으로
    const [x, z] = lonLat(lon, lat), ci = (x - prep.x0) * LINE_K, cj = (z - prep.z0) * LINE_K;
    for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const k = (Math.round(cj + j) * lw + Math.round(ci + i)) * 2 + 1; if (k > 0 && k < b.length) b[k] = Math.max(b[k], THREE.MathUtils.clamp((1.6 - Math.hypot(i, j) / LINE_K) / C_MAX * 0.5 + 0.5, 0, 1) * 255); }
  }
  const lines = new THREE.DataTexture(b, lw, lh, THREE.RGFormat);
  const settle = new THREE.DataTexture(Uint8Array.from(prep.settle, (x) => x * 255), w, h, THREE.RedFormat);
  for (const t of [region, lines, settle]) { t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; t.unpackAlignment = 1; }
  return {
    uOrigin: { value: new THREE.Vector2() }, uRegion: { value: region }, uLines: { value: lines },
    uSize: { value: new THREE.Vector2(w * prep.km, h * prep.km) },
    uMap: { value: 0 }, uTint: { value: 0 }, uBorder: { value: 1 }, uPx: { value: 0.001 }, uKm: { value: prep.km }, uSettle: { value: settle }, uZones: { value: 0 }, uFlood: { value: 0 },
  };
}

const COMMON = /* glsl */ `
#define PAPER ${PALETTE.paper.r.toFixed(3)}, ${PALETTE.paper.g.toFixed(3)}, ${PALETTE.paper.b.toFixed(3)}
uniform sampler2D uRegion, uLines, uSettle; uniform float uZones; uniform vec2 uSize; uniform float uMap, uTint, uBorder, uPx, uKm;
varying vec2 vWorld;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
/* 한지 결: 화면이 아니라 땅에 붙은 옅은 얼룩 */
float paperGrain(vec2 w) { vec2 g = w / (uKm * 9.0); vec2 i = floor(g), f = fract(g); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y); }
/* 지도 종이 가장자리: 그림이 끝나는 곳은 빈 한지로 */
float sheet(vec2 w) { vec2 e = vec2(1.02, 0.545) - abs(w / uSize.y); return smoothstep(0.0, 0.05, min(e.x, e.y) + (paperGrain(w * 0.5) - 0.5) * 0.03); }
/* 자료 밖 북쪽 대륙: 서쪽은 요동 바닷가, 동쪽은 연해주 바닷가 언저리에서 이어 붙인다 (0 바다 ~ 1 안개 낀 뭍) */
float northLand(vec2 w) { vec2 k = w / uKm; float line = mix(-150.0, -565.0, smoothstep(-430.0, 430.0, k.x)) + (paperGrain(w) - 0.5) * 60.0;
  float outside = max(smoothstep(-405.0, -432.0, k.x), max(smoothstep(405.0, 432.0, k.x), smoothstep(-590.0, -615.0, k.y)));
  return outside * max(smoothstep(line + 30.0, line - 30.0, k.y), smoothstep(-600.0, -625.0, k.y)); }
vec3 blank(vec2 w) { return vec3(0.80, 0.745, 0.61) * (0.95 + 0.08 * paperGrain(w)); }
vec3 seaPaper(float coast, vec2 w) {
  vec3 c = mix(vec3(0.60, 0.665, 0.63), vec3(0.485, 0.565, 0.55), smoothstep(0.0, -20.0, coast));
  /* 물가를 따라 옛 지도의 물결 줄 */
  float ring = abs(fract(coast / 2.6) - 0.5) * 2.0;
  c = mix(c, vec3(0.36, 0.44, 0.44), (1.0 - smoothstep(0.0, 0.32, ring)) * smoothstep(-9.0, -1.0, coast) * 0.4 * step(coast, 0.0));
  return c * (0.96 + 0.07 * paperGrain(w));
}
`;
const WORLD_VERT = 'vWorld = (modelMatrix * vec4(transformed, 1.0)).xz + uOrigin;';

function patch(mat: THREE.Material, u: KoreaUniforms, vert: string, frag: string, after = 'opaque_fragment') {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uOrigin; uniform float uMap;\nvarying vec2 vWorld;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${vert}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}`).replace(`#include <${after}>`, `${frag}\n#include <${after}>`);
  };
  mat.customProgramCacheKey = () => vert + frag;
}

/** 지형: 저폴리 정점색 + 국경 띠·지역 색 + 지도 보기 (종이·먹 음영) + 국경 너머 안개 */
export function terrainMaterial(u: KoreaUniforms): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  // 지도 보기에서는 해안을 자료 그대로 그리므로 땅을 바다 위로 들어 올린다
  patch(m, u, `${WORLD_VERT} transformed.y = mix(transformed.y, max(transformed.y, 1.0) + 2.0, step(0.5, uMap));`, /* glsl */ `
    vec2 uvk = vWorld / uSize + 0.5 + 0.5 / vec2(textureSize(uRegion, 0));
    vec4 rg = texture2D(uRegion, uvk);
    vec2 ln = texture2D(uLines, vWorld / uSize + 0.5 + 0.5 / vec2(textureSize(uLines, 0))).rg;
    float inside = step(0.0, uvk.x) * step(uvk.x, 1.0) * step(0.0, uvk.y) * step(uvk.y, 1.0);
    float coast = mix(-24.0, (ln.g - 0.5) * 48.0, inside);
    float bd = ln.r * ${B_MAX.toFixed(1)} * uKm;
    float px = max(length(fwidth(vWorld)) * 0.7, 1e-3);
    float landy = smoothstep(-px, px, coast * uKm);
    /* 땅 위: 옅은 국경 띠 + 지역 색 */
    float mist = rg.a;
    float bw = max(${(KOREA.border.width / 2).toFixed(2)}, px * 1.5);
    float band = (1.0 - smoothstep(bw * 0.45, bw, bd)) * (1.0 - mist) * uBorder * landy;
    outgoingLight = mix(outgoingLight, outgoingLight * 0.35 + rg.rgb * 0.62, uTint * ${KOREA.border.tint.toFixed(2)} * 1.5 * (1.0 - mist) * step(0.3, vWorldY));
    outgoingLight = mix(outgoingLight, vec3(0.45, 0.10, 0.06), band * ${KOREA.border.alpha.toFixed(2)} * step(0.1, vWorldY));
    /* 옛 종이 지도 */
    if (uMap > 0.001) {
      float lum = dot(outgoingLight, vec3(0.3, 0.5, 0.2));
      float slope = 1.0 - abs(wn.y);
      vec3 land = mix(vec3(0.80, 0.735, 0.585), rg.rgb, 0.30 + 0.45 * uTint);
      land *= 0.94 + 0.10 * paperGrain(vWorld);
      float light = dot(wn * sign(wn.y), normalize(vec3(-0.5, 0.7, -0.45)));
      land *= mix(1.0, clamp(0.45 + light * 0.78, 0.5, 1.12), 0.55 * (1.0 - min(1.0, mist * 2.5)));
      land = mix(land, vec3(0.235, 0.215, 0.18), smoothstep(0.10, 0.45, slope) * 0.30 * (1.0 - min(1.0, mist * 3.0)));
      land = mix(land, blank(vWorld), min(1.0, mist * 1.4));
      float edge = 1.0 - smoothstep(px * 0.9, px * 2.0, abs(coast * uKm));
      land = mix(land, vec3(0.42, 0.13, 0.08), band * 0.75);
      vec3 paper = mix(seaPaper(coast, vWorld), land, landy);
      paper = mix(paper, vec3(0.16, 0.16, 0.15), edge * 0.7 * (1.0 - mist));
      outgoingLight = mix(outgoingLight, mix(blank(vWorld), paper, sheet(vWorld) * (1.0 - northLand(vWorld))), uMap);
    }
    outgoingLight = mix(outgoingLight, vec3(PAPER), mist * 0.94 * (1.0 - uMap));
    /* 정착 지대 표시: 옅은 노란 바탕과 가장자리 줄 */
    if (uZones > 0.5) { float sv = texture2D(uSettle, uvk).r, sw = max(fwidth(sv), 1e-4);
      outgoingLight = mix(outgoingLight, vec3(0.86, 0.60, 0.16), smoothstep(0.45, 0.55, sv) * 0.30 * landy);
      outgoingLight = mix(outgoingLight, vec3(0.62, 0.30, 0.05), (1.0 - smoothstep(sw, sw * 2.5, abs(sv - 0.5))) * 0.8 * landy); }
  `);
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r);
    s.vertexShader = s.vertexShader.replace('varying vec2 vWorld;', 'varying vec2 vWorld; varying float vWorldY; varying vec3 vWorld3;')
      .replace('#include <project_vertex>', 'vWorldY = transformed.y; vWorld3 = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>')
      // 8비트 sRGB 정점색 → 선형
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix(vColor.rgb / 12.92, pow((vColor.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, vColor.rgb));');
    // 타일 치마(곧은 벽)는 땅처럼 밝힌다 — 이음매가 검은 점선으로 비치지 않게
    s.fragmentShader = s.fragmentShader.replace('varying vec2 vWorld;', 'varying vec2 vWorld; varying float vWorldY; varying vec3 vWorld3;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 wn = inverseTransformDirection(normal, viewMatrix); if (abs(wn.y) < 0.13) { wn = vec3(0.0, 1.0, 0.0); normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); }');
  };
  return m;
}

/** 바다: 큰 판 하나. 물가는 옅고 흰 물결 띠, 먼바다는 짙게 */
export function seaMaterial(u: KoreaUniforms): THREE.Material {
  const m = new THREE.MeshPhongMaterial({ color: PALETTE.water, transparent: true, opacity: 0.86, shininess: 60, specular: new THREE.Color(0x8a8f86) });
  patch(m, u, WORLD_VERT, /* glsl */ `
    vec2 uvl = vWorld / uSize + 0.5;
    float ins = step(0.0, uvl.x) * step(uvl.x, 1.0) * step(0.0, uvl.y) * step(uvl.y, 1.0);
    float coast = mix(-24.0, (texture2D(uLines, uvl + 0.5 / vec2(textureSize(uLines, 0))).g - 0.5) * 48.0, ins);
    float deep = smoothstep(-1.0, -14.0, coast);
    outgoingLight *= mix(1.10, 0.80, deep);
    diffuseColor.a = mix(diffuseColor.a, 1.0, max(deep, uMap));
    float nl = northLand(vWorld);
    outgoingLight = mix(outgoingLight, vec3(PAPER), nl * 0.94);
    diffuseColor.a = max(diffuseColor.a, nl);
    outgoingLight = mix(outgoingLight, mix(blank(vWorld), seaPaper(coast, vWorld), sheet(vWorld) * (1.0 - nl)), uMap);
  `);
  return m;
}
