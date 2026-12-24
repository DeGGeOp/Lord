import * as THREE from 'three';
import { WATER_LEVEL } from '../world/Terrain';

/**
 * 왜선 한 척 (WaeguSystem.shipPose) — 둥근 배 몸, 갑판, 돛대, 거적 돛. 코드로 만든 모양 (그림 파일 없음).
 * 배 앞은 +Z. 보이는 정도(vis)만큼 서서히 나타나고 사라진다.
 */
export class WaeguShipFx {
  readonly group = new THREE.Group();
  private mats: THREE.MeshStandardMaterial[] = [];
  private t = 0;

  constructor() {
    const std = (color: number, side: THREE.Side = THREE.FrontSide) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, side, transparent: true });
      this.mats.push(m);
      return m;
    };
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = true; this.group.add(o); return o; };
    // 배 몸: 아래 반구를 길게 늘이고 이물(앞)을 조금 뾰족하게
    const hull = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    const p = hull.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      if (z > 0) p.setX(i, p.getX(i) * (1 - z * 0.45));
    }
    hull.scale(2.3, 1.3, 7);
    hull.computeVertexNormals();
    add(hull, std(0x4a3626, THREE.DoubleSide)).position.y = 0.45;
    // 갑판 · 뱃전 띠
    add(new THREE.CylinderGeometry(1, 1, 0.12, 20).scale(2.15, 1, 6.6), std(0x7a5a3c)).position.y = 0.4;
    const rim = add(new THREE.TorusGeometry(1, 0.09, 6, 28).rotateX(Math.PI / 2).scale(2.3, 1, 7), std(0x3a2a1d));
    rim.position.y = 0.48;
    // 뒤 망루 (작은 집)
    const cab = add(new THREE.BoxGeometry(2.6, 1.3, 2.2), std(0x6b4e34));
    cab.position.set(0, 1.1, -4.2);
    const roof = add(new THREE.CylinderGeometry(1, 1, 3, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.55, 1.35), std(0x2f2620, THREE.DoubleSide));
    roof.position.set(0, 1.75, -4.2);
    // 돛대 · 활대 · 거적 돛 (가로 줄무늬는 대나무 살)
    const mast = add(new THREE.CylinderGeometry(0.12, 0.16, 9, 8), std(0x5b452f));
    mast.position.set(0, 5, 0.6);
    const yard = add(new THREE.CylinderGeometry(0.08, 0.08, 5.6, 6).rotateZ(Math.PI / 2), std(0x5b452f));
    yard.position.set(0, 8.6, 0.75);
    const sail = new THREE.PlaneGeometry(5.2, 5.6, 6, 6);
    const sp = sail.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) sp.setZ(i, Math.cos((sp.getX(i) / 2.6) * Math.PI * 0.5) * 0.55);
    sail.computeVertexNormals();
    const sailMat = std(0xb7a37c, THREE.DoubleSide);
    add(sail, sailMat).position.set(0, 5.75, 0.85);
    for (let k = 0; k < 6; k++) {
      const bar = add(new THREE.CylinderGeometry(0.035, 0.035, 5.3, 4).rotateZ(Math.PI / 2), std(0x6d5a3e));
      bar.position.set(0, 3.2 + k * 0.95, 1.25);
    }
    // 노 (양쪽 넷씩)
    const oar = new THREE.CylinderGeometry(0.05, 0.05, 4.2, 5).rotateZ(Math.PI / 2);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
      const o = add(oar, std(0x6a523a));
      o.position.set(s * 3.4, 0.25, -2.4 + k * 1.8);
      o.rotation.z = s * 0.35;
    }
    this.group.visible = false;
  }

  /** 자리 · 뭍 쪽 방향(dx, dz = 바다 쪽 단위 벡터) · 보이는 정도 */
  update(dt: number, pose: [number, number, number] | null, dx: number, dz: number) {
    if (!pose || pose[2] <= 0.01) { this.group.visible = false; return; }
    this.t += dt;
    const [x, z, vis] = pose;
    this.group.visible = true;
    this.group.position.set(x, WATER_LEVEL + 0.25 + Math.sin(this.t * 0.9) * 0.12, z);
    // 이물(+Z)이 뭍(바다 반대쪽)을 본다
    this.group.rotation.set(Math.sin(this.t * 0.7) * 0.025, Math.atan2(-dx, -dz), Math.sin(this.t * 0.55) * 0.035);
    for (const m of this.mats) { m.opacity = vis; m.depthWrite = vis > 0.98; }
  }
}
