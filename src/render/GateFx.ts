import * as THREE from 'three';

export interface GateMark {
  id: string;
  x: number;
  z: number;
  /** 지도 바깥 쪽 방향 (관문이 보는 쪽) */
  dx: number;
  dz: number;
  /** 이름표: 길 이름 · 이웃 지역 */
  label: string;
  /** 뱃길 나루터 */
  sea: boolean;
}

/**
 * 관문 (활성 지역 지도 가장자리 · 뱃길은 나루터): 붉은 두 기둥 + 가로대 + 살 + 작은 깃발 + 장승 한 쌍, 위에 이름표.
 * 코드로 만든 모양 (그림 파일 없음). 둥근 기둥·끝을 둥글린 가로대.
 */
export class GateFx {
  readonly group = new THREE.Group();
  private t = 0;
  private flags: THREE.Mesh[] = [];

  constructor(private heightAt: (x: number, z: number) => number) {}

  set(gates: GateMark[]) {
    for (const c of [...this.group.children]) this.group.remove(c);
    this.flags = [];
    for (const g of gates) this.group.add(this.one(g));
  }

  private one(g: GateMark): THREE.Group {
    const o = new THREE.Group();
    const y = this.heightAt(g.x, g.z);
    o.position.set(g.x, y, g.z);
    o.rotation.y = Math.atan2(g.dx, g.dz);
    const mat = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
    const red = mat(0x9b2f22), wood = mat(0x5b432c), stone = mat(0x8a8478);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, yy: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, yy, z); mesh.castShadow = true; o.add(mesh); return mesh;
    };
    const W = g.sea ? 3.2 : 4.4, H = 5.6;
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.22, 0.26, H, 12), red, s * W, H / 2, 0);
      add(new THREE.CylinderGeometry(0.45, 0.5, 0.35, 12), stone, s * W, 0.17, 0);
    }
    add(new THREE.CapsuleGeometry(0.16, W * 2, 4, 10).rotateZ(Math.PI / 2), red, 0, H - 0.6, 0);
    add(new THREE.CapsuleGeometry(0.12, W * 2, 4, 10).rotateZ(Math.PI / 2), red, 0, H - 1.5, 0);
    // 살 (위 가로대 사이)
    for (let i = -4; i <= 4; i++) add(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), red, (i / 4.5) * W, H - 0.3, 0);
    // 깃발 (한쪽 기둥 위)
    const pole = add(new THREE.CylinderGeometry(0.05, 0.06, 2.4, 6), wood, W, H + 1.1, 0);
    pole.castShadow = false;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8, 6, 2), new THREE.MeshStandardMaterial({ color: g.sea ? 0x2f5f82 : 0xe0c25a, side: THREE.DoubleSide, roughness: 0.9 }));
    cloth.position.set(W + 0.68, H + 1.8, 0);
    o.add(cloth);
    this.flags.push(cloth);
    // 장승 한 쌍 (둥근 몸 + 갓)
    for (const s of [-1, 1]) {
      add(new THREE.CapsuleGeometry(0.28, 1.8, 4, 10), wood, s * (W + 1.6), 1.2, 0.8);
      add(new THREE.ConeGeometry(0.5, 0.45, 12), mat(0x2a2420), s * (W + 1.6), 2.45, 0.8);
    }
    // 이름표 (캔버스 글씨)
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 128;
    const x = cv.getContext('2d')!;
    x.fillStyle = 'rgba(243,234,210,0.92)';
    x.strokeStyle = '#4e321d'; x.lineWidth = 6;
    x.beginPath(); x.roundRect(6, 6, 500, 116, 22); x.fill(); x.stroke();
    x.fillStyle = '#2a1e14'; x.font = '52px serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(g.label, 256, 66, 480);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(8, 2, 1);
    sp.position.set(0, H + 3.4, 0);
    sp.renderOrder = 5;
    o.add(sp);
    return o;
  }

  update(dt: number) {
    this.t += dt;
    for (let i = 0; i < this.flags.length; i++) {
      const p = this.flags[i].geometry.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const u = p.getX(k) + 0.65;
        p.setZ(k, Math.sin(this.t * 4 + u * 4 + i) * 0.12 * u);
      }
      p.needsUpdate = true;
    }
  }
}
