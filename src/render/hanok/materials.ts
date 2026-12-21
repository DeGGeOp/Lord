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
};

const cache = new Map<string, THREE.Material>();

/**
 * 부재용 재질. 인스턴스별 instFade(0~1) 속성으로 디더링 페이드를 지원한다.
 * (불투명 재질 그대로 쓰기 때문에 정렬 문제 없이 '먹이 번지듯' 나타난다)
 */
export function partMaterial(color: number): THREE.Material {
  const key = `p${color}`;
  let m = cache.get(key);
  if (m) return m;
  const mat = new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instFade;\nvarying float vFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = instFade;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('void main() {', `void main() {
        if (vFade < 0.999) {
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (n > vFade) discard;
        }`);
  };
  mat.customProgramCacheKey = () => 'instFade';
  cache.set(key, mat);
  return mat;
}

/** 완공 후 병합된 메시용 재질: 색은 전부 정점색에 구워져 있어 건물당 재질 하나 */
let baked: THREE.Material | null = null;
export function bakedMaterial(): THREE.Material {
  return (baked ??= new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: THREE.DoubleSide, vertexColors: true }));
}
