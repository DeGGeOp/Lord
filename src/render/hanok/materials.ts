import * as THREE from 'three';
import type { MatKey } from '../../data/buildings/types';

/** 재질 기본색 (산수화 팔레트와 어울리는 저채도) */
export const BASE_COLORS: Record<MatKey, number> = {
  earth: 0xa58c66,       // 새로 고른 흙
  stake: 0x8a6a48,
  rope: 0xb59a68,
  stone: 0xa8a69b,       // 다듬은 장대석
  fieldstone: 0x9d978a,  // 막돌
  fill: 0x9a8566,        // 기단 속채움 흙
  wood: 0x7d5a3e,        // 기둥·도리
  woodDark: 0x5d4433,
  beam: 0x7e5e42,        // 보·창방
  bamboo: 0xa7995e,      // 비계
  lath: 0xb08f5f,        // 외(욋가지)
  clay: 0xcbb995,        // 흙벽
  plaster: 0xe6dfcf,     // 회벽
  paper: 0xf0e8d0,       // 창호지
  lattice: 0x6e5440,     // 창살
  deck: 0x9b7b58,        // 개판
  soil: 0x8f7a5c,        // 적심·보토
  hwangto: 0xb4834a,     // 황토 (흙채취장 흙 더미)
  mud: 0x7a5a3a,         // 물에 갠 젖은 흙
  mat: 0xb7a271,         // 거적 (볏짚 깔개)
  thatch: 0xb09764,      // 볏짚
  tile: 0x5a5e62,        // 암키와
  tileDark: 0x464a4f,    // 수키와·마루
  ridgePlaster: 0xdcd6c8,// 양성
  flag: 0x9c2f26,
  pole: 0x6a4e38,
  floor: 0xa98259,       // 마루널 (청판)
  jangpan: 0xd8b25e,     // 장판 (콩기름 먹인 누런 종이)
  ondol: 0x8d8478,       // 구들장
  hearth: 0x2a221c,      // 아궁이 속 (그을음)
  floorFrame: 0x7a5a3d,  // 귀틀·동바리
  iron: 0x3c3a38,        // 도끼날, 정, 장석
  rawWood: 0x8a6f52,     // 껍질 붙은 통나무
  split: 0xc9a77a,       // 장작 쪼갠 면
  rock: 0x938d80,        // 다듬지 않은 돌
  signboard: 0x4a3426,   // 현판
  wellDark: 0x1b1916,    // 우물 안 (어둠)
  wet: 0x6a5c49,         // 물에 젖은 우물가 흙
  meat: 0x8e4436,        // 말리는 고기
  fish: 0x9aa4a6,        // 말리는 생선
  net: 0x7d7663,         // 그물
  hide: 0xa27c55,        // 무두질한 가죽
  rockCut: 0x857e72,     // 광산: 깎인 바위벽 (모난 면)
  mineDark: 0x0c0b0a,    // 갱도 안 (어둠)
  lamp: 0xffd890,        // 등불 (완공 — 밤에 은은히)
  oreBig: 0x6f6a60,      // 광석 큰 덩이 (광맥 종류 색은 생성기 palette)
  oreSmall: 0x8a8478,    // 광석 작은 덩이
  leaf: 0x6f8a52,        // 마당 나무 잎
  lacquer: 0x9e3328,     // 붉은 칠 (당파 자루·창 걸이)
  drumSkin: 0xd9c49a,    // 북 가죽
  target: 0xe8e0c8,      // 과녁 바탕
  yard: 0x9c8562,        // 다진 흙 마당
  jar: 0x4b2e1f,         // 옹기 (장독)
  cloth: 0xf1eee4,       // 흰 빨래
  fruit: 0xe0782a,       // 감·살구
  blossom: 0xf2cdd6,     // 매화·살구꽃
  veg: 0x5a9a3c,         // 채소 잎
  manure: 0x4f3a28,      // 거름
  pond: 0x4f8796,        // 연못 물
  chicken: 0xeee6d2,     // 닭
  cow: 0x8a5732,         // 소
  pepper: 0xb53526,      // 말리는 고추
  pine: 0x3d6538,        // 소나무 잎
  gourd: 0xe6e1c4,       // 박
};

const cache = new Map<string, THREE.Material>();

/**
 * 부재용 재질. 인스턴스별 instFade(0~1) 속성으로 디더링 페이드를 지원한다.
 * (불투명 재질 그대로 쓰기 때문에 정렬 문제 없이 '먹이 번지듯' 나타난다)
 */
export function partMaterial(color: number, shaded = false): THREE.Material {
  const key = `p${color}${shaded ? 's' : ''}`;
  let m = cache.get(key);
  if (m) return m;
  const mat = new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instFade;\nvarying float vFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = instFade;');
    if (shaded) s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shade;\nvarying float vShade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;' + (shaded ? '\nvarying float vShade;' : ''))
      .replace('#include <color_fragment>', '#include <color_fragment>' + (shaded ? '\ndiffuseColor.rgb *= vShade;' : ''))
      .replace('void main() {', `void main() {
        if (vFade < 0.999) {
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (n > vFade) discard;
        }`);
  };
  mat.customProgramCacheKey = () => (shaded ? 'instFadeShade' : 'instFade');
  cache.set(key, mat);
  return mat;
}

/** 완공 후 병합된 메시용 재질: 색은 전부 정점색에 구워져 있어 건물당 재질 하나 */
let baked: THREE.Material | null = null;
export function bakedMaterial(): THREE.Material {
  return (baked ??= new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: THREE.DoubleSide, vertexColors: true }));
}

/**
 * 멀리 본 기와지붕: 기와 줄을 그린 절차적 텍스처(골 음영 포함)를 입힌 바탕 판.
 * uv 한 칸 = 기와 골 하나(가로) × 기와 한 켜(세로). 정점색(기와 색)에 곱해진다.
 */
let farTile: THREE.Material | null = null;
export function farTileMaterial(): THREE.Material {
  if (farTile) return farTile;
  const N = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N;
    // 가로: 가운데 수키와(밝은 등 + 양옆 그늘), 바깥은 암키와 골(가운데로 갈수록 어둡게)
    const d = Math.abs(u - 0.5);
    let k: number;
    if (d < 0.2) k = 0.86 + 0.3 * Math.cos((d / 0.2) * Math.PI / 2) ** 2;      // 수키와 둥근 등
    else if (d < 0.27) k = 0.5;                                              // 수키와 옆 그늘
    else k = 0.62 + 0.3 * ((0.5 - d) / 0.23) ** 0.7;                         // 암키와 오목함 (가운데 골이 어둡다)
    // 세로: 기와 한 켜 끝의 겹친 그늘
    if (v > 0.9) k *= 0.72;
    const c = Math.max(0, Math.min(255, Math.round(k * 220)));
    const i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = c;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  farTile = new THREE.MeshLambertMaterial({ color: 0xffffff, map: tex, vertexColors: true, side: THREE.DoubleSide });
  return farTile;
}

/**
 * 기와집 창호 살 무늬 — 절차적 캔버스 텍스처(알파)를 판(panel)에 입힌다. 살 하나하나를 메시로 만들지 않는다.
 * 가까이서 입체로 보이게 같은 무늬에서 노멀 맵도 만든다. 같은 무늬를 쓰는 판끼리는 재질 하나를 나눠 쓴다.
 * sx·sy: 무늬 한 번 반복의 실제 크기(m). 0이면 판 전체에 한 번 (띠살의 가로살 띠·용자살처럼 판 기준 자리).
 */
export type LatticePattern = 'ttisal' | 'ajasal' | 'yongja' | 'jeongja' | 'gyochang';

export const LATTICE_PATTERNS: Record<LatticePattern, { sx: number; sy: number; w: number; h: number; mask: (u: number, v: number) => number }> = (() => {
  const bar = (d: number, half: number) => (Math.abs(d) < half ? 1 : 0);
  const edge = (t: number, half: number) => Math.max(bar(t, half), bar(t - 1, half), bar(t + 1, half));
  return {
    // 띠살: 세로살 촘촘히(반복) + 위·가운데·아래 가로살 세 줄씩 (판 기준)
    ttisal: {
      sx: 0.075, sy: 0, w: 32, h: 512,
      mask: (u, v) => {
        if (bar(u - 0.5, 0.15)) return 1;
        for (const g of [0.1, 0.5, 0.9]) for (const d of [-0.03, 0, 0.03]) if (bar(v - g - d, 0.0065)) return 1;
        return 0;
      },
    },
    // 아자살: 칸마다 가운데 열십자가 꺾여 도는 격자 (테두리살 + 안쪽 네모 + 가운데 이음)
    ajasal: {
      sx: 0.3, sy: 0.3, w: 128, h: 128,
      mask: (u, v) => {
        const t = 0.035;
        if (edge(u, t) || edge(v, t)) return 1;
        const inU = u > 0.28 && u < 0.72, inV = v > 0.28 && v < 0.72;
        if (inV && (bar(u - 0.28, t) || bar(u - 0.72, t))) return 1;
        if (inU && (bar(v - 0.28, t) || bar(v - 0.72, t))) return 1;
        if (bar(u - 0.5, t) && (v < 0.28 || v > 0.72)) return 1;
        if (bar(v - 0.5, t) && (u < 0.28 || u > 0.72)) return 1;
        return 0;
      },
    },
    // 용자살: 가운데 세로살 하나 + 가로살 몇 개 (판 기준)
    yongja: {
      sx: 0, sy: 0, w: 128, h: 128,
      mask: (u, v) => (bar(u - 0.5, 0.022) || [0.25, 0.5, 0.75].some((g) => bar(v - g, 0.02)) ? 1 : 0),
    },
    // 정자살: 촘촘한 바둑판 (분합문 위쪽)
    jeongja: {
      sx: 0.085, sy: 0.085, w: 64, h: 64,
      mask: (u, v) => (edge(u, 0.09) || edge(v, 0.09) ? 1 : 0),
    },
    // 교창: 문 위 가로로 긴 작은 살창 — 세로살 + 가운데 가로살
    gyochang: {
      sx: 0.13, sy: 0, w: 64, h: 128,
      mask: (u, v) => (edge(u, 0.09) || bar(v - 0.5, 0.035) ? 1 : 0),
    },
  };
})();

const latticeTex = new Map<LatticePattern, { map: THREE.Texture; normal: THREE.Texture }>();
function latticeTextures(p: LatticePattern) {
  let t = latticeTex.get(p);
  if (t) return t;
  const P = LATTICE_PATTERNS[p];
  const { w, h } = P;
  const hgt = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) hgt[y * w + x] = P.mask((x + 0.5) / w, 1 - (y + 0.5) / h);
  // 살 모서리를 둥글게: 두 번 흐리게 해서 높이로
  const blur = (src: Float32Array) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[((y + dy + h) % h) * w + ((x + dx + w) % w)];
      out[y * w + x] = s / 9;
    }
    return out;
  };
  const soft = blur(blur(hgt));
  const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const cc = mk(), nc = mk();
  const ci = cc.getContext('2d')!.createImageData(w, h), ni = nc.getContext('2d')!.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = i * 4;
    const v = hgt[i];
    const shade = 200 + Math.round(soft[i] * 55);
    ci.data[k] = ci.data[k + 1] = ci.data[k + 2] = shade;
    ci.data[k + 3] = v > 0 ? 255 : 0;
    const dx = soft[y * w + ((x + 1) % w)] - soft[y * w + ((x - 1 + w) % w)];
    const dy = soft[((y + 1) % h) * w + x] - soft[((y - 1 + h) % h) * w + x];
    const nx = -dx * 2.2, ny = dy * 2.2, l = Math.hypot(nx, ny, 1);
    ni.data[k] = Math.round((nx / l * 0.5 + 0.5) * 255);
    ni.data[k + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
    ni.data[k + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
    ni.data[k + 3] = 255;
  }
  cc.getContext('2d')!.putImageData(ci, 0, 0);
  nc.getContext('2d')!.putImageData(ni, 0, 0);
  const map = new THREE.CanvasTexture(cc), normal = new THREE.CanvasTexture(nc);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const tx of [map, normal]) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = 4; }
  t = { map, normal };
  latticeTex.set(p, t);
  return t;
}

/** 판 크기(m)에 맞춘 uv 배율 — 무늬 반복 크기가 판마다 같게 (늘이지 않는다) */
export function latticeUvScale(p: LatticePattern, w: number, h: number): [number, number] {
  const P = LATTICE_PATTERNS[p];
  return [P.sx > 0 ? Math.max(1, Math.round(w / P.sx)) : 1, P.sy > 0 ? Math.max(1, Math.round(h / P.sy)) : 1];
}

/** 살 판 재질. baked=false면 인스턴스 행렬의 크기로 uv를 늘리고 instFade 디더링을 쓴다 */
export function latticeMaterial(p: LatticePattern, baked = false): THREE.Material {
  const key = `lat${p}${baked ? 'b' : ''}`;
  let m = cache.get(key);
  if (m) return m;
  const { map, normal } = latticeTextures(p);
  const mat = new THREE.MeshLambertMaterial({ color: BASE_COLORS.lattice, map, normalMap: normal, alphaTest: 0.5, side: THREE.DoubleSide });
  mat.normalScale.set(1.4, 1.4);
  if (!baked) {
    const P = LATTICE_PATTERNS[p];
    const f = (v: number) => v.toFixed(4);
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float instFade;\nvarying float vFade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = instFade;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING
          vec2 lsc = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
          vec2 lk = vec2(${P.sx > 0 ? `max(1.0, floor(lsc.x / ${f(P.sx)} + 0.5))` : '1.0'}, ${P.sy > 0 ? `max(1.0, floor(lsc.y / ${f(P.sy)} + 0.5))` : '1.0'});
          vMapUv *= lk;
          vNormalMapUv *= lk;
        #endif`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace('void main() {', `void main() {
          if (vFade < 0.999) {
            float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (n > vFade) discard;
          }`);
    };
    mat.customProgramCacheKey = () => `lattice-${p}`;
  }
  cache.set(key, mat);
  return mat;
}
