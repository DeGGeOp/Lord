import * as THREE from 'three';

/** 굴뚝 연기. 전체를 Points 하나로 그린다 (드로우콜 1). */
export class Smoke {
  readonly points: THREE.Points;
  private max = 600;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private next = 0;
  private timers = new Map<number, number>();

  /** size: 덩이 크기 · bright: 밝기 (1 = 흰 연기) */
  constructor(size = 1.6, private bright = 1) {
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 4);
    this.vel = new Float32Array(this.max * 3);
    this.age = new Float32Array(this.max).fill(1e9);
    this.life = new Float32Array(this.max).fill(1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const mat = new THREE.PointsMaterial({
      size, map: puffTexture(), transparent: true, depthWrite: false,
      vertexColors: true, sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  /** 이번 프레임에 연기를 내는 굴뚝 */
  emit(id: number, at: THREE.Vector3, dt: number) {
    let t = (this.timers.get(id) ?? Math.random() * 0.4) - dt;
    while (t <= 0) {
      t += 0.32;
      const i = this.next++ % this.max;
      this.pos.set([at.x + (Math.random() - 0.5) * 0.15, at.y, at.z + (Math.random() - 0.5) * 0.15], i * 3);
      this.vel.set([0.25 + Math.random() * 0.15, 0.7 + Math.random() * 0.25, 0.1 + (Math.random() - 0.5) * 0.2], i * 3);
      this.age[i] = 0;
      this.life[i] = 3.5 + Math.random() * 1.5;
    }
    this.timers.set(id, t);
  }

  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      const a = (this.age[i] += dt);
      const k = a / this.life[i];
      if (k >= 1) { this.col[i * 4 + 3] = 0; continue; }
      this.pos[i * 3] += this.vel[i * 3] * dt * (0.3 + k);
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt * (1 - k * 0.5);
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const g = (0.92 - k * 0.1) * this.bright;
      this.col.set([g, g, g * 0.98, Math.min(1, k * 6) * (1 - k) * 0.55], i * 4);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

function puffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
