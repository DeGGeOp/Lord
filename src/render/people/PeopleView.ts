import type * as THREE from 'three';
import type { GameState } from '../../core/GameState';
import { Registry } from '../../core/Registry';
import type { AppearanceDef } from '../../data/appearance/types';
import { lookOf, personDefaults } from '../../systems/People';
import type { Terrain } from '../../world/Terrain';
import { applyCarry, idlePose, runPose, sampleLoop, walkPose, WORK_CLIPS, WORK_TOOL, type CarryStyle, type WorkAction } from './anim';
import { loadKindOf, type LoadKind } from './garments';
import { PeopleRenderer, pickColors, type PersonColors, type PersonView } from './PeopleRenderer';
import { createPose } from './Pose';

/** 갤러리에서 고를 수 있는 동작 */
export type Motion = 'idle' | 'walk' | 'run' | WorkAction | 'carryJige' | 'carryHead' | 'carryArms';
export const MOTIONS: [Motion, string][] = [
  ['idle', '대기'], ['walk', '걷기'], ['run', '뛰기'],
  ['hammer', '망치질'], ['hoe', '괭이질'], ['axe', '도끼질'], ['pick', '돌 캐기'],
  ['carryJige', '나르기 (지게)'], ['carryHead', '나르기 (머리)'], ['carryArms', '나르기 (안기)'],
];

/** 갤러리 견본 한 사람 */
export interface Showcase { look: AppearanceDef; seed: number; x: number; z: number; heading: number }

interface Vis extends PersonView {
  lookId: string;
  phase: number;
  /** 자세를 마지막으로 계산한 프레임 */
  posedAt: number;
}

/** 한 걸음 주기(두 걸음)에 나아가는 거리 (m, 키 1 기준) */
const CYCLE_WALK = 1.25, CYCLE_RUN = 1.9;

/**
 * 시뮬레이션(state.units) → 사람 그리기 입력(PersonView).
 * 10Hz 위치를 매 프레임 부드럽게 따라가고, 상태에 따라 걷기·뛰기·일하기·나르기 자세를 고른다.
 * 외형은 나이·성별에서 (아이가 자라면 성인 외형). 먼 사람은 자세 계산을 2·4프레임에 한 번만 한다.
 */
export class PeopleView {
  readonly renderer = new PeopleRenderer();
  /** 갤러리 견본 (있으면 함께 그린다) */
  showcase: Showcase[] = [];
  motion: Motion = 'idle';
  private vis = new Map<number, Vis>();
  private shows: Vis[] = [];
  private t = 0;
  private frameNo = 0;
  private colorCache = new Map<string, PersonColors>();

  constructor(private terrain: Terrain, private state: GameState) {}

  get group() { return this.renderer.group; }
  get drawn() { return this.renderer.drawn; }

  private colors(look: AppearanceDef, seed: number) {
    const key = look.id + '|' + seed;
    let c = this.colorCache.get(key);
    if (!c) {
      if (this.colorCache.size > 4000) this.colorCache.clear();
      this.colorCache.set(key, (c = pickColors(look, seed)));
    }
    return c;
  }

  frame(dt: number, camera: THREE.Camera) {
    this.t += dt;
    this.frameNo++;
    const cam = camera.position;
    const k = Math.min(1, dt * 10);
    const seen = new Set<number>();
    for (const u of this.state.units) {
      personDefaults(u);
      seen.add(u.id);
      const look = lookOf(u);
      let v = this.vis.get(u.id);
      if (!v || v.lookId !== look.id) {
        const old = v;
        v = {
          look, lookId: look.id, colors: this.colors(look, u.seed!),
          x: old?.x ?? u.x, y: 0, z: old?.z ?? u.z, heading: old?.heading ?? 0,
          pose: createPose(), phase: 0, posedAt: -99,
        };
        this.vis.set(u.id, v);
      }
      const ox = v.x, oz = v.z;
      v.x += (u.x - v.x) * k;
      v.z += (u.z - v.z) * k;
      const moved = Math.hypot(v.x - ox, v.z - oz);
      const moving = dt > 0 && moved / dt > 0.25;
      const scale = look.scale ?? 1;

      // 방향: 걸으면 걷는 쪽, 일하면 노드 쪽
      let face: number | null = null;
      if (moving) face = Math.atan2(v.x - ox, v.z - oz);
      else if (u.state === 'work' && u.target !== undefined) {
        const n = this.state.node(u.target);
        if (n) face = Math.atan2(n.x - v.x, n.z - v.z);
      }
      if (face !== null) {
        let d = face - v.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.heading += d * Math.min(1, dt * 9);
      }
      const running = moving && !!u.run;
      if (moving) v.phase += (moved / ((running ? CYCLE_RUN : CYCLE_WALK) * scale)) * Math.PI * 2;
      v.y = this.terrain.heightAt(v.x, v.z);

      // 연장·짐
      const male = u.sex !== 'f';
      const worker = u.role === 'gather' || u.role === 'haul';
      let work: WorkAction | undefined;
      if (u.state === 'work' && u.target !== undefined) {
        work = this.state.node(u.target)?.kind === 'tree' ? 'axe' : 'pick';
      }
      v.tool = work ? WORK_TOOL[work] : undefined;
      v.load = u.carry ? loadKindOf(u.carry.res) : undefined;
      v.carry = v.load ? carryStyle(male, v.load) : undefined;
      v.jige = worker && male && !work;

      // 자세 (먼 사람은 덜 자주)
      const dist = Math.hypot(v.x - cam.x, v.z - cam.z);
      const stride = dist > 110 ? 4 : dist > 60 ? 2 : 1;
      if (this.frameNo - v.posedAt < stride) continue;
      v.posedAt = this.frameNo;
      const time = this.t + u.id * 0.37;
      if (work) sampleLoop(WORK_CLIPS[work], time, v.pose);
      else if (running) runPose(v.pose, v.phase);
      else if (moving) walkPose(v.pose, v.phase, strideOf(look));
      else idlePose(v.pose, time);
      if (v.carry) applyCarry(v.pose, v.carry, v.phase);
    }
    for (const id of this.vis.keys()) if (!seen.has(id)) this.vis.delete(id);

    this.poseShowcase(dt);
    this.renderer.update(this.views(), camera);
  }

  private *views(): Iterable<PersonView> {
    yield* this.vis.values();
    yield* this.shows;
  }

  /** 갤러리 견본: 제자리에서 고른 동작을 한다 */
  private poseShowcase(dt: number) {
    if (this.shows.length !== this.showcase.length || this.shows.some((s, i) => s.look !== this.showcase[i].look)) {
      this.shows = this.showcase.map((s) => ({
        look: s.look, lookId: s.look.id, colors: this.colors(s.look, s.seed),
        x: s.x, y: this.terrain.heightAt(s.x, s.z), z: s.z, heading: s.heading,
        pose: createPose(), phase: 0, posedAt: 0,
      }));
    }
    const m = this.motion;
    this.shows.forEach((v, i) => {
      const s = this.showcase[i];
      v.x = s.x; v.z = s.z; v.heading = s.heading;
      v.y = this.terrain.heightAt(s.x, s.z);
      const scale = v.look.scale ?? 1;
      const work = m in WORK_CLIPS ? (m as WorkAction) : undefined;
      const speed = m === 'run' ? 3.4 : 1.4;
      v.phase += (dt * speed / ((m === 'run' ? CYCLE_RUN : CYCLE_WALK) * scale)) * Math.PI * 2;
      v.tool = work ? WORK_TOOL[work] : undefined;
      v.carry = m === 'carryJige' ? 'jige' : m === 'carryHead' ? 'head' : m === 'carryArms' ? 'arms' : undefined;
      v.load = v.carry ? (v.carry === 'arms' ? 'wood' : v.carry === 'head' ? 'clay' : 'stone') : undefined;
      v.jige = v.carry === 'jige';
      const time = this.t + i * 0.37;
      if (work) sampleLoop(WORK_CLIPS[work], time, v.pose);
      else if (m === 'run') runPose(v.pose, v.phase);
      else if (m === 'idle') idlePose(v.pose, time);
      else walkPose(v.pose, v.phase, strideOf(v.look));
      if (v.carry) applyCarry(v.pose, v.carry, v.phase);
    });
  }
}

/** 치마는 보폭이 작다 */
const strideOf = (look: AppearanceDef) => (look.bottom === 'chima' ? 0.3 : look.bottom === 'chimaShort' ? 0.36 : 0.42);

/** 남자는 지게, 여자는 무거운 것(돌·흙)은 머리에 이고 가벼운 것(나무·짚)은 안는다 */
function carryStyle(male: boolean, load: LoadKind): CarryStyle {
  if (male) return 'jige';
  return load === 'stone' || load === 'clay' ? 'head' : 'arms';
}

/** 갤러리 줄: 성인 남·여, 어린이 남·여, 비교용 병사 */
export function galleryLooks(): AppearanceDef[] {
  return ['commoner_m', 'commoner_f', 'commoner_m_child', 'commoner_f_child', 'soldier_ref'].map((id) => Registry.appearance(id));
}
