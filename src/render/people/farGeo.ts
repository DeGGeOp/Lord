import * as THREE from 'three';

const cache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * 멀리서 볼 부위 모양: 원래 모양의 긴 축을 따라 양 끝 굵기를 재서 맞춘 여섯모 통(면 20개).
 * 치마·도포처럼 아래가 넓은 옷, 갓 챙, 창대가 그대로 읽힌다. 이미 간단한 모양은 그대로 쓴다.
 */
export function farGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(src);
  if (g) return g;
  const p = src.attributes.position, tris = (src.index?.count ?? p.count) / 3;
  if (tris <= 24) { cache.set(src, src); return src; }
  if (!src.boundingBox) src.computeBoundingBox();
  const b = src.boundingBox!, lo = b.min.toArray(), hi = b.max.toArray(), size = hi.map((v, i) => v - lo[i]);
  // 세로가 뚜렷이 짧지 않으면 세로를 축으로 (옷·머리), 아니면 가장 긴 축
  const long = size.indexOf(Math.max(...size)), ax = size[1] >= size[long] * 0.45 ? 1 : long === 1 ? 1 : size[1] < size[long] * 0.25 && Math.min(size[0], size[2]) > size[long] * 0.5 ? 1 : long;
  const u = (ax + 1) % 3, v = (ax + 2) % 3, at = [p.getX.bind(p), p.getY.bind(p), p.getZ.bind(p)];
  // 양 끝 넷째 몫에서 굵기
  const end = [0, 1].map((e) => {
    const r = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < p.count; i++) {
      const t = size[ax] > 1e-6 ? (at[ax](i) - lo[ax]) / size[ax] : 0;
      if (e ? t < 0.7 : t > 0.3) continue;
      const a = at[u](i), c = at[v](i);
      r[0] = Math.min(r[0], a); r[1] = Math.max(r[1], a); r[2] = Math.min(r[2], c); r[3] = Math.max(r[3], c);
    }
    return r[0] <= r[1] ? r : [lo[u], hi[u], lo[v], hi[v]];
  });
  const pt = (e: number, k: number) => {
    const r = end[e], a = (k / 6) * Math.PI * 2 + 0.26, o = [0, 0, 0];
    o[ax] = e ? hi[ax] : lo[ax]; o[u] = (r[0] + r[1]) / 2 + (Math.cos(a) * (r[1] - r[0])) / 2; o[v] = (r[2] + r[3]) / 2 + (Math.sin(a) * (r[3] - r[2])) / 2;
    return o;
  };
  const pos: number[] = [];
  for (let k = 0; k < 6; k++) pos.push(...pt(0, k), ...pt(0, k + 1), ...pt(1, k + 1), ...pt(0, k), ...pt(1, k + 1), ...pt(1, k));
  for (let k = 1; k < 5; k++) pos.push(...pt(1, 0), ...pt(1, k), ...pt(1, k + 1), ...pt(0, 0), ...pt(0, k + 1), ...pt(0, k));
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // 재질이 정점색·uv를 읽으면 가운뎃값으로 채운다
  for (const k of Object.keys(src.attributes)) {
    if (k === 'position' || k === 'normal') continue;
    const s = src.attributes[k] as THREE.BufferAttribute, n = s.itemSize, m = new Array(n).fill(0);
    for (let i = 0; i < s.count; i++) for (let j = 0; j < n; j++) m[j] += s.getComponent(i, j) / s.count;
    g.setAttribute(k, new THREE.Float32BufferAttribute(Array.from({ length: (pos.length / 3) * n }, (_, i) => m[i % n]), n));
  }
  cache.set(src, g);
  return g;
}
