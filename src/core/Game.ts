import { FRAME } from '../data/frame';
import { EventBus } from './EventBus';
import { frameLog } from './FrameLog';

/** 시뮬레이션 시스템 공통 인터페이스. 로직은 고정 틱으로만 돈다. */
export interface System {
  readonly name: string;
  update(dt: number): void;
}

/** 렌더 쪽 업데이트(카메라, 애니메이션 등). 매 프레임, 실제 경과 시간으로 돈다. */
export interface FrameUpdatable {
  frame(dt: number, alpha: number): void;
}

/**
 * 게임 루프.
 * - 시뮬레이션: 고정 틱(기본 10Hz) × 게임 속도 배율
 * - 렌더: requestAnimationFrame, 틱 사이 보간값(alpha) 전달
 */
export class Game {
  readonly bus = new EventBus();
  readonly tickRate = 10;
  /** 0 = 일시정지, 1·4·8 = 배속 (틱 길이는 그대로, 틱 수만 는다 → 몇 배속이든 같은 결과) */
  speed = 1;
  tick = 0;
  /** 실제로 흐른 배속 (못 따라가면 speed보다 작다) */
  pace = 1;
  private paceTicks = 0;
  private paceT = 0;
  /** 놀이가 흐를 때 틱마다 한 번: 짐승·팔도처럼 시스템 밖에 있는 셈 (화면 없이 앞으로 돌리는 advance에서는 부르지 않는다) */
  onLive: (dt: number) => void = () => {};

  /** 프레임 나눠 재기 (성능 시험 때만) */
  prof?: { sim: number; frame: number; draw: number };

  /** 지금 틱을 셈하는 중 (AI·규칙이 내린 명령과 사람이 내린 명령을 가른다) */
  stepping = false;
  private systems: System[] = [];
  private frameUpdaters: FrameUpdatable[] = [];
  private acc = 0;
  private last = 0;
  private running = false;

  addSystem(s: System) { this.systems.push(s); }
  /** 시스템·프레임 갱신이 실패했을 때 (main: 화면 경고). 한 시스템이 실패해도 다른 시스템·입력은 계속 돈다 */
  onError: (name: string, err: unknown) => void = (n, e) => console.error(n, e);
  addFrameUpdater(f: FrameUpdatable) { this.frameUpdaters.push(f); }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  private stepOnce(step: number) {
    this.stepping = true;
    for (const s of this.systems) { try { s.update(step); } catch (e) { this.onError(s.name, e); } frameLog.mark(s.name); }
    this.tick++; frameLog.tick();
    this.bus.emit('game:tick', { dt: step, tick: this.tick });
    frameLog.mark('tick');
    this.stepping = false;
  }
  /** 놀이의 한 틱 */
  liveStep() { const step = 1 / this.tickRate; this.stepOnce(step); try { this.onLive(step); } catch (e) { this.onError('놀이 틱', e); } }
  /** 화면 갱신 한 장 (시험용: 시간을 정해 준다) */
  drawFrame(dt: number) { for (const f of this.frameUpdaters) { try { f.frame(dt, 0); } catch (e) { this.onError('화면 갱신', e); } } }
  /** 화면 없이 셈만 앞으로 (시험용): sec초어치 틱 */
  advance(sec: number) { for (let n = Math.round(sec * this.tickRate); n > 0; n--) this.stepOnce(1 / this.tickRate); }

  /** 화면만 한 장 (시간은 흐르지 않는다) */
  drawOnce() { for (const f of this.frameUpdaters) { try { f.frame(0, 0); } catch (e) { this.onError('화면 갱신', e); } } }

  private loop = (now: number) => {
    if (!this.running) return;
    // 탭 전환 등으로 생긴 큰 공백은 잘라낸다
    frameLog.begin(now - this.last);
    const frameDt = Math.min((now - this.last) / 1000, 0.25);
    this.last = now;

    const step = 1 / this.tickRate;
    this.acc += frameDt * this.speed;
    let left = FRAME.maxTicks;
    const t0 = this.prof ? performance.now() : 0;
    while (this.acc >= step && left-- > 0) { this.liveStep(); this.acc -= step; this.paceTicks++; }
    this.measurePace(now);
    // 못 따라잡은 셈은 버린다 (쌓아 두면 다음 장이 더 길어진다)
    if (this.acc >= step) this.acc %= step;
    const alpha = this.acc / step;
    const t1 = this.prof ? performance.now() : 0;
    for (const f of this.frameUpdaters) { try { f.frame(frameDt, alpha); } catch (e) { this.onError('화면 갱신', e); } }
    if (this.prof) { const t2 = performance.now(); this.prof.sim += t1 - t0; this.prof.frame += t2 - t1; }
    requestAnimationFrame(this.loop);
  };

  /** 실제 배속: 정해진 시간마다 돈 틱 수로 */
  private paceAt = -1;
  private measurePace(now: number) {
    if (this.paceAt !== this.speed) { this.paceAt = this.speed; this.pace = this.speed; this.paceT = now; this.paceTicks = 0; return; }
    const sec = (now - this.paceT) / 1000;
    if (sec < FRAME.paceSec) return;
    this.pace = Math.min(this.speed, this.paceTicks / this.tickRate / sec); this.paceT = now; this.paceTicks = 0;
  }
}
