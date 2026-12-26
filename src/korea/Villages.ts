import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { SAMPLE_VILLAGE } from '../data/koreaWorld';
import { POPULATION } from '../data/population';
import { generateHanok } from '../render/hanok/HanokGenerator';
import { BuildingVisual } from '../render/BuildingVisual';
import { idlePose, walkPose } from '../render/people/anim';
import { PeopleRenderer, pickColors, type PersonView } from '../render/people/PeopleRenderer';
import { createPose } from '../render/people/Pose';
import type { KoreaTerrain, Pad } from './KoreaTerrain';

const SHOW = 1100, DROP = 1700;

/** 크기 비교용 마을: 지역 가운데 평지에 관아 하나, 초가집 몇 채, 우물, 채석장, 백성 몇 명 (가까울 때만 세운다) */
export class Villages {
  readonly group = new THREE.Group();
  readonly people = new PeopleRenderer();
  enabled = true;
  private made = new Map<number, { g: THREE.Group; v: BuildingVisual[]; next: number }>();
  private folk: { site: number; v: PersonView; r: number; a: number; walk: boolean; sp: number }[] = [];
  private time = 0;
  constructor(private t: KoreaTerrain, private sites: Pad[]) {
    const looks = [Registry.appearance(POPULATION.looks.adult.m), Registry.appearance(POPULATION.looks.adult.f)];
    sites.forEach((_, s) => { for (let i = 0; i < 9; i++) { const look = looks[i % 2]; this.folk.push({ site: s, r: 5 + (i * 7) % 24, a: i * 0.9 + s, walk: i % 3 !== 0, sp: (i % 2 ? 1 : -1), v: { look, colors: pickColors(look, s * 31 + i), x: 0, y: 0, z: 0, heading: 0, pose: createPose() } }); } });
  }
  /** cam = 지도 좌표 카메라. 한 프레임에 건물 하나씩 세운다 */
  update(dt: number, cam: THREE.Vector3, camera: THREE.Camera, origin: THREE.Vector3) {
    this.time += dt;
    let built = false;
    this.sites.forEach((s, i) => {
      const d = Math.hypot(cam.x - s.x, cam.y - s.y, cam.z - s.z);
      let m = this.made.get(i);
      if (this.enabled && d < SHOW && !m) { m = { g: new THREE.Group(), v: [], next: 0 }; m.g.position.set(s.x, s.y, s.z); this.group.add(m.g); this.made.set(i, m); }
      if (!m) return;
      if (!this.enabled || d > DROP) { for (const v of m.v) v.dispose(); this.group.remove(m.g); this.made.delete(i); return; }
      if (m.next < SAMPLE_VILLAGE.length && !built) {
        built = true;
        const [id, vid, x, z, deg] = SAMPLE_VILLAGE[m.next++];
        const def = Registry.building(id), v = new BuildingVisual(def, generateHanok(def, { seed: 100 + m.next + i * 17, padDepth: 1.4, variantId: vid }));
        v.group.position.set(x, this.t.heightAt(s.x + x, s.z + z) - s.y + 0.02, z); v.group.rotation.y = (deg * Math.PI) / 180;
        v.sync(999, 1, {}); m.g.add(v.group); m.v.push(v);
      }
      for (const v of m.v) { v.frame(dt); v.setLod(d > 130); }
    });
    const show: PersonView[] = [];
    if (this.enabled) for (const f of this.folk) {
      const s = this.sites[f.site]; if (Math.hypot(cam.x - s.x, cam.y - s.y, cam.z - s.z) > 260) continue;
      const w = f.walk ? (this.time * 1.1 * f.sp) / f.r : 0, a = f.a + w;
      const x = s.x + 2 + Math.cos(a) * f.r * 0.8, z = s.z + 8 + Math.sin(a) * f.r * 0.35;
      f.v.x = x - origin.x; f.v.z = z - origin.z; f.v.y = this.t.heightAt(x, z);
      if (f.walk) { f.v.heading = Math.atan2(-Math.sin(a) * f.r * 0.8 * f.sp, Math.cos(a) * f.r * 0.35 * f.sp); walkPose(f.v.pose, ((this.time * 1.1) / 1.25 + f.a) * Math.PI * 2); } else idlePose(f.v.pose, this.time + f.a * 3);
      show.push(f.v);
    }
    this.people.update(show, camera);
  }
  get built() { return [...this.made.values()].reduce((s, m) => s + m.v.length, 0); }
  dispose() { for (const m of this.made.values()) for (const v of m.v) v.dispose(); this.made.clear(); this.group.clear(); }
}
