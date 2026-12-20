import type * as THREE from 'three';
import type { GameState } from '../../core/GameState';
import { Registry } from '../../core/Registry';
import type { AppearanceDef } from '../../data/appearance/types';
import { carryItems, carryLayout, carryStyleOf, type CarryStyle } from '../../data/carry';
import type { ResourceId } from '../../data/resources';
import type { CarryAct } from '../../entities/Unit';
import { actDuration, actPhase } from '../../systems/Carry';
import { lookOf, personDefaults } from '../../systems/People';
import type { Terrain } from '../../world/Terrain';
import { applyCarry, BUILD_CLIP_LIST, CLIPS, crouchPose, idlePose, runPose, sampleLoop, stackPose, tiePose, walkPose, WORK_CLIPS, WORK_TOOL, type ToolKind, type WorkAction } from './anim';
import { BUILD_ACTIONS } from '../../data/buildActions';
import type { CarryView } from './CarryRenderer';
import { PeopleRenderer, pickColors, type PersonColors, type PersonView } from './PeopleRenderer';
import { createPose } from './Pose';

/** 갤러리에서 고를 수 있는 동작 */
export type Motion = string;
export const MOTIONS: [Motion, string][] = [
  ['idle', '대기'], ['walk', '걷기'], ['run', '뛰기'],
  ['hammer', '망치질'], ['hoe', '괭이질'], ['axe', '도끼질'], ['pick', '돌 캐기'],
  ...BUILD_CLIP_LIST.map(([id, name]) => [id, `건설: ${name}`] as [Motion, string]),
  ['carry', '나르기 (남 지게 · 여 머리)'], ['carryJige', '나르기 (지게)'], ['carryHead', '나르기 (머리)'], ['carryArms', '나르기 (안기)'],
  ['loadCycle', '싣기 (반복)'], ['unloadCycle', '내리기 (반복)'],
];
/** 갤러리 동작의 연장 */
const MOTION_TOOL: Record<string, ToolKind | undefined> = { ...WORK_TOOL, ...Object.fromEntries(BUILD_CLIP_LIST.map(([id, , t]) => [id, t])) };

/** 갤러리 견본 한 사람 */
export interface Showcase { look: AppearanceDef; seed: number; x: number; z: number; heading: number }

interface Spot { x: number; y: number; z: number; heading: number }

interface Vis extends PersonView {
  lookId: string;
  phase: number;
  /** 자세를 마지막으로 계산한 프레임 */
  posedAt: number;
  /** 짐 틀을 받쳐 두는 자리·더미 자리 (일·싣기·내리기 동안 고정) */
  prop?: Spot;
  pile?: Spot;
  /** 싣기·내리기 진행 시각 (시뮬레이션 10Hz를 부드럽게) */
  actT: number;
  /** 지게 흔들림 스프링 */
  lag: { p: number; pv: number; r: number; rv: number };
  cv: CarryView;
  seed: number;
  /** 수레: 수레 가운데(부드럽게 따라간 위치)와 바퀴가 굴러간 거리 */
  base?: { x: number; z: number; dist: number };
  /** 건설·농사 동작: 지금 동작과 그 진행 시각 (시뮬레이션 10Hz를 부드럽게) */
  wAct?: string;
  wT: number;
}

/** 수레 모는 사람 자리 (수레 기준: 왼쪽, 소 머리 옆) */
export const DRIVER_OFFSET = { left: 0.95, fwd: 2.9 };

/** 한 사람의 짐 상황 (시뮬레이션 유닛이든 갤러리 견본이든) */
interface CarryCtx {
  male: boolean;
  /** 지게를 늘 지는 사람 (남자 일꾼) */
  jigeOwner: boolean;
  /** 방식 강제 (갤러리) */
  style?: CarryStyle;
  res?: ResourceId;
  amt: number;
  act?: CarryAct;
  /** 일 동작 클립 이름 (anim CLIPS) */
  work?: string;
  workT: number;
  /** 클립 재생 시각 (없으면 time) */
  clipT?: number;
  moving: boolean;
  running: boolean;
  time: number;
  /** 카메라에서 멀다 → 하나씩 올리는 연출 생략 */
  far: boolean;
  /** 더미가 정면 (바위에서 바로 싣기) */
  pileFront: boolean;
  /** 받침 자리를 매 프레임 다시 계산 (갤러리 회전) */
  recompute: boolean;
}

/** 한 걸음 주기(두 걸음)에 나아가는 거리 (m, 키 1 기준) */
const CYCLE_WALK = 1.25, CYCLE_RUN = 1.9;
/** 이보다 멀면 싣기·내리기를 하나씩 보여 주지 않는다 */
const ACT_DETAIL_DIST = 60;
const REST_POSE = createPose();

const sm = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
/** 하나씩 싣기 주기 t → 조각 위치 (0 더미 ~ 1 슬롯): 집는 동안 더미에, 올리는 동안 이동 */
const itemPath = (t: number) => (t < 0.35 ? 0 : t < 0.85 ? (t - 0.35) / 0.5 : 1);

/**
 * 시뮬레이션(state.units) → 사람 그리기 입력(PersonView).
 * 10Hz 위치를 매 프레임 부드럽게 따라가고, 상태에 따라 걷기·뛰기·일하기·나르기·싣기·내리기 자세를 고른다.
 * 외형은 나이·성별에서 (아이가 자라면 성인 외형). 먼 사람은 자세 계산을 2·4프레임에 한 번만 한다.
 */
export class PeopleView {
  readonly renderer = new PeopleRenderer();
  /** 갤러리 견본 (있으면 함께 그린다) */
  showcase: Showcase[] = [];
  motion: Motion = 'idle';
  /** 갤러리 '짐 보기': 자원·양·방향 */
  showRes: ResourceId = 'stone';
  showAmt = 4;
  showYaw = 0;
  showSpin = false;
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

  private newVis(look: AppearanceDef, seed: number, x: number, z: number, heading: number): Vis {
    return {
      look, lookId: look.id, colors: this.colors(look, seed), x, y: 0, z, heading,
      pose: createPose(), phase: 0, posedAt: -99, actT: 0, seed, wT: 0,
      lag: { p: 0, pv: 0, r: 0, rv: 0 },
      cv: { style: 'jige', filled: 0, rope: false, place: 0, lagPitch: 0, lagRoll: 0, stick: 'none', container: false, seed, ground: 0 },
    };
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
        v = this.newVis(look, u.seed!, v?.x ?? u.x, v?.z ?? u.z, v?.heading ?? 0);
        this.vis.set(u.id, v);
      }
      if (u.vehicle) { this.driver(v, u.x, u.z, dt, k, cam, u.id, u.sex !== 'f'); continue; }
      const ox = v.x, oz = v.z, oh = v.heading;
      v.x += (u.x - v.x) * k;
      v.z += (u.z - v.z) * k;
      const moved = Math.hypot(v.x - ox, v.z - oz);
      const moving = dt > 0 && moved / dt > 0.25;
      const scale = look.scale ?? 1;

      // 방향: 걸으면 걷는 쪽, 일하면 노드 쪽 (싣고 내리는 동안은 그대로), 건설·농사·사다리는 바라볼 점 쪽
      const climbing = u.state === 'climb';
      let face: number | null = null;
      if (climbing && u.fx !== undefined && u.fz !== undefined) face = Math.atan2(u.fx - v.x, u.fz - v.z);
      else if (moving) face = Math.atan2(v.x - ox, v.z - oz);
      else if (u.state === 'work' && u.target !== undefined && u.role === 'gather') {
        const n = this.state.node(u.target);
        if (n) face = Math.atan2(n.x - v.x, n.z - v.z);
      } else if ((u.state === 'work' || u.state === 'chore') && u.fx !== undefined && u.fz !== undefined) {
        face = Math.atan2(u.fx - v.x, u.fz - v.z);
      }
      if (face !== null) {
        let d = face - v.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.heading += d * Math.min(1, dt * 9);
      }
      const running = moving && !!u.run;
      if (moving && !climbing) v.phase += (moved / ((running ? CYCLE_RUN : CYCLE_WALK) * scale)) * Math.PI * 2;
      // 비계 위·사다리 중간이면 발 높이 (lift = 월드 높이)
      const gy = this.terrain.heightAt(v.x, v.z);
      v.y = u.lift !== undefined ? v.y + (Math.max(gy, u.lift) - v.y) * Math.min(1, dt * 12) : gy;

      const dist = Math.hypot(v.x - cam.x, v.z - cam.z);
      const far = dist > ACT_DETAIL_DIST;
      const worker = u.role === 'gather' || u.role === 'haul' || (u.role === 'build' && u.task === 'haul');
      let work: string | undefined;
      let tool: ToolKind | undefined;
      let clipT: number | undefined;
      if (u.role === 'gather' && u.state === 'work' && u.target !== undefined) {
        const w: WorkAction = this.state.node(u.target)?.kind === 'tree' ? 'axe' : 'pick';
        work = w; tool = WORK_TOOL[w];
      } else if (climbing) {
        work = 'climb';
      } else if ((u.state === 'work' || u.state === 'chore') && u.action && BUILD_ACTIONS[u.action]) {
        // 건설·농사·집안일 동작 (멀면 일은 망치질 하나로, 쉬기는 그냥 서 있기)
        const a = BUILD_ACTIONS[u.action];
        if (far) { if (a.work) { work = u.role === 'farm' ? 'hoe' : 'hammer'; tool = u.role === 'farm' ? 'hoe' : 'mallet'; } }
        else { work = a.clip; tool = a.tool === 'none' ? undefined : a.tool; }
        if (v.wAct !== u.action || Math.abs(v.wT - u.timer) > 0.6) { v.wAct = u.action; v.wT = u.timer; }
        else v.wT += dt;
        clipT = v.wT;
      }
      if (!work) v.wAct = undefined;
      v.tool = tool;
      // 싣기·내리기 시각: 시뮬레이션 timer를 따라가되 거꾸로 가지 않게
      if (u.act) v.actT = u.timer < v.actT - 0.5 ? u.timer : Math.max(v.actT, v.actT + (u.timer - v.actT) * Math.min(1, dt * 12));
      else v.actT = 0;

      const stride = dist > 110 ? 4 : dist > 60 ? 2 : 1;
      const posing = this.frameNo - v.posedAt >= stride;
      if (posing) v.posedAt = this.frameNo;
      this.update(v, {
        male: u.sex !== 'f', jigeOwner: worker && u.sex !== 'f',
        res: u.carry?.res, amt: u.carry?.amt ?? 0, act: u.act,
        work, workT: u.state === 'work' ? u.timer : 0, clipT,
        moving: moving && !climbing, running, time: this.t + u.id * 0.37,
        far, pileFront: u.role === 'gather' && u.state === 'load', recompute: false,
      }, dt, posing, oh);
    }
    for (const id of this.vis.keys()) if (!seen.has(id)) this.vis.delete(id);

    this.poseShowcase(dt);
    this.renderer.update(this.views(), camera);
  }

  /** 수레 가운데 위치·방향 (VehicleRenderer가 같은 값을 쓴다) */
  vehicleBase(id: number): { x: number; z: number; heading: number; dist: number } | undefined {
    const v = this.vis.get(id);
    return v?.base ? { x: v.base.x, z: v.base.z, heading: v.heading, dist: v.base.dist } : undefined;
  }

  /** 수레 모는 사람: 수레를 부드럽게 따라가고, 소 머리 옆에서 걷는다 */
  private driver(v: Vis, ux: number, uz: number, dt: number, k: number, cam: THREE.Vector3, id: number, male: boolean) {
    const b = (v.base ??= { x: ux, z: uz, dist: 0 });
    const ox = b.x, oz = b.z, oh = v.heading;
    b.x += (ux - b.x) * k;
    b.z += (uz - b.z) * k;
    const moved = Math.hypot(b.x - ox, b.z - oz);
    b.dist += moved;
    const moving = dt > 0 && moved / dt > 0.15;
    if (moving) {
      let d = Math.atan2(b.x - ox, b.z - oz) - v.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      v.heading += d * Math.min(1, dt * 4);
    }
    const s = Math.sin(v.heading), c = Math.cos(v.heading);
    const O = DRIVER_OFFSET;
    v.x = b.x + s * O.fwd + c * O.left;
    v.z = b.z + c * O.fwd - s * O.left;
    v.y = this.terrain.heightAt(v.x, v.z);
    if (moving) v.phase += (moved / (CYCLE_WALK * (v.look.scale ?? 1))) * Math.PI * 2;
    const dist = Math.hypot(v.x - cam.x, v.z - cam.z);
    const stride = dist > 110 ? 4 : dist > 60 ? 2 : 1;
    const posing = this.frameNo - v.posedAt >= stride;
    if (posing) v.posedAt = this.frameNo;
    this.update(v, { male, jigeOwner: false, amt: 0, workT: 0, moving, running: false, time: this.t + id * 0.37, far: dist > ACT_DETAIL_DIST, pileFront: false, recompute: false }, dt, posing, oh);
  }

  private *views(): Iterable<PersonView> {
    yield* this.vis.values();
    yield* this.shows;
  }

  /** 자세 + 짐 그리기 입력 */
  private update(v: Vis, c: CarryCtx, dt: number, posing: boolean, oldHeading: number) {
    const style: CarryStyle | undefined = c.style ?? c.act?.style ?? (c.res ? carryStyleOf(c.male ? 'm' : 'f', c.res) : c.jigeOwner ? 'jige' : undefined);
    const busy = !!c.act || !!c.work;
    if (!busy) { v.prop = undefined; v.pile = undefined; }
    else if (style && (!v.prop || c.recompute)) this.spots(v, style, c.pileFront);

    // 기본 자세
    if (posing) {
      if (c.work) { Object.assign(v.pose, REST_POSE); sampleLoop(CLIPS[c.work] ?? WORK_CLIPS.hammer, c.clipT ?? c.time, v.pose); }
      else if (c.running) runPose(v.pose, v.phase);
      else if (c.moving) walkPose(v.pose, v.phase, strideOf(v.look));
      else idlePose(v.pose, c.time);
    }
    if (!style || v.look.ageGroup === 'child') { v.carry = undefined; return; }

    const cv = v.cv;
    cv.style = style;
    cv.res = c.act?.res ?? c.res;
    cv.seed = v.seed;
    cv.ground = v.y;
    cv.placeAt = v.prop;
    cv.pile = v.pile;
    cv.moving = undefined;
    cv.rope = false;
    cv.place = 0;
    cv.container = style !== 'arms';
    const items = cv.res ? carryItems(style, cv.res, c.amt) : 0;
    const placeYaw = style === 'jige' ? -0.75 : 0;
    const pileYaw = c.pileFront ? 0 : 0.6;
    const low = style === 'head' ? 1 : 0;

    if (c.act) {
      const a = c.act;
      const ph = actPhase(a, Math.min(v.actT, actDuration(a)));
      const canPlace = style !== 'arms';
      const load = a.kind === 'load';
      if (ph.phase === 'set') {
        cv.place = canPlace ? sm(ph.f) : 0;
        cv.filled = load ? 0 : a.items;
        cv.rope = !load && ph.f < 0.3;
        if (posing) crouchPose(v.pose, Math.sin(Math.PI * ph.f), style, 1 - ph.f);
      } else if (ph.phase === 'items') {
        cv.place = canPlace ? 1 : 0;
        if (c.far) cv.filled = load ? a.items : 0;
        else if (load) {
          cv.filled = ph.item;
          cv.moving = { index: ph.item, f: itemPath(ph.itemF) };
        } else {
          const idx = a.items - 1 - ph.item;
          cv.filled = idx;
          cv.moving = { index: idx, f: itemPath(1 - ph.itemF) };
        }
        if (posing) stackPose(v.pose, load ? ph.itemF : 1 - ph.itemF, pileYaw, placeYaw, low);
      } else if (ph.phase === 'tie') {
        cv.place = 1;
        cv.filled = a.items;
        cv.rope = ph.f > 0.5;
        if (posing) tiePose(v.pose, ph.f, placeYaw);
      } else {
        cv.place = canPlace ? 1 - sm(ph.f) : 0;
        cv.filled = load ? a.items : 0;
        cv.rope = load;
        if (posing) crouchPose(v.pose, Math.sin(Math.PI * ph.f), style, ph.f);
      }
      if (style === 'head' && !load && ph.phase === 'lift') cv.container = false;
    } else if (c.work) {
      // 일하는 동안 지게는 옆에 받쳐 둔다 (머리 그릇은 안 보임)
      cv.place = style === 'jige' ? sm(c.workT / 0.5) : 0;
      cv.filled = 0;
      cv.container = style === 'jige';
      if (style !== 'jige') { v.carry = undefined; return; }
    } else {
      cv.filled = items;
      cv.rope = true;
      if (style === 'head' && !items) cv.container = false;
      if (posing && (items || style === 'jige')) applyCarry(v.pose, style, v.phase);
    }
    cv.stick = style === 'jige' ? (cv.place < 0.5 ? 'hand' : 'prop') : 'none';

    // 지게 2차 흔들림: 걸음보다 조금 늦게 출렁이고, 돌 때 바깥으로 기운다
    const L = v.lag;
    let tp = 0, tr = 0;
    if (style === 'jige' && cv.place === 0 && c.moving) {
      tp = Math.sin(v.phase * 2 - 1.1) * (c.running ? 0.07 : 0.045);
      tr = Math.sin(v.phase - 1.1) * 0.03;
      let dh = v.heading - oldHeading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      if (dt > 0) tr += Math.max(-0.12, Math.min(0.12, (-dh / dt) * 0.04));
    }
    const kk = 70, cc = 10, h = Math.min(dt, 0.05);
    L.pv += ((tp - L.p) * kk - L.pv * cc) * h; L.p += L.pv * h;
    L.rv += ((tr - L.r) * kk - L.rv * cc) * h; L.r += L.rv * h;
    cv.lagPitch = L.p;
    cv.lagRoll = L.r;
    v.carry = cv;
  }

  /** 짐 틀 받침 자리(지게는 오른쪽 옆, 그릇은 앞)와 더미 자리 */
  private spots(v: Vis, style: CarryStyle, pileFront: boolean) {
    const s = Math.sin(v.heading), co = Math.cos(v.heading);
    const fwd = [s, co], left = [co, -s];
    const at = (f: number, l: number): Spot => {
      const x = v.x + fwd[0] * f + left[0] * l, z = v.z + fwd[1] * f + left[1] * l;
      return { x, z, y: this.terrain.heightAt(x, z), heading: v.heading };
    };
    v.prop = style === 'jige' ? at(0.05, -0.62) : at(0.5, 0);
    v.pile = pileFront ? at(0.5, 0.1) : style === 'jige' ? at(0.18, 0.45) : at(0.28, 0.42);
  }

  /** 갤러리 견본: 제자리에서 고른 동작을 한다 */
  private poseShowcase(dt: number) {
    if (this.shows.length !== this.showcase.length || this.shows.some((s, i) => s.look !== this.showcase[i].look)) {
      this.shows = this.showcase.map((s) => this.newVis(s.look, s.seed, s.x, s.z, s.heading));
    }
    const m = this.motion;
    const yaw = this.showSpin ? this.t * 0.6 : this.showYaw;
    this.shows.forEach((v, i) => {
      const s = this.showcase[i];
      v.x = s.x; v.z = s.z;
      const oh = v.heading;
      v.heading = s.heading + yaw;
      v.y = this.terrain.heightAt(s.x, s.z);
      const scale = v.look.scale ?? 1;
      const work = m in CLIPS ? m : undefined;
      const walking = m === 'walk' || m === 'run' || m.startsWith('carry');
      const speed = m === 'run' ? 3.4 : 1.4;
      if (walking) v.phase += (dt * speed / ((m === 'run' ? CYCLE_RUN : CYCLE_WALK) * scale)) * Math.PI * 2;
      v.tool = work ? MOTION_TOOL[work] : undefined;
      const male = v.look.sex !== 'f';
      const forced: CarryStyle | undefined = m === 'carryJige' ? 'jige' : m === 'carryHead' ? 'head' : m === 'carryArms' ? 'arms' : undefined;
      const carrying = m.startsWith('carry') || m === 'loadCycle' || m === 'unloadCycle';
      const res = this.showRes;
      const style = forced ?? carryStyleOf(male ? 'm' : 'f', res);
      let act: CarryAct | undefined;
      if (m === 'loadCycle' || m === 'unloadCycle') {
        const amt = Math.max(1, this.showAmt);
        act = { kind: m === 'loadCycle' ? 'load' : 'unload', style, res, amt, items: carryItems(style, res, amt), set: true };
        const dur = actDuration(act);
        const t = (this.t + i * 0.3) % (dur + 1.2);
        if (t > dur) act = undefined;
        else v.actT = t;
      }
      this.update(v, {
        male, jigeOwner: carrying && style === 'jige', style: carrying ? style : undefined,
        res: carrying && this.showAmt > 0 ? res : undefined,
        amt: m === 'unloadCycle' && !act ? 0 : m === 'loadCycle' && !act ? Math.max(1, this.showAmt) : this.showAmt,
        act, work, workT: 1, moving: walking, running: m === 'run', time: this.t + i * 0.37,
        far: false, pileFront: false, recompute: true,
      }, dt, true, oh);
      if (!carrying && !work) v.carry = undefined;
    });
  }
}

/** 치마는 보폭이 작다 */
const strideOf = (look: AppearanceDef) => (look.bottom === 'chima' ? 0.3 : look.bottom === 'chimaShort' ? 0.36 : 0.42);

/** 갤러리 '짐 보기' 양 슬라이더 최대 (지게 기준) */
export const showMaxAmt = (res: ResourceId) => carryLayout('jige', res).capacity;

/** 갤러리 줄: 성인 남·여, 어린이 남·여, 비교용 병사 */
export function galleryLooks(): AppearanceDef[] {
  return ['commoner_m', 'commoner_f', 'commoner_m_child', 'commoner_f_child', 'soldier_ref'].map((id) => Registry.appearance(id));
}
