import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { MINE } from '../data/mine';
import { ORES, type OreId } from '../data/ores';
import { localToWorld } from '../entities/BuildingLayout';
import type { BuildingState } from '../entities/Building';
import type { VeinState } from '../entities/Vein';
import { mineDims } from '../entities/MineGeom';
import { mineLampLocal } from './hanok/mine';
import type { WorldLabels } from '../ui/WorldLabels';

/** 둥근 빛 번짐 (절차 텍스처) */
function glowTexture(): THREE.Texture {
  const N = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  const grd = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, N, N);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * 광산 꾸밈: 밤에 갱구 옆 등불이 은은히 (빛 번짐 스프라이트), 광맥이 다하면 건물 위 '광맥 고갈'.
 * 갱구 먼지는 GatherSystem.mineDust → dustAt (사람 렌더러의 먼지와 같은 묶음).
 */
export class MineView {
  readonly group = new THREE.Group();
  private lamps = new Map<number, THREE.Sprite>();
  private mat: THREE.SpriteMaterial;
  private shown = new Set<number>();
  /** 먼지 (main이 PeopleRenderer.dust로 잇는다) */
  dust: (x: number, y: number, z: number, mul: number) => void = () => {};

  constructor(private labels: WorldLabels, private vein: (id: number) => VeinState | undefined) {
    this.mat = new THREE.SpriteMaterial({ map: glowTexture(), color: MINE.lamp.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  }

  /** 갱구에서 먼지 한 번 (안에서 캐는 동안 가끔) */
  dustAt(b: BuildingState) {
    const { wallZ } = mineDims();
    const [x, z] = localToWorld(MINE.portal.x + (Math.random() - 0.5) * 0.8, wallZ + 0.4, b.x, b.z, b.rot);
    this.dust(x, b.baseY + 0.4 + Math.random() * 1.2, z, 1.3);
  }

  update(buildings: BuildingState[], night: number, t: number) {
    const alive = new Set<number>();
    this.mat.opacity = MINE.lamp.glow * night * (0.88 + Math.sin(t * 7.3) * 0.06 + Math.sin(t * 2.1) * 0.06);
    for (const b of buildings) {
      if (Registry.building(b.defId).structure !== 'mine') continue;
      alive.add(b.uid);
      const done = b.status === 'complete';
      let s = this.lamps.get(b.uid);
      if (done && !s) {
        s = new THREE.Sprite(this.mat);
        const l = mineLampLocal();
        const [x, z] = localToWorld(l.x, l.z, b.x, b.z, b.rot);
        s.position.set(x, b.baseY + l.y, z);
        s.scale.setScalar(2.4);
        s.renderOrder = 5;
        this.group.add(s);
        this.lamps.set(b.uid, s);
      }
      if (s) s.visible = done && night > 0.02;
      // 광맥 고갈 표시
      const v = b.mine ? this.vein(b.mine.vein) : undefined;
      const key = `vein-out${b.uid}`;
      if (done && v && v.left <= 1e-6) {
        if (!this.shown.has(b.uid)) {
          const o = ORES[(v.ore as OreId)];
          const { wallZ } = mineDims();
          const [x, z] = localToWorld(0, wallZ + 0.5, b.x, b.z, b.rot);
          const pos = new THREE.Vector3(x, b.baseY + (b.mine?.wall ?? 3) + 1.6, z);
          this.labels.set(key, `<b>광맥 고갈</b><span>${o.name} 광맥이 다했다 — 다시 생기지 않는다</span>`, 'stall', () => pos);
          this.shown.add(b.uid);
        }
      } else if (this.shown.has(b.uid)) { this.labels.remove(key); this.shown.delete(b.uid); }
    }
    for (const [uid, s] of this.lamps) if (!alive.has(uid)) { this.group.remove(s); this.lamps.delete(uid); }
    for (const uid of [...this.shown]) if (!alive.has(uid)) { this.labels.remove(`vein-out${uid}`); this.shown.delete(uid); }
  }
}
