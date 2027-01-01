import * as THREE from 'three';
import type { GameState } from '../core/GameState';
import type { CameraController } from '../render/CameraController';
import type { FactionController } from '../systems/FactionController';
import type { MilitarySystem } from '../systems/MilitarySystem';
import { unitDef } from '../data/units';
import type { SquadState } from '../entities/Squad';
import { passthrough, setShown } from './visibility';

/** 부대가 다리와 나루에서 하는 일 */
export type WarJob = 'cut' | 'burn' | 'lay' | 'seize';

/**
 * 부대 조작 (이전 프로젝트 DeGGeOp 방식을 옮김 — docs/PORTING_NOTES):
 * - 부대 위 깃발: 병종 아이콘 · 인원 · 사기 막대 · 체력 막대. 깃발 클릭 = 고르기 (Shift = 더하기)
 * - 왼쪽 끌기 = 상자 고르기 (Shift = 더하기) · Ctrl+A = 모두
 * - 고른 부대: 오른쪽 클릭 = 이동 (진형 유지, 가는 쪽을 본다) · 오른쪽 끌기 = 그은 선이 앞줄 (폭·방향)
 * - 적 부대(깃발이 세력 색) 위에서 오른쪽 클릭 = 그 부대 공격 · 건물 위 Ctrl+오른쪽 클릭 = 건물 공격 (적 건물은 그냥 오른쪽 클릭)
 * - 명령 줄: 진형 유지 · 추격 금지 켜고 끄기
 * - 명령은 모두 FactionController (recruit · moveSquad · attackSquad · setHold …) — AI도 같은 길
 * - 고를 수 있는 것은 자기 세력(mine) 부대뿐
 */
export class SquadInput {
  readonly selected = new Set<number>();
  private layer: HTMLDivElement;
  private flags = new Map<number, HTMLDivElement>();
  private box: HTMLDivElement;
  private bar: HTMLDivElement;
  private boxFrom: { x: number; y: number } | null = null;
  private rFrom: { x: number; y: number; gx: number; gz: number } | null = null;
  private v = new THREE.Vector3();
  /** 디버그: 부대원 → 진형 자리 선 */
  readonly paths: THREE.LineSegments;
  showPaths = false;
  /** 땅 위 건물 고르기 (main: BuildingRenderer.pick) */
  pickBuilding: (x: number, z: number) => number | null = () => null;
  /** 부대 사기 비율 · 교전 중 (systems/CombatSystem) */
  moraleOf: ((s: SquadState) => number) | null = null;
  engaged: (s: SquadState) => boolean = () => false;
  /** 내 세력 */
  mine = 'player';
  /** [출정] (팔도 — main이 잇는다) */
  onMarch?: (squads: number[]) => void;
  /** 다리와 나루 일 (systems/BridgeWar — main이 잇는다): 고른 부대가 지금 할 수 있는 일 · 땅을 가리키면 시키기 · 부대가 하는 일 글 */
  jobs: (squads: number[]) => { id: WarJob; text: string; tip: string }[] = () => [];
  onJob: (squads: number[], job: WarJob, gx: number, gz: number) => void = () => {};
  jobText: (s: SquadState) => string = () => '';
  /** 가리키기를 기다리는 일 */
  private armed: WarJob | null = null;

  constructor(root: HTMLElement, bars: HTMLElement, private state: GameState, private mil: MilitarySystem, private faction: FactionController,
    private cam: CameraController, private heightAt: (x: number, z: number) => number, scene: THREE.Scene) {
    this.layer = document.createElement('div');
    this.layer.className = 'squad-layer';
    passthrough(this.layer);
    root.appendChild(this.layer);
    this.box = document.createElement('div');
    this.box.className = 'squad-box';
    passthrough(this.box);
    this.box.style.display = 'none';
    root.appendChild(this.box);
    this.bar = document.createElement('div');
    this.bar.className = 'squad-bar hanji hidden';
    bars.appendChild(this.bar);
    this.bar.addEventListener('pointerdown', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-sq]')?.dataset.sq;
      if (!a) return;
      e.stopPropagation();
      for (const id of this.selected) {
        if (a === 'line' || a === 'square') this.faction.setFormation(id, a);
        if (a === 'hold') this.faction.holdSquad(id);
        if (a === 'home') this.faction.returnSquad(id);
        const s = this.state.squads.find((q) => q.id === id);
        if (a === 'keep' && s) this.faction.setHold(id, !this.allOn('hold'));
        if (a === 'nopursue' && s) this.faction.setNoPursuit(id, !this.allOn('noPursuit'));
      }
      if (a.startsWith('job:')) this.armed = this.armed === a.slice(4) ? null : (a.slice(4) as WarJob); else this.armed = null;
      if (a === 'clear') this.selected.clear();
      if (a === 'march') this.onMarch?.([...this.selected]);
    });
    this.layer.addEventListener('pointerdown', (e) => {
      const f = (e.target as HTMLElement).closest<HTMLElement>('[data-squad]');
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      const id = Number(f.dataset.squad);
      if (!this.own(id)) return;
      if (!e.shiftKey) this.selected.clear();
      if (e.shiftKey && this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
    });
    this.paths = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffe08a, depthTest: false, transparent: true }));
    this.paths.renderOrder = 7;
    this.paths.frustumCulled = false;
    scene.add(this.paths);
  }

  get active() { return this.selected.size > 0; }
  private own(id: number) { const s = this.state.squads.find((q) => q.id === id); return !!s && (s.faction ?? 'player') === this.mine; }
  /** 고른 부대가 모두 이 표시를 켰나 (명령 줄 단추를 누르면 모두 반대로) */
  private allOn(flag: 'hold' | 'noPursuit') { const ss = this.state.squads.filter((s) => this.selected.has(s.id)); return ss.length > 0 && ss.every((s) => !!s[flag]); }
  /** 화면 점 근처의 적 부대 (부대원 중 가장 가까운 사람이 px 안) */
  enemyAt(x: number, y: number, px = 28): number | null {
    let best: number | null = null, bd = px;
    for (const s of this.state.squads) {
      if ((s.faction ?? 'player') === this.mine) continue;
      for (const id of s.members) {
        const u = this.state.unit(id);
        if (!u || u.fallen) continue;
        const [sx, sy, vis] = this.screen(u.x, this.heightAt(u.x, u.z) + 1, u.z);
        const d = Math.hypot(sx - x, sy - y);
        if (vis && d < bd) { bd = d; best = s.id; }
      }
    }
    return best;
  }
  /** 끌기 중인가 (상자 고르기 / 오른쪽 끌기 지시) */
  get dragging() { return !!this.boxFrom || !!this.rFrom; }

  /** 입력 모드 초기화: 고르기·끌기를 모두 푼다 */
  cancel() {
    this.selected.clear(); this.armed = null;
    this.boxFrom = null; this.rFrom = null;
    this.box.style.display = 'none';
  }

  private screen(x: number, y: number, z: number): [number, number, boolean] {
    this.v.set(x, y, z).project(this.cam.camera);
    return [(this.v.x * 0.5 + 0.5) * window.innerWidth, (-this.v.y * 0.5 + 0.5) * window.innerHeight, this.v.z < 1];
  }

  selectAll() { for (const s of this.state.squads) if (this.own(s.id)) this.selected.add(s.id); }

  // ── 상자 고르기 (왼쪽) ──
  boxStart(x: number, y: number) { this.boxFrom = { x, y }; }
  boxMove(x: number, y: number) {
    const b = this.boxFrom;
    if (!b) return;
    if (Math.hypot(x - b.x, y - b.y) < 6) { this.box.style.display = 'none'; return; }
    Object.assign(this.box.style, { display: 'block', left: `${Math.min(x, b.x)}px`, top: `${Math.min(y, b.y)}px`, width: `${Math.abs(x - b.x)}px`, height: `${Math.abs(y - b.y)}px` });
  }
  /** 상자로 골랐으면 참 (건물 고르기를 건너뛴다) */
  boxEnd(x: number, y: number, shift: boolean): boolean {
    const b = this.boxFrom;
    this.boxFrom = null;
    this.box.style.display = 'none';
    if (!b || Math.hypot(x - b.x, y - b.y) < 6) return false;
    const x0 = Math.min(x, b.x), x1 = Math.max(x, b.x), y0 = Math.min(y, b.y), y1 = Math.max(y, b.y);
    if (!shift) this.selected.clear();
    for (const s of this.state.squads) {
      if (!this.own(s.id)) continue;
      for (const id of s.members) {
        const u = this.state.unit(id);
        if (!u) continue;
        const [sx, sy, vis] = this.screen(u.x, this.heightAt(u.x, u.z) + 1, u.z);
        if (vis && sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) { this.selected.add(s.id); break; }
      }
    }
    return true;
  }

  // ── 명령 (오른쪽) ──
  rightDown(x: number, y: number): boolean {
    if (!this.active) return false;
    const g = this.cam.pickGround(x, y);
    if (!g) return false;
    this.rFrom = { x, y, gx: g.x, gz: g.z };
    return true;
  }
  /** 이 화면 자리의 성벽 (main: fort) · 부대 세우기 */
  pickWall: (gx: number, gz: number, sx: number, sy: number) => { line: number; s: number } | null = () => null;
  onWall: (ids: number[], line: number, s: number) => void = () => {};
  /** 적의 공성 무기 태우러 가기 */
  pickEngine: (gx: number, gz: number) => number | null = () => null;
  onEngine: (ids: number[], engine: number) => void = () => {};
  rightUp(x: number, y: number, ctrl = false): boolean {
    const r = this.rFrom;
    this.rFrom = null;
    if (!r) return false;
    const g = this.cam.pickGround(x, y);
    const ids = [...this.selected].filter((id) => this.state.squads.some((s) => s.id === id));
    if (!ids.length) return true;
    if (this.armed) { const p = g ?? { x: r.gx, z: r.gz }; this.onJob(ids, this.armed, p.x, p.z); this.armed = null; return true; }
    // 성벽 위·뒤에 세우기 (우리 성벽을 오른쪽 클릭 — 끌면 그 길이만큼은 아니고 끈 가운데)
    const w = Math.hypot(x - r.x, y - r.y) <= 12 && g ? this.pickWall(g.x, g.z, x, y) : null;
    const en = Math.hypot(x - r.x, y - r.y) <= 12 && g ? this.pickEngine(g.x, g.z) : null;
    if (en != null) { this.onEngine(ids, en); return true; }
    if (w) { this.onWall(ids, w.line, w.s); return true; }
    // 공격: 적 부대 위 / 적 건물 위 (Ctrl이면 아무 건물이나)
    if (Math.hypot(x - r.x, y - r.y) <= 12) {
      const foe = this.enemyAt(x, y);
      if (foe != null) { for (const id of ids) this.faction.attackSquad(id, foe); return true; }
      const uid = g ? this.pickBuilding(g.x, g.z) : null;
      const b = uid != null ? this.state.building(uid) : undefined;
      if (b && (ctrl || (b.faction ?? 'player') !== this.mine)) { for (const id of ids) this.faction.attackBuilding(id, b.uid); return true; }
    }
    if (g && Math.hypot(x - r.x, y - r.y) > 12) {
      // 끌기: 시작점 → 끝점이 앞줄. 앞쪽은 그 선에 수직 — 부대가 지금 있는 쪽의 반대
      const dx = g.x - r.gx, dz = g.z - r.gz, L = Math.hypot(dx, dz) || 1;
      let fx = -dz / L, fz = dx / L;
      const c = this.mil.centroid(this.state.squads.find((s) => s.id === ids[0])!);
      const mx = (r.gx + g.x) / 2, mz = (r.gz + g.z) / 2;
      if ((c[0] - mx) * fx + (c[1] - mz) * fz > 0) { fx = -fx; fz = -fz; }
      // 여러 부대면 선을 나눠 나란히
      const n = ids.length;
      ids.forEach((id, i) => {
        const t0 = i / n, t1 = (i + 1) / n, tm = (t0 + t1) / 2;
        this.faction.moveSquad(id, r.gx + dx * tm, r.gz + dz * tm, fx, fz, L / n);
      });
    } else {
      // 클릭: 그 자리로 (부대가 여럿이면 옆으로 나란히)
      const p = g ?? { x: r.gx, z: r.gz };
      const n = ids.length;
      const s0 = this.state.squads.find((s) => s.id === ids[0])!;
      const c = this.mil.centroid(s0);
      let fx = p.x - c[0], fz = p.z - c[1];
      const L = Math.hypot(fx, fz) || 1; fx /= L; fz /= L;
      const rx = fz, rz = -fx;
      ids.forEach((id, i) => {
        const s = this.state.squads.find((q) => q.id === id)!;
        const off = (i - (n - 1) / 2) * (s.width + 3);
        this.faction.moveSquad(id, p.x + rx * off, p.z + rz * off, fx, fz);
      });
    }
    return true;
  }

  /** 깃발에 마지막으로 적은 것 (바뀔 때만 다시 적는다) */
  private wrote = new WeakMap<HTMLElement, { x: number; y: number; vis: boolean | null; cls: string; html: string; at: number }>();
  private barHtml = '';
  update() {
    const seen = new Set<number>(), now = performance.now();
    for (const s of this.state.squads) {
      seen.add(s.id);
      let f = this.flags.get(s.id);
      if (!f) { f = document.createElement('div'); f.dataset.squad = String(s.id); this.layer.appendChild(f); this.flags.set(s.id, f); }
      const c = this.mil.centroid(s);
      const [x, y, vis] = this.screen(c[0], this.heightAt(c[0], c[1]) + 4.2, c[1]);
      const w = (this.wrote.get(f) ?? this.wrote.set(f, { x: NaN, y: 0, vis: null, cls: '', html: '', at: 0 }).get(f))!;
      if (w.vis !== vis) { w.vis = vis; f.style.display = vis ? 'block' : 'none'; }
      if (!vis) continue;
      if (!(Math.abs(x - w.x) < 0.5 && Math.abs(y - w.y) < 0.5)) { w.x = x; w.y = y; f.style.transform = `translate(${x}px, ${y}px)`; }
      const foe = (s.faction ?? 'player') !== this.mine;
      const cls = `squad-flag${this.selected.has(s.id) ? ' on' : ''}${foe ? ' foe' : ''}${s.rout ? ' rout' : ''}${this.engaged(s) ? ' fight' : ''}`;
      const turned = cls !== w.cls;
      if (turned) { w.cls = cls; f.className = cls; }
      // 숫자·막대는 1초에 네 번 (모습이 바뀌면 바로)
      if (!turned && now - w.at < 250) continue;
      w.at = now;
      let mor = 0, hp = 0;
      const max = Math.max(1, this.mil.stat(s.unit, 'morale')), hmax = Math.max(1, this.mil.stat(s.unit, 'hp'));
      for (const id of s.members) { const u = this.state.unit(id); mor += (u?.soldier?.morale ?? 0) / max; hp += Math.max(0, u?.soldier?.hp ?? 0) / hmax; }
      const n = Math.max(1, s.members.length);
      const mr = this.moraleOf ? this.moraleOf(s) : mor / n;
      const job = this.jobText(s), tag = s.rout ? '<span class="sf-tag">패주</span>' : job ? `<span class="sf-tag">${job}</span>` : s.hold ? '<span class="sf-tag">유지</span>' : '';
      const html = `<span class="sf-ic">${unitDef(s.unit).icon}</span><b>${s.members.length}</b>${tag}<span class="sf-bars"><i class="m" style="width:${Math.min(1, mr) * 100}%"></i><i class="h" style="width:${(hp / n) * 100}%"></i></span>`;
      if (w.html !== html) { w.html = html; f.innerHTML = html; }
    }
    for (const [id, f] of this.flags) if (!seen.has(id)) { f.remove(); this.flags.delete(id); this.selected.delete(id); }
    // 고른 부대 명령 줄
    setShown(this.bar, this.selected.size > 0);
    if (!this.selected.size) this.armed = null;
    if (this.selected.size) {
      const ss = this.state.squads.filter((s) => this.selected.has(s.id));
      const jobs = this.jobs([...this.selected]), on = jobs.find((j) => j.id === this.armed);
      const html = `<b>부대 ${ss.length}개 · ${ss.reduce((a, s) => a + s.members.length, 0)}명</b>
        <button class="btn${ss.every((s) => s.formation === 'line') ? ' on' : ''}" data-sq="line">가로 대열</button>
        <button class="btn${ss.every((s) => s.formation === 'square') ? ' on' : ''}" data-sq="square">사각 대열</button>
        <button class="btn" data-sq="hold">제자리</button><button class="btn" data-sq="home">연무장으로</button>
        <button class="btn${ss.every((s) => s.hold) ? ' on' : ''}" data-sq="keep" title="자리 곁의 적만 치고 진형을 지킨다">진형 유지</button>
        <button class="btn${ss.every((s) => s.noPursuit) ? ' on' : ''}" data-sq="nopursue" title="달아나는 적을 쫓지 않는다">추격 금지</button>
        ${this.onMarch ? '<button class="btn" data-sq="march" title="길목으로 나가 땅 위 길로 다른 지역에 (군량을 챙긴다)">출정</button>' : ''}
        ${jobs.map((j) => `<button class="btn${j === on ? ' on' : ''}" data-sq="job:${j.id}" title="${j.tip}">${j.text}</button>`).join('')}
        <button class="btn" data-sq="clear">고르기 풀기</button>
        <span class="muted">${on ? `<b>${on.text}</b> — ${on.tip}` : `오른쪽 클릭: 이동 · 적 부대 위 오른쪽 클릭: 공격 · Ctrl+오른쪽 클릭: 건물 공격 · 오른쪽 끌기: 앞줄 폭·방향 · Ctrl+A: 모두`}</span>`;
      if (this.barHtml !== html) { this.barHtml = html; this.bar.innerHTML = html; }
    }
    // 디버그: 이동 경로 (부대원 → 진형 자리)
    this.paths.visible = this.showPaths;
    if (this.showPaths) {
      const pts: number[] = [];
      for (const s of this.state.squads) {
        const sl = this.mil.slots(s);
        s.members.forEach((id, i) => {
          const u = this.state.unit(id);
          if (!u || !sl[i]) return;
          pts.push(u.x, this.heightAt(u.x, u.z) + 0.3, u.z, sl[i][0], this.heightAt(sl[i][0], sl[i][1]) + 0.3, sl[i][1]);
        });
      }
      this.paths.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    }
  }
}
