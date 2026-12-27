import * as THREE from 'three';
import { KOREA } from '../data/koreaWorld';
import type { CameraController } from '../render/CameraController';
import { KoreaTerrain, prepare, type KoreaPrep, type KoreaRaw } from './KoreaTerrain';
import { findFords } from './fords';
import { FordView } from './FordView';
import { makeUniforms, seaMaterial, terrainMaterial } from './look';
import { NatureView } from './NatureView';
import { Labels, markerMesh, Minimap, rangeMesh } from './Overlay';
import { findPlaces, findSites, type Place } from './places';
import { RiverView } from './RiverView';
import { TileTree } from './TileTree';
import { Workers } from './Workers';

/** 준비된 땅: 큰 모양 + 지역마다 시작 자리 + 고개·나루 */
export interface KoreaLand { prep: KoreaPrep; t: KoreaTerrain; places: Place[] }
export function prepareLand(raw: KoreaRaw, scale: number, reshape = true, fill = false): KoreaLand {
  const prep = prepare(raw, scale, reshape), t = new KoreaTerrain(prep);
  prep.fill = fill;
  prep.pads = findSites(t, raw);
  const places = findPlaces(t);
  prep.clear = places.filter((p) => p.kind === 'pass' || p.kind === 'ferry').map((p) => ({ x: p.x, z: p.z, r: 10 }));
  t.useFords(findFords(t));
  return { prep, t, places };
}

/**
 * 한반도를 그리는 것 한 벌 (지형 타일·숲·강·바다·지도 보기·글자·작은 지도) — 시험 화면과 본 게임이 함께 쓴다.
 * 모두 지도 좌표로 만들어 group에 담고, origin(장면의 0이 놓인 지도 자리)만큼 옮긴다.
 */
export class KoreaScene {
  readonly group = new THREE.Group();
  readonly t: KoreaTerrain;
  readonly prep: KoreaPrep;
  readonly w: Workers;
  readonly u: ReturnType<typeof makeUniforms>;
  readonly mat: THREE.Material;
  readonly tiles: TileTree;
  readonly nature: NatureView;
  readonly rivers: RiverView;
  readonly fords: FordView;
  readonly range: THREE.Mesh;
  readonly marks: THREE.Mesh;
  readonly sea: THREE.Mesh;
  readonly labels: Labels;
  readonly mini: Minimap;
  readonly places: Place[];
  /** 지도 남북 길이 (m) */
  readonly length: number;
  private abs = new THREE.Vector3();
  private ray = new THREE.Vector3();
  private hud = 0;
  constructor(raw: KoreaRaw, land: KoreaLand, private pick: { go(x: number, z: number): void; look(x: number, z: number): void }, miniH = 210) {
    const { prep, t, places } = land;
    this.prep = prep; this.t = t; this.places = places; this.length = KOREA.realLength * t.km;
    this.w = new Workers(prep, KOREA.tile.inflight); this.u = makeUniforms(prep, raw.v, raw.sdf);
    this.mat = terrainMaterial(this.u); this.tiles = new TileTree(t, this.w, this.mat); this.nature = new NatureView(t, this.w);
    this.rivers = new RiverView(prep, this.u); this.fords = new FordView(t); this.range = rangeMesh(t); this.marks = markerMesh(places);
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), seaMaterial(this.u));
    this.sea.renderOrder = 1; this.sea.frustumCulled = false; this.sea.receiveShadow = true;
    this.group.add(this.tiles.group, this.nature.group, this.rivers.group, this.fords.group, this.range, this.marks, this.sea);
    this.labels = new Labels(t, raw.v, places, (x, z) => this.pick.go(x, z)); this.mini = new Minimap(t, (x, z) => this.pick.look(x, z), miniH);
  }
  /** 지도 보기 정도 0~1 */
  mapBlend(distance: number) { return THREE.MathUtils.smoothstep(distance, this.length * KOREA.map.from, this.length * KOREA.map.to); }

  /** 카메라가 움직인 뒤 한 번. camera = 장면 좌표, origin = 장면의 0이 놓인 지도 자리. 카메라 앞뒤 거리·안개도 맞춘다 */
  frame(dt: number, cam: CameraController, origin: THREE.Vector3, fog: THREE.Fog, sky: THREE.Object3D | null) {
    const c = cam.camera, d = cam.distance, mapT = this.mapBlend(d), abs = this.abs.copy(c.position).add(origin), u = this.u;
    this.group.position.set(-origin.x, 0, -origin.z);
    c.near = THREE.MathUtils.clamp((abs.y - Math.max(0, this.t.heightAt(abs.x, abs.z))) * 0.12, 0.4, 400); c.far = Math.max(6000, d * 3.5 + 4000); c.updateProjectionMatrix(); c.updateMatrixWorld();
    u.uOrigin.value.set(origin.x, origin.z); u.uMap.value = mapT; u.uPx.value = (2 * Math.tan((c.fov * Math.PI) / 360)) / innerHeight;
    fog.near = d * 1.1 + 60 + mapT * 1e6; fog.far = d * 2.8 + 750 + mapT * 2e6;
    if (sky) { sky.position.set(c.position.x, 0, c.position.z); sky.visible = mapT < 1; sky.scale.setScalar(Math.max(1, (c.far * 0.9) / 4000)); }
    const sw = c.far * 2.2; this.sea.scale.set(sw, 1, sw); this.sea.position.set(abs.x, 0, abs.z);
    (this.range.material as THREE.MeshBasicMaterial).opacity = mapT; this.range.visible = mapT > 0.01;
    this.tiles.splitK = KOREA.tile.splitK + (KOREA.tile.splitMapK - KOREA.tile.splitK) * mapT;
    this.fords.group.visible = d < KOREA.fordView;
    this.tiles.update(abs); this.nature.update(abs); this.w.pump();
    this.hud += dt;
    if (this.hud > 0.4) {
      this.hud = 0;
      const view = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]): [number, number] => {
        const r = this.ray.set(a, b, 0.5).unproject(c).sub(c.position).normalize(), k = r.y < -0.02 ? Math.min(-c.position.y / r.y, d * 4) : d * 4;
        return [abs.x + r.x * k, abs.z + r.z * k];
      });
      this.mini.draw(this.ray.copy(cam.target).add(origin), view);
    }
    this.labels.update(c, origin, d, fog.far * (mapT > 0.5 ? 1e6 : 0.6));
  }
  dispose() {
    this.w.dispose(); this.tiles.dispose(); this.nature.dispose(); this.rivers.dispose(); this.fords.dispose(); this.group.clear(); this.labels.el.remove(); this.mini.el.remove();
    this.range.geometry.dispose(); this.marks.geometry.dispose(); this.sea.geometry.dispose(); this.mat.dispose(); (this.sea.material as THREE.Material).dispose();
    for (const t of [this.u.uRegion, this.u.uLines, this.u.uSettle]) t.value.dispose();
  }
}
