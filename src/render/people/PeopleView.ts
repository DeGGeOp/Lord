import { COMBAT } from '../../data/combat';
import { dutyVis } from './dutyPoses';
import { fortVis } from './fortPoses';
import * as THREE from 'three';
import { PEOPLE_LOD } from '../../data/renderLod';
import { HUNT } from '../../data/hunting';
import { rodPitch } from '../../data/fishing';
import type { BuildingState } from '../../entities/Building';
import { WATER, WELL, headCarry, vesselOf } from '../../data/water';
import { localToWorld } from '../../entities/BuildingLayout';
import { wellSpots } from '../../entities/WellGeom';
import type { WaterPhase, WaterTrip } from '../../entities/Unit';
import { vesselRestOf, type JarSpot } from '../../systems/WaterSystem';
import type { WaterView } from './waterGear';
import { holdArms, pullProgress, queuePose, waterActPose, waterWalkPose, type Hold } from './waterAnim';
import type { GameState } from '../../core/GameState';
import { Registry } from '../../core/Registry';
import type { AppearanceDef } from '../../data/appearance/types';
import { carryItems, carryLayout, carryStyleOf, type CarryStyle } from '../../data/carry';
import type { ResourceId } from '../../data/resources';
import type { CarryAct } from '../../entities/Unit';
import { actDuration, actPhase } from '../../systems/Carry';
import { lookOf, personDefaults } from '../../systems/People';
import type { Terrain } from '../../world/Terrain';
import { aimPose, fishPose, stalkPose, applyCarry, applyPush, floorSitPose, leanPose, BUILD_CLIP_LIST, CLIPS, crouchPose, fidgetPose, idlePose, runPose, sampleLoop, sitPose, stackPose, swingRhythm, tiePose, walkPose, WORK_CLIPS, WORK_TOOL, type FidgetIn, type HitLocal, type ToolKind } from './anim';
import { ACTIONS, BLEND, DUST, JUMP_CHECK, WORK_LOD, hash01, type Posture } from '../../data/fidget';
import type { UnitStateData } from '../../entities/Unit';
import { BODY } from './Rig';
import type { CarryView } from './CarryRenderer';
import { PeopleRenderer, pickColors, type PersonColors, type PersonView } from './PeopleRenderer';
import { copyPose, createPose, lerpPose, WEAPON_KEYS, type Pose } from './Pose';
import { REST } from '../../data/restSpots';
import { FOREST } from '../../data/forestry';
import { CLAY } from '../../data/clayPit';
import { PIT } from '../../data/quarryPit';
import { gatherOf } from '../../data/buildings/types';

/** 갤러리에서 고를 수 있는 동작 */
export type Motion = string;
export const MOTIONS: [Motion, string][] = [
  ['idle', '대기'], ['walk', '걷기'], ['run', '뛰기'],
  ['hammer', '망치질'], ['hoe', '괭이질'], ['axe', '도끼질'], ['pick', '돌 캐기'], ['shovel', '삽질'],
  ...BUILD_CLIP_LIST.map(([id, name]) => [id, `건설: ${name}`] as [Motion, string]),
  ['carry', '나르기 (남 지게 · 여 머리)'], ['carryJige', '나르기 (지게)'], ['carryHead', '나르기 (머리)'], ['carryArms', '나르기 (안기)'],
  ['loadCycle', '싣기 (반복)'], ['unloadCycle', '내리기 (반복)'],
  ['waterEmpty', '물: 빈 그릇 들고 걷기'], ['waterFull', '물: 양동이 이고·들고·물지게 지고 걷기'], ['waterQueue', '물: 줄 서서 기다리기'], ['waterDraw', '물: 긷기 한 바퀴 (반복)'],
];
/** 갤러리 물 긷기 한 바퀴 (단계, 길이) */
const GAL_WATER: [WaterPhase, number][] = [['take', 1], ['toWell', 2.5], ['set', 1.1], ['throw', 1], ['lower', 1.3], ['pull', 3], ['pour', 1.5], ['throw', 1], ['lower', 1.3], ['pull', 3], ['pour', 1.5], ['hang', 0.9], ['lift', 1.6], ['toHome', 3], ['jar', 2.2], ['put', 1]];
const GAL_WATER_LEN = GAL_WATER.reduce((a, [, d]) => a + d, 0);
/** 갤러리 가짜 우물 자리 */
interface GalSite { well: { x: number; z: number; rot: number; baseY: number }; rest: Spot; jar: JarSpot }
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
  /** 크로스페이드: 자세 출처(걷기·서기·자세+조각…)가 바뀌면 직전 화면 자세에서 섞어 넘어간다 */
  src: string;
  from: Pose;
  fadeAt: number;
  fadeDur: number;
  /** 높이를 따라가기 시작했나 */
  yInit: boolean;
  /** 이 조각에서 먼지를 낸 두드림 수 */
  hits: number;
  hitKey: string;
  /** 도끼·곡괭이 리듬: 친 횟수 (늘면 조각이 튄다) */
  gHits: number;
  gKey: string;
  /** 점프 검사: 직전 몸 높이·시각 */
  jRoot?: number;
  jT: number;
  /** 바닥 높이 캐시 (마지막으로 잰 자리) */
  gx?: number; gz?: number; gy?: number;
  /** 성벽 위에 있었나 · 떨어지는 빠르기 */
  high?: boolean; vy?: number;
  /** 손망치가 손에 있나 (꺼내기·꽂기 조각 가운데서 바뀜) */
  inHand?: boolean;
  /** 물 긷기 단계와 그 진행 시각 (sim 10Hz를 부드럽게) */
  wwAct?: string;
  wwT?: number;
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
  /** 작업 자세 더 숙이기 (밑동 찍기·땅에 누운 줄기 자르기) */
  bend?: number;
  /** 건설 동작 (주섬주섬·뚝딱) */
  fid?: FidgetIn;
  /** 마루에 걸터앉음: 골반 오프셋 */
  sitY?: number;
  /** 방바닥·기대기 쉬는 자세 */
  rest?: 'cross' | 'wall' | 'lean';
  /** 문 미는 팔 (0~1) */
  push?: number;
  /** 카메라 거리 (먼지 생략) */
  camDist?: number;
  moving: boolean;
  running: boolean;
  time: number;
  /** 카메라에서 멀다 → 하나씩 올리는 연출 생략 */
  far: boolean;
  /** 더미가 정면 (바위에서 바로 싣기) */
  pileFront: boolean;
  /** 받침 자리를 매 프레임 다시 계산 (갤러리 회전) */
  recompute: boolean;
  /** 따로 계산한 자세 (물 긷기) — key가 바뀌면 크로스페이드 */
  custom?: { key: string; pose: (p: Pose) => void };
}

/** 한 걸음 주기(두 걸음)에 나아가는 거리 (m, 키 1 기준) */
const CYCLE_WALK = 1.25, CYCLE_RUN = 1.9;
/** 이보다 멀면 싣기·내리기를 하나씩 보여 주지 않는다 */
const ACT_DETAIL_DIST = 60;
const REST_POSE = createPose();
/** 건설 동작 조각 (sim BuildCrewSystem) */
const PIECES = new Set(['settle', 'fiddle', 'tap', 'pause', 'tilt', 'look', 'step', 'turn', 'draw', 'holster']);

const sm = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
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
  /** 가상 인부 (성벽 공사 — systems/FortCrew): 상태에는 없고 그리기만 한다 */
  /** 젖은 높이 (물일하는 인부) */
  wetOf: (id: number) => number = () => 0;
  /** 배에 가만히 실려 가는 사람이 보는 쪽 (걷는 시늉을 하지 않는다). 아니면 null · 수레의 발밑 높이 */
  ridingOf: (id: number) => number | null = () => null;
  cartY: (id: number, x: number, z: number, ground: number) => number = (_i, _x, _z, g) => g;
  /** 처음 그리는 수레가 보는 쪽 (멈춘 채 불러와도 소가 다리 밖에 서지 않게) */
  startOf: (u: UnitStateData) => number = () => 0;
  extra: () => UnitStateData[] = () => [];
  private *all(): Iterable<UnitStateData> { yield* this.state.units; yield* this.extra(); }
  private vis = new Map<number, Vis>();
  private shows: Vis[] = [];
  private t = 0;
  private frameNo = 0;
  private colorCache = new Map<string, PersonColors>();
  /** 건설 단계가 손망치 단계인가 (main이 construction으로 채운다) */
  malletStage: (u: UnitStateData) => boolean = () => false;
  /** 가구 물통 자리 (main이 WaterSystem으로 잇는다) */
  jarOf: (hh: number) => JarSpot | undefined = () => undefined;
  /** 선 바닥 높이 (망치질하러 기단 위에 올라선 현장 일꾼) — 기본은 땅 */
  /** 문 미는 팔 세기 (main: 문 여닫기) */
  pushOf: ((id: number) => number) | null = null;
  standY: (u: UnitStateData, x: number, z: number, ground: number) => number = (_u, _x, _z, g) => g;
  /** 낚시 자리 (앉기·서기) — main이 부두로 잇는다 */
  fishSpot: ((b: BuildingState, spot: number | undefined) => { sit: boolean } | undefined) | null = null;
  /** 몸 위치·방향·높이 (낚싯대 그림) */
  bodyOf(id: number): { x: number; y: number; z: number; heading: number; scale: number; wT: number } | undefined {
    const v = this.vis.get(id);
    return v ? { x: v.x, y: v.y, z: v.z, heading: v.heading, scale: v.look.scale ?? 1, wT: v.wT } : undefined;
  }
  /** 디버그: 망치질 IK가 못 닿은 최대 거리 (m) */
  ikMiss = 0;
  /** 디버그: 일꾼 몸 높이가 한 프레임에 너무 많이 바뀌면 경고 */
  jumpCheck = false;
  jumps = 0;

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
      src: '', from: createPose(), fadeAt: -99, fadeDur: 0, yInit: false, hits: 0, hitKey: '', gHits: 0, gKey: '', jT: 0,
      lag: { p: 0, pv: 0, r: 0, rv: 0 },
      cv: { style: 'jige', filled: 0, rope: false, place: 0, lagPitch: 0, lagRoll: 0, stick: 'none', container: false, seed, ground: 0 },
    };
  }

  private seen = new Set<number>();
  private px = 1300;
  /** 이 거리의 사람은 몇 장마다 자세를 셈하는가 */
  private every(dist: number) {
    const h = (PEOPLE_LOD.tall * this.px) / Math.max(1, dist);
    for (const [p, n] of PEOPLE_LOD.rate) if (h >= p) return n;
    return PEOPLE_LOD.out;
  }

  /** 지금 배속 (몸이 셈의 자리를 그만큼 바짝 따르고, 일 동작도 그만큼 빨라진다) */
  pace = 1;

  frame(dt: number, camera: THREE.Camera) {
    this.t += dt;
    this.frameNo++;
    const cam = camera.position;
    const pace = Math.max(1, this.pace), k = Math.min(1, dt * 10 * pace), gait = dt * PEOPLE_LOD.cadence;
    const seen = this.seen;
    seen.clear();
    // 1m 앞에서 1m가 몇 픽셀인가 (화면 키로 자세 간격을 정한다)
    const pc = camera as THREE.PerspectiveCamera;
    this.px = window.innerHeight / (2 * Math.tan(((pc.fov ?? 45) * Math.PI) / 360));
    this.renderer.aim(camera);
    for (const u of this.all()) {
      personDefaults(u);
      seen.add(u.id);
      const look = lookOf(u);
      let v = this.vis.get(u.id);
      if (!v || v.lookId !== look.id) {
        v = this.newVis(look, u.seed!, v?.x ?? u.x, v?.z ?? u.z, v?.heading ?? (u.vehicle ? this.startOf(u) : 0));
        this.vis.set(u.id, v);
      }
      if (u.vehicle) { this.driver(v, u.x, u.z, dt, k, cam, u.id, u.sex !== 'f'); continue; }
      const ox = v.x, oz = v.z, oh = v.heading;
      v.x += (u.x - v.x) * k;
      v.z += (u.z - v.z) * k;
      const ride = this.ridingOf(u.id), moved = Math.hypot(v.x - ox, v.z - oz);
      const moving = ride === null && dt > 0 && moved / dt > 0.25;
      const scale = look.scale ?? 1;

      // 방향: 걸으면 걷는 쪽, 일하면 노드 쪽 (싣고 내리는 동안은 그대로), 건설·농사·집안일은 바라볼 점 쪽
      let face: number | null = null;
      if (ride !== null) face = ride; else if (moving) face = Math.atan2(v.x - ox, v.z - oz);
      if (ride !== null) { /* 배가 가는 쪽 */ } else if (u.role === 'gather' && u.action === 'back' && u.fx !== undefined && u.fz !== undefined) face = Math.atan2(u.fx - v.x, u.fz - v.z);
      else if (moving) { /* 걷는 쪽 */ } else if ((u.state === 'work' || u.state === 'sit' || (u.role === 'water' && u.state === 'wait')) && u.fx !== undefined && u.fz !== undefined) {
        face = Math.atan2(u.fx - v.x, u.fz - v.z);
      }
      if (face !== null) {
        let d = face - v.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.heading += d * Math.min(1, dt * 9 * pace);
      }
      const running = moving && !!u.run;
      if (moving) v.phase += Math.min(gait, moved / ((running ? CYCLE_RUN : CYCLE_WALK) * scale)) * Math.PI * 2;
      const dist = Math.hypot(v.x - cam.x, v.z - cam.z);
      // 자세를 몇 프레임마다 셈하는가. 화면 밖은 서른 프레임마다 (들어올 때 어긋나 보이지 않게)
      const inView = dist < PEOPLE_LOD.hide && this.renderer.sees(v.x, v.y, v.z);
      const stride = inView ? this.every(dist) : PEOPLE_LOD.out;
      const posing = this.frameNo - v.posedAt >= stride;
      v.far = dist;
      if (posing) v.fresh = true;
      // 먼 사람·화면 밖 사람은 차례가 아니면 자리만 옮긴다
      if (!posing && (!inView || (dist > PEOPLE_LOD.simple && v.yInit))) { if (inView && moved > 1e-4) this.followY(v, dt * pace, moved, u); continue; }
      this.followY(v, dt * pace, moved, u);
      const far = dist > ACT_DETAIL_DIST;
      const worker = u.role === 'gather' || u.role === 'haul' || (u.role === 'build' && u.task === 'haul');
      let work: string | undefined;
      let tool: ToolKind | undefined;
      let clipT: number | undefined;
      let fid: FidgetIn | undefined;
      let bend: number | undefined;
      // 채집 일꾼: 도끼(벌목장)·곡괭이(채석장) — 손에 들었거나 허리 뒤에 멨다
      const hb = u.role === 'gather' ? this.state.building(u.home) : undefined;
      const gk = hb ? gatherOf(Registry.building(hb.defId))?.node : undefined;
      const gHand: ToolKind | undefined = gk === 'tree' ? 'axe' : gk === 'rock' || gk === 'ore' ? 'pick' : gk === 'soil' ? 'shovel' : gk === 'game' ? 'bow' : gk === 'fish' ? 'creel' : undefined;
      // 낚시꾼: 오갈 땐 낚싯대를 어깨에 (낚을 땐 손에 — FishingView가 그린다)
      const gBack: ToolKind | undefined = gk === 'tree' ? 'axeBack' : gk === 'rock' || gk === 'ore' ? 'pickBack' : gk === 'soil' ? 'shovelBack' : gk === 'game' ? 'bowBack' : gk === 'fish' ? (u.state === 'work' ? 'creel' : 'rod') : undefined;
      let gDraw = false;
      if (gk && u.state === 'work' && u.action) {
        if (v.wAct !== u.action || Math.abs(v.wT - u.timer) > 0.6) { v.wAct = u.action; v.wT = u.timer; }
        else { v.wT += dt * Math.max(0, this.pace); v.wT += (u.timer - v.wT) * Math.min(1, dt * 2 * pace); }
      }
      const gAct = gk && u.state === 'work' ? u.action : undefined;
      const digSquat = gAct === 'dig' && hash01(Math.floor(v.wT / 5) + v.seed * 3, 41) < 0.4;
      if (gAct === 'draw' || gAct === 'holster') {
        gDraw = true;
        work = 'fidget';
        fid = { posture: 'stand', piece: gAct, pt: Math.max(0, v.wT), pdur: FOREST.draw, time: this.t + v.seed * 0.001, seed: v.seed, pseed: v.seed * 17, far: dist > WORK_LOD.farDist, mallet: !!u.hold };
      } else if (gAct === 'pick' || gAct === 'dress' || digSquat) {
        // 쪼그려 앉아 돌을 챙긴다 (맨손 주섬주섬)
        const cyc = 1.7, k = Math.floor(v.wT / cyc);
        work = 'fidget';
        fid = { posture: 'squat', piece: k % 3 === 2 ? 'look' : 'fiddle', pt: v.wT - k * cyc, pdur: cyc, time: this.t + v.seed * 0.001, seed: v.seed, pseed: (v.seed * 31 + k * 7) | 0, far: dist > WORK_LOD.farDist, mallet: false };
      } else if (gAct === 'sort') {
        // 광산 선별대: 서서 광석을 두드려 고른다 (꾸밈)
        const cyc = 1.5, k = Math.floor(v.wT / cyc);
        const pieces = ['tap', 'tap', 'pause', 'tap', 'look'];
        work = 'fidget';
        fid = { posture: 'stand', piece: pieces[k % pieces.length], pt: v.wT - k * cyc, pdur: cyc, time: this.t + v.seed * 0.001, seed: v.seed, pseed: (v.seed * 29 + k * 5) | 0, far: dist > WORK_LOD.farDist, mallet: false,
          hit: { hx: -0.06, hy: 0.78, hz: 0.47, px: 0.13, py: 0.62, pz: 0.47, high: false } };
      } else if (gAct === 'shovel') {
        // 삽질: 밟아 박고 → 떠서 → 옆으로 던진다. 던질 때 흙이 튄다
        const r = swingRhythm(Math.max(0, v.wT), v.seed * 5 + (u.target ?? 0) * 3, CLAY.scoop);
        work = 'shovel';
        clipT = r.clipT;
        const hk = `${u.action}|${u.target}|${u.dur}`;
        if (hk !== v.gKey) { v.gKey = hk; v.gHits = r.hits; }
        if (r.hits > v.gHits) {
          v.gHits = r.hits;
          if (dist < DUST.farDist) {
            const side = v.heading + Math.PI / 2;
            this.renderer.dust.burst(v.x + Math.sin(side) * 0.7, v.y + 0.5, v.z + Math.cos(side) * 0.7, 'clay', 1.3);
          }
        }
      } else if (gAct === 'fell' || gAct === 'cut' || gAct === 'mine' || gAct === 'dig') {
        const tree = gk === 'tree';
        const cfg = tree ? FOREST.chop : PIT.pick;
        const r = swingRhythm(Math.max(0, v.wT), v.seed * 7 + (u.target ?? 0) * 13 + Math.floor((u.dur ?? 0) * 10), cfg);
        work = tree ? 'axe' : 'pick';
        clipT = r.clipT;
        bend = gAct === 'fell' ? 0.25 : gAct === 'cut' ? 0.45 : 0;
        const hk = `${u.action}|${u.target}|${u.dur}`;
        if (hk !== v.gKey) { v.gKey = hk; v.gHits = r.hits; }
        if (r.hits > v.gHits) {
          v.gHits = r.hits;
          if (dist < DUST.farDist && u.fx !== undefined && u.fz !== undefined) {
            const hy = gAct === 'mine' ? 0.95 : gAct === 'fell' ? 0.45 : 0.2;
            const kind = tree ? 'wood' : gAct === 'dig' ? 'dust' : 'stone';
            const hx = v.x + (u.fx - v.x) * 0.85, hz = v.z + (u.fz - v.z) * 0.85;
            this.renderer.dust.burst(hx, v.y + hy, hz, kind, tree ? 1.4 : 1.2);
          }
        }
      } else if (u.role === 'build' && u.state === 'work' && PIECES.has(u.action ?? '')) {
        // 건설: 주섬주섬(맨손) · 뚝딱(손망치). 조각 시각은 sim timer를 부드럽게 따라간다
        work = 'fidget';
        if (v.wAct !== u.action || Math.abs(v.wT - u.timer) > 0.6) { v.wAct = u.action; v.wT = u.timer; }
        else v.wT += dt;
        fid = {
          posture: u.posture ?? 'stand', piece: u.action!, pt: Math.max(0, v.wT), pdur: u.dur ?? 1,
          time: this.t + v.seed * 0.001, seed: v.seed, pseed: (v.seed * 31 + Math.floor((u.dur ?? 1) * 1000)) | 0,
          far: dist > WORK_LOD.farDist, mallet: !!u.hold,
          hit: u.hit ? this.hitLocal(v, u.hit, scale) : undefined,
        };
      } else if (u.state === 'work' && u.action && ACTIONS[u.action]?.clip) {
        // 농사 동작
        const a = ACTIONS[u.action];
        work = a.clip!;
        tool = a.tool;
        if (v.wAct !== u.action || Math.abs(v.wT - u.timer) > 0.6) { v.wAct = u.action; v.wT = u.timer; }
        else v.wT += dt;
        clipT = v.wT;
      }
      if (!work) v.wAct = undefined;
      // 건설 일꾼의 손망치: 손에 들었거나(꺼내기·꽂기 중엔 조각 가운데서 바뀜) 망치 단계면 허리춤에
      const malletOn = u.role === 'build' && (!!u.hold || u.action === 'draw' || u.action === 'holster' || (u.task === 'work' && this.malletStage(u)));
      v.tool = malletOn ? 'handMalletBelt' : gk ? (u.hold ? gHand : gBack) : tool;
      // 광부: 갱도 어둠 속으로 (1이면 그리지 않는다)
      v.dark = u.tunnel;
      const restK = u.state === 'sit' && (u.rest === 'cross' || u.rest === 'wall' || u.rest === 'lean') ? u.rest : undefined;
      const sitY = u.state === 'sit' && !restK && u.seatH !== undefined ? u.seatH / scale + 0.08 - BODY.PELVIS_H : undefined;
      // 싣기·내리기 시각: 시뮬레이션 timer를 따라가되 거꾸로 가지 않게
      if (u.act) v.actT = u.timer < v.actT - 0.5 ? u.timer : Math.max(v.actT, v.actT + (u.timer - v.actT) * Math.min(1, dt * 12));
      else v.actT = 0;

      if (posing) v.posedAt = v.posedAt < 0 ? this.frameNo - (u.id % stride) : this.frameNo;
      const wat = u.role === 'water' && u.water ? this.waterVis(v, u.water, dist, moving, dt) : undefined;
      // 사냥꾼: 살금살금 · 무릎 꿇고 겨누기 · 쏘기 · 둘러보기
      let hunt: CarryCtx['custom'];
      if (gk === 'game' && u.state === 'work') {
        if (gAct === 'stalk') hunt = { key: moving ? 'stalk' : 'stalkStill', pose: (p) => stalkPose(p, v.phase * 0.8, moving) };
        else if (gAct === 'aim') { const f = Math.min(1, Math.max(0, v.wT) / HUNT.aim); hunt = { key: 'aim', pose: (p) => aimPose(p, Math.min(1, f * 1.4), 0) }; }
        else if (gAct === 'shoot') { const t = Math.max(0, v.wT); hunt = { key: 'aim', pose: (p) => aimPose(p, 1, Math.min(1, (t + 0.05) / HUNT.release)) }; }
        else if (gAct === 'search' || gAct === 'spot' || gAct === 'regroup') {
          const look = gAct === 'spot' ? 0 : Math.sin((this.t + v.seed) * 0.9) * 0.9;
          hunt = { key: 'look', pose: (p) => { idlePose(p, this.t + v.seed); p.headYaw = look; p.torsoYaw = look * 0.3; if (gAct === 'spot') { p.pelvisY = -0.06; p.kneeL = p.kneeR = 0.3; p.hipL = p.hipR = 0.2; p.torsoPitch = 0.2; } } };
        }
      }
      // 낚시꾼: 걸터앉거나 서서 낚싯대를 잡는다 (던지기·챔질은 낚싯대 각으로)
      if (gk === 'fish' && u.state === 'work' && hb) {
        const spot = this.fishSpot?.(hb, u.spot);
        const sit = !!spot?.sit, t = Math.max(0, v.wT), act = gAct;
        hunt = { key: sit ? 'fishSit' : 'fishStand', pose: (p) => fishPose(p, this.t, v.seed, sit, rodPitch(act, t), act, t) };
      }
      // 서당·연무장이 맡은 사람 (공부·가르치기·훈련·포졸)
      v.weapon = undefined;
      const fv = u.fortAct && !u.fallen ? fortVis(u, this.t + u.id * 0.37, v.seed, moving, v.phase) : undefined;
      if (fv) { if (fv.custom) hunt = fv.custom; if (fv.tool !== undefined) v.tool = fv.tool ?? undefined; v.weapon = fv.weapon; }
      else if ((u.duty || u.unitType) && !wat) {
        const d = dutyVis(u, this.t + u.id * 0.37, v.seed, moving, v.phase);
        if (d) { if (d.custom) hunt = d.custom; if (d.tool !== undefined) v.tool = d.tool ?? undefined; v.weapon = d.weapon; }
      }
      v.wet = this.wetOf(u.id);
      v.water = wat?.view;
      if (wat) { v.wAct = undefined; v.tool = undefined; }
      // 쓰러짐 (systems/CombatSystem): 뒤로 넘어지고, 부상자는 일어나고, 전사자는 가라앉는다
      const fl = u.fallen;
      if (fl) {
        const F = COMBAT.fall;
        const down = Math.min(1, fl.t / F.fallTime);
        const up = fl.injured && fl.t > F.lieTime ? Math.min(1, fl.t - F.lieTime) : 0;
        const e = down * (1 - up);
        v.lie = e * e * (3 - 2 * e);
        v.sink = fl.injured ? 0 : Math.max(0, Math.min(1, (fl.t - F.corpseTime) / F.sinkTime));
      } else { v.lie = 0; v.sink = 0; }
      this.update(v, {
        custom: wat?.custom ?? hunt,
        male: u.sex !== 'f', jigeOwner: worker && u.sex !== 'f' && !hb?.ferry,
        res: u.carry?.res, amt: u.carry?.amt ?? 0, act: u.act,
        work, workT: u.state === 'work' ? u.timer : 0, clipT, bend, fid, sitY, rest: restK, push: this.pushOf?.(u.id) ?? 0, camDist: dist,
        moving, running, time: this.t + u.id * 0.37,
        far, pileFront: u.role === 'gather' && u.state === 'load', recompute: false,
      }, dt, posing, oh);
      if (malletOn && (v.inHand ?? !!u.hold)) v.tool = 'handMallet';
      if (gDraw) v.tool = (v.inHand ?? !!u.hold) ? gHand : gBack;
      if (this.jumpCheck && posing && u.role === 'build') this.checkJump(v, u);
    }
    for (const id of this.vis.keys()) if (!seen.has(id)) this.vis.delete(id);

    this.poseShowcase(dt);
    this.renderer.dustDt = dt;
    this.renderer.update(this.views(), camera);
  }

  /**
   * 물 긷는 사람: 단계(sim WaterSystem)마다 자세와 그릇 자리. 단계 시각은 sim을 부드럽게 따라간다.
   * 멀면(WATER.detailDist) 줄·물줄기를 생략하고, 우물 안 두레박은 그리지 않는다 (시간만 흐른다).
   */
  private waterVis(v: Vis, w: WaterTrip, dist: number, moving: boolean, dt: number, site?: GalSite): { custom: NonNullable<CarryCtx['custom']>; view: WaterView | undefined } {
    if (v.wwAct !== w.phase || Math.abs((v.wwT ?? 0) - w.t) > 0.6) { v.wwAct = w.phase; v.wwT = w.t; }
    else { v.wwT = (v.wwT ?? 0) + dt; v.wwT += (w.t - v.wwT) * Math.min(1, dt * 2); }
    const t = Math.max(0, v.wwT ?? 0), dur = Math.max(0.05, w.dur), f = Math.min(1, t / dur);
    const jige = w.vessel === 'jige';
    const ph = w.phase;
    const detail = dist < WATER.detailDist;
    const cap = WATER.vessel[w.vessel].capacity;
    const drawn = w.total - w.draws;
    const well = site?.well ?? this.state.building(w.well);
    const W = WELL;
    const by = well?.baseY ?? v.y;
    const L = (x: number, z: number) => (well ? localToWorld(x, z, well.x, well.z, well.rot) : [v.x, v.z]) as [number, number];
    const spot = well && w.spot !== undefined && !site ? wellSpots()[w.spot] : undefined;
    const rest = site ? site.rest : spot ? (() => { const [x, z] = L(spot.sx, spot.sz); return { x, y: by + W.restStone.h, z, heading: v.heading }; })() : undefined;
    const pulley = well ? new THREE.Vector3(well.x, by + W.barY - 0.16, well.z) : undefined;
    const jar = site ? site.jar : this.jarOf(w.hh);
    const jarSide = jar ? (() => { const r = vesselRestOf(jar); return { ...r, y: this.terrain.heightAt(r.x, r.z) }; })() : undefined;
    const full = w.amt > 0.01;
    // 여자는 사람마다 이거나 손에 들고, 아이는 늘 손에 든다 (빈 양동이는 손에)
    const head = w.vessel === 'bucket' && headCarry(v.seed);
    const carry: Hold = jige ? 'yoke' : full && head ? 'head' : 'hand';
    const view: WaterView = {
      vessel: w.vessel, fill: Math.min(1, w.amt / cap), at: carry, blend: 1, tilt: 0,
      ttari: carry === 'head', slosh: 0, swing: 0, detail, time: this.t,
    };
    const bodyAt: 'yoke' | 'hand' = jige ? 'yoke' : 'hand';
    // 걸을 때 출렁임 (가까울 때만)
    if (moving && dist < WATER.sloshDist) { view.slosh = Math.sin(v.phase * 2 + 0.6) * (full ? 0.05 : 0); view.swing = Math.sin(v.phase) * 1.2; }
    let key: string = ph;
    let pose: (p: Pose) => void;
    const stride = strideOf(v.look);
    const walking = (p: Pose, hold: Hold, fl: boolean) => { if (moving) waterWalkPose(p, v.phase, stride, hold, fl); else { idlePose(p, this.t + v.seed); holdArms(p, hold, 0); } };
    switch (ph) {
      case 'toJar':
        // 빈 그릇은 아직 물통 옆에 있다 (WaterRenderer가 그린다)
        return { custom: { key: moving ? 'walk' : 'idle', pose: (p) => walking(p, 'none', false) }, view: undefined };
      case 'take': case 'put':
        view.ground = jarSide;
        view.blend = ph === 'take' ? sm((f - 0.4) / 0.5) : 1 - sm((f - 0.1) / 0.5);
        view.at = bodyAt;
        view.fill = 0; view.ttari = false;
        pose = (p) => waterActPose(p, ph, f, t, dur, v.seed, jige, head);
        break;
      case 'toWell': case 'toSpot': case 'toHome':
        pose = (p) => walking(p, carry, full);
        key = (moving ? 'walk' : 'idle') + carry;
        break;
      case 'queue':
        // 앞사람이 끝나면 한 칸씩 걸어서 당긴다
        if (moving) { pose = (p) => walking(p, carry, full); key = 'walk' + carry; }
        else pose = (p) => queuePose(p, this.t + v.seed * 0.01, v.seed, carry);
        break;
      case 'set':
        view.ground = rest;
        view.blend = 1 - sm((f - 0.2) / 0.6);
        view.at = bodyAt;
        pose = (p) => waterActPose(p, ph, f, t, dur, v.seed, jige, head);
        break;
      case 'throw': case 'lower': case 'pull': case 'pour': case 'hang': {
        view.ground = rest; view.blend = 0; view.at = bodyAt; view.ttari = false;
        view.fill = Math.min(1, (drawn + (ph === 'pour' ? sm((f - 0.25) / 0.65) : 0)) / w.total);
        view.pulley = pulley;
        const rimY = by + W.height + W.rimThick;
        if (ph === 'throw') {
          if (f < 0.75) view.bucket = { tilt: 0, fill: 0 };
          else if (detail && well) view.wellBucket = new THREE.Vector3(well.x, rimY - sm((f - 0.75) / 0.25) * 0.35, well.z);
        } else if (ph === 'lower') {
          if (detail && well) { view.wellBucket = new THREE.Vector3(well.x, mix(rimY - 0.35, by + W.waterY - 0.05, Math.min(1, f / 0.85)), well.z); if (f > 0.85) view.splash = (f - 0.85) / 0.15; }
        } else if (ph === 'pull') {
          if (detail && well) { view.wellBucket = new THREE.Vector3(well.x, mix(by + W.waterY - 0.08, rimY + 0.05, pullProgress(f, dur)), well.z); view.drip = true; }
        } else if (ph === 'pour') {
          const tl = f < 0.2 ? sm(f / 0.2) * 0.7 : f < 0.85 ? 0.7 + sm((f - 0.2) / 0.3) * 1.1 : (1 - sm((f - 0.85) / 0.15)) * 1.8;
          view.bucket = { tilt: tl, fill: 1 - sm((f - 0.25) / 0.6) };
          if (rest && detail) view.stream = new THREE.Vector3(rest.x, rest.y + WATER.vessel[w.vessel].h - 0.02, rest.z);
        } else if (ph === 'hang' && f < 0.6) view.bucket = { tilt: 0, fill: 0 };
        if (!view.bucket) view.pulley = view.wellBucket ? pulley : undefined;
        pose = (p) => waterActPose(p, ph, f, t, dur, v.seed, jige, head);
        // 멀리서는 두레박 연출 없이 우물가에 서 있기만 한다
        if (!detail && ph !== 'pour') { pose = (p) => { idlePose(p, this.t + v.seed); p.torsoPitch = 0.25; p.shoulderL = p.shoulderR = 0.8; p.elbowL = p.elbowR = 0.9; }; key = 'farDraw'; view.wellBucket = undefined; }
        break;
      }
      case 'lift':
        view.ground = rest;
        view.blend = sm((f - 0.3) / 0.6);
        view.at = jige ? 'yoke' : head ? 'head' : 'hand';
        view.ttari = head && f > 0.12;
        view.fill = 1;
        pose = (p) => waterActPose(p, ph, f, t, dur, v.seed, jige, head);
        break;
      case 'jar': {
        view.ground = jarSide;
        view.ttari = head && f < 0.3;
        const pourF = sm((f - 0.35) / 0.55);
        view.fill = 1 - pourF;
        if (jige) { view.at = 'yoke'; view.blend = 1 - sm(f / 0.3) * 0.65; view.tilt = sm((f - 0.3) / 0.2) * 0.9 * (1 - sm((f - 0.92) / 0.08)); }
        else {
          view.at = f < 0.3 ? (head ? 'head' : 'hand') : 'hands';
          view.tilt = sm((f - 0.3) / 0.25) * 1.25 * (1 - sm((f - 0.92) / 0.08));
        }
        if (jar && detail && view.tilt > 0.5 && view.fill > 0.02) view.stream = new THREE.Vector3(jar.x, this.terrain.heightAt(jar.x, jar.z) + 0.72, jar.z);
        pose = (p) => waterActPose(p, ph, f, t, dur, v.seed, jige, head);
        break;
      }
      default:
        pose = (p) => idlePose(p, this.t);
    }
    return { custom: { key, pose }, view };
  }

  /** 망치질 대상 월드 → 사람 로컬 (발 원점, 정면 +Z, 사람 크기 1 기준) */
  private hitLocal(v: Vis, h: NonNullable<UnitStateData['hit']>, scale: number): HitLocal {
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    const L = (x: number, y: number, z: number): [number, number, number] => {
      const dx = x - v.x, dz = z - v.z;
      return [(dx * c - dz * s) / scale, (y - v.y) / scale, (dx * s + dz * c) / scale];
    };
    const [hx, hy, hz] = L(h.x, h.y, h.z), [px, py, pz] = L(h.px, h.py, h.pz);
    return { hx, hy, hz, px, py, pz, high: h.high };
  }

  /** 발 높이: 땅을 매 프레임 부드럽게 따라간다 (멀리 순간이동했거나 처음이면 바로) */
  private followY(v: Vis, dt: number, moved: number, u?: UnitStateData, cart?: number) {
    // 바닥 높이: 2cm 넘게 움직였을 때만 다시 (서 있는 사람은 그대로)
    let g: number;
    // 성벽 위·사다리: 정해진 높이를 그대로 따르고, 거기서 떨어지면 떨어지는 빠르기로
    const high = !!u && (!!u.wall || !!u.climb);
    if (high) {
      g = this.standY(u!, v.x, v.z, v.gy ?? 0);
      v.high = true; v.vy = 0; v.gy = undefined;
      if (!v.yInit || Math.abs(g - v.y) > 2.5) { v.y = g; v.yInit = true; return; }
      v.y += (g - v.y) * Math.min(1, dt * 14);
      return;
    }
    // 멀면 화면에서 티 나지 않는 만큼은 그대로
    const near = Math.max(0.02, Math.min(0.5, ((v.far ?? 0) * PEOPLE_LOD.follow) / this.px));
    if (v.gy !== undefined && Math.abs(v.x - v.gx!) < near && Math.abs(v.z - v.gz!) < near) g = v.gy;
    else {
      g = this.terrain.heightAt(v.x, v.z);
      if (u) g = this.standY(u, v.x, v.z, g); else if (cart !== undefined) g = this.cartY(cart, v.x, v.z, g);
      v.gx = v.x; v.gz = v.z; v.gy = g;
    }
    if (v.high && v.y > g + 0.25) {
      v.vy = (v.vy ?? 0) + 9.8 * dt;
      v.y = Math.max(g, v.y - v.vy * dt);
      return;
    }
    v.high = false;
    if (!v.yInit || Math.abs(g - v.y) > 2) { v.y = g; v.yInit = true; return; }
    const lim = Math.min(BLEND.maxVert, Math.max(BLEND.maxRise, dt > 0 ? moved / dt : 0)) * dt;
    const d = (g - v.y) * Math.min(1, dt * BLEND.follow);
    v.y += Math.max(-lim, Math.min(lim, d));
  }

  /** 디버그: 몸(골반) 높이가 한 프레임에 기준(60fps로 환산)보다 많이 바뀌면 경고. 자세를 새로 셈한 장에만 불러, 여러 장마다 셈하는 먼 사람은 그 사이 시간으로 나눈다 */
  private checkJump(v: Vis, u: UnitStateData) {
    const root = v.y + v.pose.pelvisY * (v.look.scale ?? 1);
    const dt = this.t - v.jT;
    if (v.jRoot !== undefined && dt > 0) {
      const d = Math.abs(root - v.jRoot);
      if (d > JUMP_CHECK.maxPerFrame * Math.max(1, dt * 60)) {
        this.jumps++;
        if (this.jumps <= 30) console.warn(`[점프] #${u.id} ${u.state}:${u.action ?? ''} Δ${(d * 100).toFixed(1)}cm (${(dt * 1000).toFixed(0)}ms)`);
      }
    }
    v.jRoot = root;
    v.jT = this.t;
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
    const ride = this.ridingOf(id), moved = ride !== null ? 0 : Math.hypot(b.x - ox, b.z - oz);
    b.dist += moved;
    const moving = dt > 0 && moved / dt > 0.15;
    if (moving || ride !== null) {
      let d = (ride ?? Math.atan2(b.x - ox, b.z - oz)) - v.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      // 배속이 빠르거나 화면이 느려도 간 거리만큼은 돌아선다 (소가 다리 밖으로 나가 보이지 않게)
      v.heading += d * Math.min(1, Math.max(dt * 4, moved * 2.4));
    }
    const s = Math.sin(v.heading), c = Math.cos(v.heading);
    const O = DRIVER_OFFSET;
    v.x = b.x + s * O.fwd + c * O.left;
    v.z = b.z + c * O.fwd - s * O.left;
    this.followY(v, dt, moved, undefined, id);
    if (moving) v.phase += (moved / (CYCLE_WALK * (v.look.scale ?? 1))) * Math.PI * 2;
    const dist = Math.hypot(v.x - cam.x, v.z - cam.z);
    const posing = this.frameNo - v.posedAt >= this.every(dist);
    v.far = dist;
    if (posing) { v.posedAt = this.frameNo; v.fresh = true; }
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

    // 기본 자세 — 출처가 바뀌면 직전 화면 자세를 잡아 두고 섞어 넘어간다
    if (posing) {
      const src = c.custom ? 'c:' + c.custom.key : c.act ? 'act' : c.fid ? `f:${c.fid.posture}:${c.fid.piece}` : c.sitY !== undefined ? 'sit' : c.rest ? 'r:' + c.rest : c.work ? 'w:' + c.work : c.running ? 'run' : c.moving ? 'walk' : 'idle';
      if (src !== v.src) {
        const postureChange = v.src.split(':')[1] !== src.split(':')[1] || src === 'sit' || v.src === 'sit' || src.startsWith('r:') || v.src.startsWith('r:');
        if (v.src) { copyPose(v.pose, v.from); v.fadeAt = this.t; v.fadeDur = postureChange ? BLEND.posture : BLEND.normal; }
        v.src = src;
      }
      v.inHand = undefined;
      if (c.custom) c.custom.pose(v.pose);
      else if (c.fid) {
        const r = fidgetPose(v.pose, c.fid);
        v.inHand = r.inHand;
        if (c.fid.hit && c.fid.piece === 'tap') this.ikMiss = Math.max(this.ikMiss, r.miss * (v.look.scale ?? 1));
        // 두드릴 때마다 먼지 (가까울 때만)
        const hk = c.fid.piece + c.fid.pdur;
        if (hk !== v.hitKey) { v.hitKey = hk; v.hits = 0; }
        if (r.hits > v.hits) {
          v.hits = r.hits;
          if (c.fid.piece === 'tap' && c.camDist !== undefined && c.camDist < DUST.farDist) {
            // 타격 지점에서 (사람 로컬 → 월드)
            const sc = v.look.scale ?? 1, h = c.fid.hit;
            const [lx, ly, lz] = h ? [h.hx, h.hy, h.hz] : [0, 1, 0.5];
            const cs = Math.cos(v.heading), sn = Math.sin(v.heading);
            this.renderer.dust.burst(v.x + (lx * cs + lz * sn) * sc, v.y + ly * sc, v.z + (-lx * sn + lz * cs) * sc);
          }
        }
      } else if (c.sitY !== undefined) sitPose(v.pose, c.time, v.seed, c.sitY);
      else if (c.rest === 'lean') leanPose(v.pose, c.time * REST.idleNoise, v.seed);
      else if (c.rest) floorSitPose(v.pose, c.time * REST.idleNoise, v.seed, c.rest);
      else if (c.work) {
        Object.assign(v.pose, REST_POSE);
        sampleLoop(CLIPS[c.work] ?? WORK_CLIPS.hammer, c.clipT ?? c.time, v.pose);
        if (c.bend) { v.pose.torsoPitch += c.bend; v.pose.kneeL += c.bend * 0.6; v.pose.kneeR += c.bend * 0.6; v.pose.hipL += c.bend * 0.5; v.pose.hipR += c.bend * 0.5; }
      }
      else if (c.running) runPose(v.pose, v.phase);
      else if (c.moving) walkPose(v.pose, v.phase, strideOf(v.look));
      else idlePose(v.pose, c.time);
      if (c.push) applyPush(v.pose, c.push);
    }
    if (!style || v.look.ageGroup === 'child') { v.carry = undefined; this.fade(v, posing); return; }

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
      if (style !== 'jige') { v.carry = undefined; this.fade(v, posing); return; }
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
    this.fade(v, posing);
  }

  /** 크로스페이드 적용 (부드러운 곡선) */
  private fade(v: Vis, posing: boolean) {
    if (!posing || !v.fadeDur) return;
    const f = (this.t - v.fadeAt) / v.fadeDur;
    if (f >= 1) { v.fadeDur = 0; return; }
    // 무기 자세가 없던 자세에서 넘어오면 무기는 새 자리에서 시작 (발밑에서 날아오지 않게)
    if (v.from.wX === 0 && v.from.wY === 0 && v.from.wZ === 0) for (const k of WEAPON_KEYS) v.from[k] = v.pose[k];
    lerpPose(v.from, v.pose, sm(f), v.pose);
  }

  /** 짐 틀 받침 자리(지게는 오른쪽 옆, 그릇은 앞)와 더미 자리 */
  private spots(v: Vis, style: CarryStyle, pileFront: boolean) {
    const s = Math.sin(v.heading), co = Math.cos(v.heading);
    const fwd = [s, co], left = [co, -s];
    const at = (f: number, l: number): Spot => {
      const x = v.x + fwd[0] * f + left[0] * l, z = v.z + fwd[1] * f + left[1] * l;
      return { x, z, y: this.terrain.heightAt(x, z), heading: v.heading };
    };
    v.prop = style === 'jige' ? at(0.05, -0.68) : at(0.5, 0);
    v.pile = pileFront ? at(0.5, 0.1) : style === 'jige' ? at(0.18, 0.45) : at(0.28, 0.42);
  }

  /** 갤러리 물 긷기: 앞 1.5m에 우물이 있다고 치고 (받침돌 오른쪽 · 물통 왼쪽 앞) */
  private showWater(v: Vis, s: Showcase, m: string, i: number, dt: number, oh: number) {
    const child = /child/.test(v.look.id), male = v.look.sex !== 'f';
    const vessel = vesselOf(child ? 'child' : 'adult', male ? 'm' : 'f');
    const cap = WATER.vessel[vessel].capacity;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = fz, rz = -fx;
    const gy = this.terrain.heightAt(s.x, s.z);
    const site: GalSite = {
      well: { x: s.x + fx * 1.5, z: s.z + fz * 1.5, rot: 0, baseY: gy },
      rest: { x: s.x - rx * 0.5 + fx * 0.15, y: gy, z: s.z - rz * 0.5 + fz * 0.15, heading: v.heading },
      jar: { x: s.x + rx * 0.7 + fx * 0.75, z: s.z + rz * 0.7 + fz * 0.75, ax: s.x, az: s.z, house: -1 },
    };
    let phase: WaterPhase = 'toWell', t = 0, dur = 1, amt = 0, draws = 2;
    const total = 2;
    if (m === 'waterFull') { phase = 'toHome'; amt = cap; draws = 0; }
    else if (m === 'waterQueue') { phase = 'queue'; amt = 0; }
    else if (m === 'waterDraw') {
      let k = (this.t + i * 0.9) % GAL_WATER_LEN, pulls = 0;
      for (const [ph, d] of GAL_WATER) {
        if (k < d) { phase = ph; t = k; dur = d; break; }
        k -= d;
        if (ph === 'pour') pulls++;
      }
      draws = total - pulls;
      const before = ['take', 'toWell', 'set'].includes(phase) || (phase === 'throw' && pulls === 0);
      amt = phase === 'jar' || phase === 'put' || phase === 'toHome' || phase === 'lift' || phase === 'hang' ? cap : before ? 0 : cap * (pulls / total);
      if (phase === 'put' || phase === 'take') amt = 0;
    }
    const moving = phase === 'toWell' || phase === 'toHome';
    const speed = 1.4 * (phase === 'toHome' ? WATER.vessel[vessel].speed : 1);
    if (moving) v.phase += (dt * speed / (CYCLE_WALK * (v.look.scale ?? 1))) * Math.PI * 2;
    const w: WaterTrip = { well: -1, hh: -1, vessel, phase, t, dur, spot: 0, amt, draws, total, bucket: 0 };
    const wat = this.waterVis(v, w, 10, moving, dt, site);
    v.water = wat.view;
    v.tool = undefined;
    // 갤러리는 물통이 없으니 양동이·물지게만 — 물통 자리는 빈 그릇 대신 그 자리에 둔다
    this.update(v, {
      custom: wat.custom, male, jigeOwner: false, camDist: 10, moving, running: false, time: this.t + i * 0.37,
      far: false, pileFront: false, recompute: true,
    } as CarryCtx, dt, true, oh);
    v.carry = undefined;
  }

  /** 견본을 처음부터 (화면 비교 시험: 시계를 되돌려 늘 같은 자세가 나오게) */
  restart() { this.t = 0; this.shows = []; }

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
      v.yInit = true;
      const scale = v.look.scale ?? 1;
      const [mk, mp] = m.split(':');
      // 주섬주섬·뚝딱: 조각을 차례로 돌려 본다 (6초마다 다음 조각)
      const fpieces = mk === 'tap' ? ['tap', 'tap', 'pause', 'tilt', 'tap', 'look'] : ['fiddle', 'pause', 'tilt', 'fiddle', 'look', 'turn'];
      const cyc = (this.t + i * 1.7) / 4;
      const fid: FidgetIn | undefined = mk === 'fidget' || mk === 'tap' ? {
        posture: mp as Posture, piece: fpieces[Math.floor(cyc) % fpieces.length], pt: (cyc % 1) * 4, pdur: 4,
        time: this.t + v.seed * 0.001, seed: v.seed, pseed: v.seed * 31 + Math.floor(cyc), far: false, mallet: mk === 'tap',
        // 갤러리: 앞 0.42m에 면이 있다고 치고 (가슴 높이 / 머리 위)
        hit: mk === 'tap' ? (mp === 'reach'
          ? { hx: -0.05, hy: 1.55, hz: 0.38, px: 0.12, py: 1.32, pz: 0.38, high: true }
          : { hx: -0.06, hy: 1.08, hz: 0.47, px: 0.13, py: 0.88, pz: 0.47, high: false }) : undefined,
      } : undefined;
      if (m.startsWith('water')) { this.showWater(v, s, m, i, dt, oh); return; }
      const work = m in CLIPS ? m : fid ? 'fidget' : undefined;
      const walking = m === 'walk' || m === 'run' || m.startsWith('carry');
      const speed = m === 'run' ? 3.4 : 1.4;
      if (walking) v.phase += (dt * speed / ((m === 'run' ? CYCLE_RUN : CYCLE_WALK) * scale)) * Math.PI * 2;
      v.tool = fid ? (fid.mallet ? 'handMallet' : undefined) : work ? MOTION_TOOL[work] : undefined;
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
        act, work, workT: 1, fid, sitY: m === 'sit' ? 0.45 / scale + 0.08 - BODY.PELVIS_H : undefined, rest: m.startsWith('rest:') ? m.slice(5) as 'cross' | 'wall' | 'lean' : undefined, camDist: 10, moving: walking, running: m === 'run', time: this.t + i * 0.37,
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
