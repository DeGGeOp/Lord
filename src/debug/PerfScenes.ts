import type * as THREE from 'three';
import type { Game } from '../core/Game';
import type { GameState } from '../core/GameState';
import { PERF, type PerfSceneId } from '../data/perfScenes';
import type { BuildingState } from '../entities/Building';

/** 성능 시험 장면과 재기 (?perf=1 로 열 때만 읽는다 — main이 필요한 것만 건넨다) */
export interface PerfHost {
  game: Game; state: GameState; renderer: THREE.WebGLRenderer;
  /** 자리를 찾아 다 지은 건물을 놓는다 (못 놓으면 없음) */
  place(defId: string, x: number, z: number, seed: number): BuildingState | null | undefined;
  /** 곧은 길 한 토막 (못 놓으면 거짓) */
  road(ax: number, az: number, bx: number, bz: number): boolean;
  /** 집에 가구를 들인다 */
  settle(b: BuildingState): void;
  /** 일꾼을 채운다 */
  staff(b: BuildingState): void;
  /** 석축 읍성을 세우고 att명이 치고 def명이 지킨다 */
  siege(att: number, def: number): string;
  /** 고을 안에 다리와 나루를 여럿 놓고 사람과 수레가 오가게 한다 */
  crossings(): string;
  view(x: number, z: number, distance: number): void;
  maxZoom: number;
  clear(): void;
}
export interface PerfResult { scene: string; fps: number; min: number; p95: number; sim: number; frame: number; draw: number; calls: number; tris: number; heap: number; geo: number; tex: number; units: number; buildings: number; soldiers: number }

export class PerfScenes {
  constructor(private h: PerfHost) {}

  build(id: PerfSceneId): string {
    const S = PERF.scenes[id], h = this.h;
    h.clear();
    let made = 0, seed = 1, note = '';
    const pop = () => h.state.units.filter((u) => u.household != null).length;
    if (S.siege) note = h.siege(S.siege.att, S.siege.def);
    if (S.cross) note = h.crossings();
    // 바둑판 길: 집 두 줄마다 하나
    const R = Math.ceil(Math.sqrt(S.buildings / 2) / 2) * PERF.road.step, L = PERF.road.piece;
    for (let z = -R; z <= R; z += PERF.road.step) for (let x = -R; x < R; x += L) h.road(x, z, x + L, z);
    for (const x of [-R, 0, R]) for (let z = -R; z < R; z += PERF.road.step) h.road(x, z, x, z + PERF.road.step);
    // 가운데에서 바깥으로 돌며 놓는다: 사람이 찰 때까지 집, 나머지는 일터
    const works = PERF.works; let w = 0;
    for (let r = 0; r <= PERF.spread && made < S.buildings; r += PERF.gap) {
      const n = Math.max(1, Math.floor((Math.PI * 2 * r) / PERF.gap));
      for (let k = 0; k < n && made < S.buildings; k++) {
        const a = (k / n) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
        const work = pop() >= S.people || (made % 5 === 4);
        const b = h.place(work ? works[w % works.length] : 'choga_house', x, z, seed++);
        if (!b) continue;
        made++;
        if (work) { w++; h.staff(b); } else h.settle(b);
      }
    }
    h.view(0, 0, S.view === 'max' ? h.maxZoom : S.view);
    return `${S.name}: 건물 ${made} 사람 ${pop()} ${note}`;
  }

  /** sec초 동안 화면을 그리며 잰다 */
  async measure(name: string, sec: number): Promise<PerfResult> {
    const { game, renderer, state } = this.h, times: number[] = [];
    const prof = (game.prof = { sim: 0, frame: 0, draw: 0 }), was = renderer.render;
    renderer.render = (...a) => { const t = performance.now(); was.apply(renderer, a); prof.draw += performance.now() - t; };
    let last = 0; const t0 = performance.now();
    await new Promise<void>((done) => {
      const f = (t: number) => { if (last) times.push(t - last); last = t; if (performance.now() - t0 < sec * 1000) requestAnimationFrame(f); else done(); };
      requestAnimationFrame(f);
    });
    renderer.render = was; game.prof = undefined;
    const n = Math.max(1, times.length), s = [...times].sort((a, b) => b - a), sum = times.reduce((a, b) => a + b, 0);
    const slow = s.slice(0, Math.max(1, Math.ceil(n * 0.01))), info = renderer.info;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      scene: name, fps: r1((n * 1000) / sum), min: r1(1000 / (slow.reduce((a, b) => a + b, 0) / slow.length)), p95: r1(s[Math.floor(n * 0.05)] ?? 0),
      sim: r1(prof.sim / n), frame: r1((prof.frame - prof.draw) / n), draw: r1(prof.draw / n),
      calls: info.render.calls, tris: info.render.triangles, heap: Math.round((mem?.usedJSHeapSize ?? 0) / 1e6), geo: info.memory.geometries, tex: info.memory.textures,
      units: state.units.length, buildings: state.buildings.length, soldiers: state.units.filter((u) => u.soldier).length,
    };
  }

  /** 장면 전부를 차례로 재서 화면에 표로 */
  async run(el: HTMLElement): Promise<PerfResult[]> {
    const out: PerfResult[] = [];
    const box = document.createElement('div'); box.className = 'panel perf-box'; el.append(box);
    const show = (t: string) => { box.innerHTML = `<h3>성능 재기</h3><p>${t}</p><table><tr><th>장면</th><th>평균 FPS</th><th>최소 FPS</th><th>셈</th><th>화면 준비</th><th>그리기</th><th>그리기 호출</th><th>삼각형</th><th>메모리</th></tr>${out.map((r) => `<tr><td>${r.scene}</td><td>${r.fps}</td><td>${r.min}</td><td>${r.sim}ms</td><td>${r.frame}ms</td><td>${r.draw}ms</td><td>${r.calls}</td><td>${r.tris.toLocaleString()}</td><td>${r.heap}MB</td></tr>`).join('')}</table>`; };
    for (const id of Object.keys(PERF.scenes) as PerfSceneId[]) {
      show(`${PERF.scenes[id].name} 장면을 세우는 중`);
      await new Promise((r) => setTimeout(r, 60));
      this.build(id); this.h.game.speed = 1;
      show(`${PERF.scenes[id].name} 재는 중`);
      await new Promise((r) => setTimeout(r, PERF.warmSec * 1000));
      out.push(await this.measure(PERF.scenes[id].name, PERF.measureSec));
    }
    show('다 쟀습니다. 이 표를 그대로 알려 주시면 됩니다.');
    return out;
  }
}
