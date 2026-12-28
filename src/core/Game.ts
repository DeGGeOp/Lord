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
  /** 0 = 일시정지, 1/2/3 = 배속 */
  speed = 1;
  tick = 0;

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
    while (this.acc >= step && left-- > 0) { this.stepOnce(step); this.acc -= step; }
    // 못 따라잡은 셈은 버린다 (쌓아 두면 다음 장이 더 길어진다)
    if (this.acc >= step) this.acc %= step;
    const alpha = this.acc / step;
    const t1 = this.prof ? performance.now() : 0;
    for (const f of this.frameUpdaters) { try { f.frame(frameDt, alpha); } catch (e) { this.onError('화면 갱신', e); } }
    if (this.prof) { const t2 = performance.now(); this.prof.sim += t1 - t0; this.prof.frame += t2 - t1; }
    requestAnimationFrame(this.loop);
  };
}
