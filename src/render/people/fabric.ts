import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';

/**
 * 무명·삼베 직물 텍스처 (캔버스로 생성, 외부 파일 없음).
 * 흰 바탕에 아주 옅은 씨실·날실 결, 굵기가 고르지 않은 실, 옅은 얼룩.
 * 색은 인스턴스 컬러가 곱해지므로 텍스처는 흰색에 가깝게 둔다.
 */
export function fabricTexture(size = 128, seed = 7): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rand = mulberry32(seed);
  const img = g.createImageData(size, size);
  const d = img.data;
  // 실마다 굵기·밝기가 조금씩 다르다
  const warp = Array.from({ length: size }, () => 0.94 + rand() * 0.06);
  const weft = Array.from({ length: size }, () => 0.94 + rand() * 0.06);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 평직: 위아래로 번갈아 지나가는 실
      const over = (x + y) % 2 === 0;
      let v = over ? warp[x] : weft[y];
      v *= 0.985 + rand() * 0.03;
      const i = (y * size + x) * 4;
      d[i] = 255 * v;
      d[i + 1] = 255 * v * 0.995;
      d[i + 2] = 255 * v * 0.985;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // 옅은 얼룩 (빨래 자국)
  for (let k = 0; k < 7; k++) {
    const x = rand() * size, y = rand() * size, r = 10 + rand() * 26;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(140,120,80,${0.035 + rand() * 0.035})`);
    grd.addColorStop(1, 'rgba(140,120,80,0)');
    g.fillStyle = grd;
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      g.save(); g.translate(ox, oy); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let mats: { cloth: THREE.Material; smooth: THREE.Material } | null = null;

/**
 * 사람에 쓰는 재질은 둘뿐: 직물(옷) · 매끈한 것(얼굴·손·머리카락·연장·짐).
 * 둘 다 흰색이고 색은 부위마다 인스턴스 컬러로 칠한다.
 */
export function peopleMaterials() {
  if (!mats) {
    mats = {
      cloth: new THREE.MeshStandardMaterial({ color: 0xffffff, map: fabricTexture(), roughness: 0.97, metalness: 0, side: THREE.DoubleSide }),
      smooth: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.66, metalness: 0 }),
    };
  }
  return mats;
}
