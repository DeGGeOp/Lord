import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { FISH } from '../data/fishing';
import type { BuildingDef } from '../data/buildings/types';
import type { BuildingState } from '../entities/Building';
import type { Dock } from '../entities/DockGeom';
import type { Terrain } from '../world/Terrain';
import { WATER_LEVEL } from '../world/Terrain';

const MAX = { pile: 400, beam: 400, plank: 1200, boat: 40 };

/**
 * 낚시터 부두·나룻배 (InstancedMesh, 저장 안 함 — 건물 자리에서 다시 계산).
 * 공정: pillars 단계 진행만큼 말뚝 → frame 단계 진행만큼 가로대·멍에 → 마지막(지붕) 단계 진행만큼 널빤지 → 완공되면 나룻배.
 */
export class DockRenderer {
  readonly group = new THREE.Group();
  private piles: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private planks: THREE.InstancedMesh;
  private boat: THREE.InstancedMesh[];
  private key = '';
  private ghost: THREE.Mesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private c = new THREE.Color();

  constructor(private terrain: Terrain, private dockOf: (b: BuildingState) => Dock | null, private defOf: (b: BuildingState) => BuildingDef, private progress: (b: BuildingState) => number) {
    const std = (color: number, side: THREE.Side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, side });
    const inst = (g: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
      const im = new THREE.InstancedMesh(g, mat, n);
      im.count = 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      this.group.add(im);
      return im;
    };
    this.piles = inst(new THREE.CylinderGeometry(0.5, 0.55, 1, 7).translate(0, 0.5, 0), std(0x5d4a37), MAX.pile);
    this.beams = inst(new THREE.BoxGeometry(1, 1, 1), std(0x7b6045), MAX.beam);
    this.planks = inst(new THREE.BoxGeometry(1, 1, 1), std(0x9a7a55), MAX.plank);
    // 나룻배: 아래 반구를 늘인 배 몸 (안쪽도 보이게) · 가로 앉을 판 · 이물 쪽 말뚝
    const hull = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    hull.scale(0.62, 0.34, 1.75);
    this.boat = [
      inst(hull, std(0x76563a, THREE.DoubleSide), MAX.boat),
      inst(new THREE.BoxGeometry(1.05, 0.05, 0.26), std(0x8d6c4a), MAX.boat * 2),
      inst(new THREE.BoxGeometry(0.06, 0.06, 2.2).translate(0, 0, 0), std(0x8d6c4a), MAX.boat),
    ];
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x9be08a, transparent: true, opacity: 0.45, depthWrite: false }));
    this.ghost.visible = false;
    this.ghost.renderOrder = 5;
    this.group.add(this.ghost);
  }

  /** 고스트 부두 (배치 중) */
  preview(d: Dock | null, ok: boolean) {
    if (!d) { this.ghost.visible = false; return; }
    const mx = (d.sx + d.ex) / 2, mz = (d.sz + d.ez) / 2;
    this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(d.nx, d.nz));
    this.ghost.position.set(mx, d.deckY - 0.05, mz);
    this.ghost.quaternion.copy(this.q);
    this.ghost.scale.set(d.width, 0.1, d.len);
    (this.ghost.material as THREE.MeshBasicMaterial).color.set(ok ? 0x9be08a : 0xe07060);
    this.ghost.visible = true;
  }

  /** 낚시터마다 공정 진행을 보고 바뀌었을 때만 다시 채운다 */
  update(buildings: readonly BuildingState[]) {
    const list = buildings.filter((b) => this.defOf(b).riverside);
    const key = list.map((b) => `${b.uid}:${b.x},${b.z},${b.rot}:${b.stageIndex}:${Math.floor(this.progress(b) * 24)}`).join('|');
    if (key === this.key) return;
    this.key = key;
    const n = { pile: 0, beam: 0, plank: 0, boat: 0 };
    const put = (im: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, tint: number) => {
      this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
      im.setMatrixAt(i, this.m);
      im.setColorAt(i, this.c.setScalar(tint));
    };
    for (const b of list) {
      const d = this.dockOf(b);
      if (!d) continue;
      const def = this.defOf(b);
      const idx = (id: string) => def.stages.findIndex((s) => s.id === id);
      const done = b.status === 'complete';
      const frac = (id: string) => {
        if (done) return 1;
        const i = id === 'last' ? def.stages.length - 1 : idx(id);
        return b.stageIndex > i ? 1 : b.stageIndex < i ? 0 : this.progress(b);
      };
      const rnd = mulberry32(b.uid * 7919 + 3);
      const yaw = Math.atan2(d.nx, d.nz);
      const D = FISH.dock;
      // 말뚝: 양쪽 가장자리에 pileStep 간격 (강바닥에서 널빤지 아래까지)
      const steps = Math.max(2, Math.round(d.len / D.pileStep) + 1);
      const total = steps * 2;
      const showP = Math.floor(total * frac('pillars') + 1e-6);
      for (let k = 0; k < showP && n.pile < MAX.pile; k++) {
        const i = k >> 1, side = k & 1 ? 1 : -1;
        const a = (i / (steps - 1)) * d.len;
        const x = d.sx + d.nx * a + d.lx * side * (d.width / 2 - 0.08), z = d.sz + d.nz * a + d.lz * side * (d.width / 2 - 0.08);
        const g = Math.min(this.terrain.heightAt(x, z), d.deckY - 0.3) - 0.4;
        put(this.piles, n.pile++, x, g, z, 0.2, d.deckY + 0.06 - g, 0.2, rnd() * 3, 0.85 + rnd() * 0.2);
      }
      // 가로대(멍에): 말뚝 쌍마다 하나 + 양 가장자리 긴 보 두 줄
      const showB = Math.floor((steps + 2) * frac('frame') + 1e-6);
      for (let i = 0; i < Math.min(showB, steps) && n.beam < MAX.beam; i++) {
        const a = (i / (steps - 1)) * d.len;
        put(this.beams, n.beam++, d.sx + d.nx * a, d.deckY - 0.16, d.sz + d.nz * a, d.width + 0.12, 0.12, 0.14, yaw, 0.9 + rnd() * 0.15);
      }
      for (let s = 0; s < Math.max(0, showB - steps) && n.beam < MAX.beam; s++) {
        const side = s ? 1 : -1, mx = (d.sx + d.ex) / 2 + d.lx * side * (d.width / 2 - 0.1), mz = (d.sz + d.ez) / 2 + d.lz * side * (d.width / 2 - 0.1);
        put(this.beams, n.beam++, mx, d.deckY - 0.1, mz, 0.1, 0.1, d.len, yaw, 0.88);
      }
      // 널빤지
      const np = Math.floor(d.len / D.plank);
      const showK = Math.floor(np * frac('last') + 1e-6);
      for (let i = 0; i < showK && n.plank < MAX.plank; i++) {
        const a = (i + 0.5) * D.plank;
        put(this.planks, n.plank++, d.sx + d.nx * a, d.deckY - 0.03, d.sz + d.nz * a, d.width + (rnd() - 0.5) * 0.1, 0.05, D.plank * 0.9, yaw + (rnd() - 0.5) * 0.03, 0.82 + rnd() * 0.25);
      }
      // 나룻배 (완공)
      if (done && n.boat < MAX.boat) {
        const bt = d.boat, y = WATER_LEVEL + 0.12;
        put(this.boat[0], n.boat, bt.x, y + 0.2, bt.z, 1, 1, 1, bt.heading, 0.9 + rnd() * 0.15);
        const fx = Math.sin(bt.heading), fz = Math.cos(bt.heading);
        put(this.boat[1], n.boat * 2, bt.x + fx * 0.35, y + 0.1, bt.z + fz * 0.35, 1, 1, 1, bt.heading, 1);
        put(this.boat[1], n.boat * 2 + 1, bt.x - fx * 0.7, y + 0.1, bt.z - fz * 0.7, 0.85, 1, 1, bt.heading, 0.95);
        // 노 (배 안에 눕혀 둔다)
        put(this.boat[2], n.boat, bt.x + Math.cos(bt.heading) * 0.2, y + 0.17, bt.z - Math.sin(bt.heading) * 0.2, 1, 1, 1, bt.heading + 0.1, 0.9);
        n.boat++;
      }
    }
    this.piles.count = n.pile; this.beams.count = n.beam; this.planks.count = n.plank;
    this.boat[0].count = n.boat; this.boat[1].count = n.boat * 2; this.boat[2].count = n.boat;
    for (const im of [this.piles, this.beams, this.planks, ...this.boat]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  reset() { this.key = ''; }
}
