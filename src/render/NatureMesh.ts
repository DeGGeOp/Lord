import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ResourceNode } from '../entities/ResourceNode';
import { Terrain } from '../world/Terrain';
import { PALETTE } from './palette';
import { ECONOMY } from '../data/economy';

/** 지오메트리에 단색 정점색을 입힌다 (병합 후에도 부위별 색 유지). */
function paint(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

/** 저폴리 소나무: 굽은 줄기 + 층층이 얹힌 원뿔 */
function pineGeometry(): THREE.BufferGeometry {
  const trunk = paint(new THREE.CylinderGeometry(0.12, 0.22, 3.2, 5).translate(0, 1.6, 0), PALETTE.trunk);
  const parts = [trunk];
  const layers = [
    { y: 2.4, r: 1.5, h: 1.6 },
    { y: 3.3, r: 1.15, h: 1.4 },
    { y: 4.1, r: 0.75, h: 1.2 },
  ];
  layers.forEach((l, i) => {
    const c = PALETTE.pine.clone().offsetHSL(0, 0, i * 0.02);
    const cone = new THREE.ConeGeometry(l.r, l.h, 6);
    cone.translate(0, l.y, 0);
    cone.scale(1, 0.85, 1);
    parts.push(paint(cone, c));
  });
  return mergeGeometries(parts)!;
}

/** 저폴리 활엽수: 줄기 + 뭉게 수관 두 덩이 */
function broadleafGeometry(): THREE.BufferGeometry {
  const trunk = paint(new THREE.CylinderGeometry(0.14, 0.22, 2.2, 5).translate(0, 1.1, 0), PALETTE.trunk);
  const a = paint(new THREE.IcosahedronGeometry(1.35, 0).translate(0, 2.9, 0), PALETTE.leaf);
  const b = paint(new THREE.IcosahedronGeometry(0.9, 0).translate(0.6, 3.5, 0.3), PALETTE.leaf.clone().offsetHSL(0, 0, 0.04));
  return mergeGeometries([trunk, a, b])!;
}

function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(0.8, 0);
  const pos = g.attributes.position;
  // 납작하고 불규칙하게
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 1 + Math.sin(x * 7.1 + z * 3.3) * 0.18;
    pos.setXYZ(i, x * k * 1.2, y * 0.62 * k + 0.25, z * k);
  }
  return paint(g, PALETTE.stone);
}

/**
 * 자원 노드를 InstancedMesh로 그린다 (종류별 드로우콜 1개).
 * 노드 id → 인스턴스 인덱스 매핑을 유지해 벌목 시 개별 제거가 가능하다.
 */
export class NatureMesh {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private index = new Map<number, { mesh: THREE.InstancedMesh; i: number; base: THREE.Matrix4; max: number; step: number }>();

  constructor(terrain: Terrain, nodes: ResourceNode[]) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const kinds: { geo: THREE.BufferGeometry; filter: (n: ResourceNode) => boolean }[] = [
      { geo: pineGeometry(), filter: (n) => n.kind === 'tree' && n.variant === 0 },
      { geo: broadleafGeometry(), filter: (n) => n.kind === 'tree' && n.variant === 1 },
      { geo: rockGeometry(), filter: (n) => n.kind === 'rock' },
    ];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();

    for (const k of kinds) {
      const list = nodes.filter(k.filter);
      const mesh = new THREE.InstancedMesh(k.geo, mat, Math.max(1, list.length));
      mesh.count = list.length;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      list.forEach((n, i) => {
        p.set(n.x, terrain.heightAt(n.x, n.z) - 0.1, n.z);
        q.setFromAxisAngle(up, n.rot);
        const sy = n.kind === 'tree' ? n.scale * (0.9 + ((n.id * 37) % 10) / 40) : n.scale;
        s.set(n.scale, sy, n.scale);
        m.compose(p, q, s);
        mesh.setMatrixAt(i, m);
        const e = { mesh, i, base: m.clone(), max: n.max ?? n.amount, step: -1 };
        this.index.set(n.id, e);
        if (n.amount < e.max) this.setAmount(n.id, n.amount);
        const v = 0.88 + ((n.id * 53) % 25) / 100;
        mesh.setColorAt(i, tint.setRGB(v, v, v * 0.97));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /**
   * 남은 양에 따라 크기를 단계적으로 줄인다 (ECONOMY.nodeShrinkSteps 단계, 0이면 숨김).
   * 바위는 아래가 땅에 묻힌 채 납작해지며 작아진다.
   */
  setAmount(nodeId: number, amount: number) {
    const e = this.index.get(nodeId);
    if (!e) return;
    const N = ECONOMY.nodeShrinkSteps;
    const step = amount <= 0 ? 0 : Math.ceil((amount / Math.max(1e-6, e.max)) * N);
    if (step === e.step) return;
    e.step = step;
    if (step === 0) { this.hide(nodeId); return; }
    const f = 0.4 + 0.6 * (step / N);
    const m = e.base.clone().multiply(new THREE.Matrix4().makeScale(f, f * (0.75 + 0.25 * f), f));
    e.mesh.setMatrixAt(e.i, m);
    e.mesh.instanceMatrix.needsUpdate = true;
  }

  /** 노드를 화면에서 숨긴다 (벌목/채석 완료 시). */
  hide(nodeId: number) {
    const e = this.index.get(nodeId);
    if (!e) return;
    e.step = 0;
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    e.mesh.setMatrixAt(e.i, m);
    e.mesh.instanceMatrix.needsUpdate = true;
  }
}
