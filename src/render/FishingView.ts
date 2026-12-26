import * as THREE from 'three';
import { FISH, rodPitch } from '../data/fishing';
import type { UnitStateData } from '../entities/Unit';

const SEG = 10;
const MAXF = 64;

interface Body { x: number; y: number; z: number; heading: number; scale: number; wT: number }

/**
 * 낚시꾼의 낚싯대·줄·찌·걸린 물고기 (InstancedMesh + 선 하나, 저장 안 함 — 사람 상태에서 매 프레임 다시).
 * 던지기: 줄을 놓는 순간부터 찌가 포물선으로 날아가 물에 떨어지며 물결 → 기다림: 찌가 살랑
 * → 입질: 찌가 쏙 → 챔질: 낚싯대를 확 들고 → 걸리면 물고기가 줄 끝에서 파닥, 놓치면 빈 바늘이 대롱.
 */
export class FishingView {
  readonly group = new THREE.Group();
  private rods: THREE.InstancedMesh;
  private bobbers: THREE.InstancedMesh;
  private fish: THREE.InstancedMesh;
  private line: THREE.LineSegments;
  private pos: Float32Array;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  /** 물결을 낸 던지기 (사람 id → 던진 찌 자리 키) */
  private splashed = new Map<number, string>();
  /** 물결 (FishRipples.ring) */
  ripple: (x: number, z: number, size: number) => void = () => {};
  private t = 0;

  constructor(private bodyOf: (id: number) => Body | undefined, private sitOf: (u: UnitStateData) => boolean, private waterY: (x: number, z: number) => number) {
    this.rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.017, 1, 5).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x9a8050, roughness: 0.8 }), MAXF);
    // 찌: 위는 붉고 아래는 흰 작은 공 (둘을 합친 하나)
    const bob = new THREE.SphereGeometry(0.06, 8, 6);
    const col = new Float32Array(bob.attributes.position.count * 3);
    for (let i = 0; i < bob.attributes.position.count; i++) {
      const red = bob.attributes.position.getY(i) > 0;
      col.set(red ? [0.85, 0.2, 0.15] : [0.95, 0.93, 0.88], i * 3);
    }
    bob.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.bobbers = new THREE.InstancedMesh(bob, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), MAXF);
    const fishGeo = new THREE.SphereGeometry(0.06, 8, 6).scale(0.6, 2.6, 1);
    this.fish = new THREE.InstancedMesh(fishGeo, new THREE.MeshStandardMaterial({ color: 0x8e9aa0, roughness: 0.4, metalness: 0.15 }), MAXF);
    this.pos = new Float32Array(MAXF * SEG * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xe8e2d0, transparent: true, opacity: 0.85 }));
    for (const o of [this.rods, this.bobbers, this.fish, this.line]) { o.frustumCulled = false; this.group.add(o); }
    this.rods.castShadow = true;
  }

  update(dt: number, units: readonly UnitStateData[], isFisher: (u: UnitStateData) => boolean, cam: THREE.Vector3) {
    this.t += dt;
    let n = 0, nf = 0, nl = 0;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const seg = (im: THREE.InstancedMesh, i: number, a: THREE.Vector3, b: THREE.Vector3) => {
      const d = b.clone().sub(a);
      this.q.setFromUnitVectors(this.up, d.clone().normalize());
      this.m.compose(a, this.q, V(1, d.length(), 1));
      im.setMatrixAt(i, this.m);
    };
    const seen = new Set<number>();
    for (const u of units) {
      if (n >= MAXF || u.state !== 'work' || !isFisher(u)) continue;
      if (Math.hypot(u.x - cam.x, u.z - cam.z) > FISH.drawDist) continue;
      const bd = this.bodyOf(u.id);
      if (!bd || u.fx === undefined || u.fz === undefined) continue;
      seen.add(u.id);
      const sit = this.sitOf(u);
      const act = u.action, t = Math.max(0, bd.wT);
      const pitch = rodPitch(act, t);
      const s = bd.scale, fx = Math.sin(bd.heading), fz = Math.cos(bd.heading);
      const k = Math.max(0, pitch - 0.45);
      // 두 손이 쥔 자리 (가슴 앞, 들어 올리면 위로) — 오른쪽으로 살짝
      const hand = V(bd.x + fx * 0.3 * s - fz * 0.06, bd.y + ((sit ? 0.5 : 1.0) + k * 0.35) * s, bd.z + fz * 0.3 * s + fx * 0.06);
      const dir = V(fx * Math.cos(pitch), Math.sin(pitch), fz * Math.cos(pitch));
      const butt = hand.clone().addScaledVector(dir, -0.35);
      const tip = hand.clone().addScaledVector(dir, FISH.rodLen - 0.35);
      seg(this.rods, n, butt, tip);
      // 찌 자리
      const water = V(u.fx, this.waterY(u.fx, u.fz) + 0.02, u.fz);
      const dangle = (len: number) => {
        const sw = Math.sin(this.t * 3 + u.id) * 0.12;
        return tip.clone().add(V(-fz * sw, -len, fx * sw));
      };
      let bob: THREE.Vector3;
      let sag = FISH.sag;
      let fishAt: THREE.Vector3 | null = null;
      const C = FISH.cast;
      if (act === 'cast') {
        const rel = C.dur * C.release;
        if (t < rel) { bob = dangle(0.35); sag = 0; }
        else {
          const f = Math.min(1, (t - rel) / C.fly);
          const from = dangle(0.35);
          bob = from.clone().lerp(water, f);
          bob.y += Math.sin(f * Math.PI) * 1.6;
          sag = 0.05 + f * FISH.sag;
          const key = `${u.fx.toFixed(2)},${u.fz.toFixed(2)}`;
          if (f >= 1 && this.splashed.get(u.id) !== key) { this.splashed.set(u.id, key); this.ripple(u.fx, u.fz, 0.45); }
        }
      } else if (act === 'wait') {
        bob = water.clone();
        bob.y += Math.sin(this.t * 1.7 + u.id) * 0.015;
        bob.x += Math.sin(this.t * 0.4 + u.id) * 0.04;
      } else if (act === 'bite') {
        bob = water.clone();
        bob.y -= 0.04 + Math.min(1, t / 0.15) * 0.1 + Math.sin(this.t * 25) * 0.02;
        if (t < dt * 1.5) this.ripple(u.fx, u.fz, 0.3);
      } else if (act === 'hook') {
        const f = Math.min(1, t / FISH.hook);
        bob = water.clone().lerp(dangle(0.9), f * f);
        sag = FISH.sag * (1 - f);
        if (t < dt * 1.5) this.ripple(u.fx, u.fz, 0.5);
      } else if (act === 'land' || act === 'droop') {
        bob = dangle(0.75);
        sag = 0;
        if (act === 'land') fishAt = bob.clone().add(V(0, -0.35, 0));
      } else {
        bob = dangle(0.4);
        sag = 0;
      }
      this.m.makeTranslation(bob.x, bob.y, bob.z);
      this.bobbers.setMatrixAt(n, this.m);
      if (fishAt && nf < MAXF) {
        // 파닥파닥: 몸을 좌우로 흔들며 꼬리 쪽이 돈다
        const flap = Math.sin(this.t * 18 + u.id) * 0.6 * Math.max(0.2, 1 - t / FISH.land);
        this.q.setFromEuler(new THREE.Euler(0, this.t * 2, flap));
        this.m.compose(fishAt, this.q, V(1, 1, 1));
        this.fish.setMatrixAt(nf++, this.m);
      }
      // 줄: 끝에서 찌까지 (가운데가 처진 곡선)
      const mid = tip.clone().lerp(bob, 0.5);
      mid.y -= sag;
      let prev = tip;
      for (let i = 1; i <= SEG; i++) {
        const a = i / SEG, b = 1 - a;
        const p = V(b * b * tip.x + 2 * a * b * mid.x + a * a * bob.x, b * b * tip.y + 2 * a * b * mid.y + a * a * bob.y, b * b * tip.z + 2 * a * b * mid.z + a * a * bob.z);
        this.pos.set([prev.x, prev.y, prev.z, p.x, p.y, p.z], nl * 6);
        nl++;
        prev = p;
      }
      n++;
    }
    for (const id of this.splashed.keys()) if (!seen.has(id)) this.splashed.delete(id);
    this.rods.count = n; this.bobbers.count = n; this.fish.count = nf;
    this.rods.instanceMatrix.needsUpdate = true;
    this.bobbers.instanceMatrix.needsUpdate = true;
    this.fish.instanceMatrix.needsUpdate = true;
    this.line.geometry.setDrawRange(0, nl * 2);
    (this.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
