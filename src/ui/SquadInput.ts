import * as THREE from 'three';
import type { GameState } from '../core/GameState';
import type { CameraController } from '../render/CameraController';
import type { FactionController } from '../systems/FactionController';
import type { MilitarySystem } from '../systems/MilitarySystem';
import { unitDef } from '../data/units';
import { passthrough, setShown } from './visibility';

/**
 * 부대 조작 (이전 프로젝트 DeGGeOp 방식을 옮김 — docs/PORTING_NOTES):
 * - 부대 위 깃발: 병종 아이콘 · 인원 · 사기 막대 · 체력 막대. 깃발 클릭 = 고르기 (Shift = 더하기)
 * - 왼쪽 끌기 = 상자 고르기 (Shift = 더하기) · Ctrl+A = 모두
 * - 고른 부대: 오른쪽 클릭 = 이동 (진형 유지, 가는 쪽을 본다) · 오른쪽 끌기 = 그은 선이 앞줄 (폭·방향)
 * - 명령은 모두 FactionController (recruit · moveSquad · setFormation …) — AI도 같은 길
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

  constructor(root: HTMLElement, private state: GameState, private mil: MilitarySystem, private faction: FactionController,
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
    root.appendChild(this.bar);
    this.bar.addEventListener('pointerdown', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-sq]')?.dataset.sq;
      if (!a) return;
      e.stopPropagation();
      for (const id of this.selected) {
        if (a === 'line' || a === 'square') this.faction.setFormation(id, a);
        if (a === 'hold') this.faction.holdSquad(id);
        if (a === 'home') this.faction.returnSquad(id);
      }
      if (a === 'clear') this.selected.clear();
    });
    this.layer.addEventListener('pointerdown', (e) => {
      const f = (e.target as HTMLElement).closest<HTMLElement>('[data-squad]');
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      const id = Number(f.dataset.squad);
      if (!e.shiftKey) this.selected.clear();
      if (e.shiftKey && this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
    });
    this.paths = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffe08a, depthTest: false, transparent: true }));
    this.paths.renderOrder = 7;
    this.paths.frustumCulled = false;
    scene.add(this.paths);
  }

  get active() { return this.selected.size > 0; }
  /** 끌기 중인가 (상자 고르기 / 오른쪽 끌기 지시) */
  get dragging() { return !!this.boxFrom || !!this.rFrom; }

  /** 입력 모드 초기화: 고르기·끌기를 모두 푼다 */
  cancel() {
    this.selected.clear();
    this.boxFrom = null; this.rFrom = null;
    this.box.style.display = 'none';
  }

  private screen(x: number, y: number, z: number): [number, number, boolean] {
    this.v.set(x, y, z).project(this.cam.camera);
    return [(this.v.x * 0.5 + 0.5) * window.innerWidth, (-this.v.y * 0.5 + 0.5) * window.innerHeight, this.v.z < 1];
  }

  selectAll() { for (const s of this.state.squads) this.selected.add(s.id); }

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
      for (const id of s.members) {
        const u = this.state.units.find((q) => q.id === id);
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
  rightUp(x: number, y: number): boolean {
    const r = this.rFrom;
    this.rFrom = null;
    if (!r) return false;
    const g = this.cam.pickGround(x, y);
    const ids = [...this.selected].filter((id) => this.state.squads.some((s) => s.id === id));
    if (!ids.length) return true;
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

  update() {
    const seen = new Set<number>();
    for (const s of this.state.squads) {
      seen.add(s.id);
      let f = this.flags.get(s.id);
      if (!f) { f = document.createElement('div'); f.dataset.squad = String(s.id); this.layer.appendChild(f); this.flags.set(s.id, f); }
      const c = this.mil.centroid(s);
      const [x, y, vis] = this.screen(c[0], this.heightAt(c[0], c[1]) + 4.2, c[1]);
      f.style.display = vis ? 'block' : 'none';
      f.style.transform = `translate(${x}px, ${y}px)`;
      f.className = `squad-flag${this.selected.has(s.id) ? ' on' : ''}`;
      let mor = 0, hp = 0;
      const max = Math.max(1, this.mil.stat(s.unit, 'morale')), hmax = Math.max(1, this.mil.stat(s.unit, 'hp'));
      for (const id of s.members) { const u = this.state.units.find((q) => q.id === id); mor += (u?.soldier?.morale ?? 0) / max; hp += (u?.soldier?.hp ?? 0) / hmax; }
      const n = Math.max(1, s.members.length);
      const html = `<span class="sf-ic">${unitDef(s.unit).icon}</span><b>${s.members.length}</b><span class="sf-bars"><i class="m" style="width:${(mor / n) * 100}%"></i><i class="h" style="width:${(hp / n) * 100}%"></i></span>`;
      if (f.innerHTML !== html) f.innerHTML = html;
    }
    for (const [id, f] of this.flags) if (!seen.has(id)) { f.remove(); this.flags.delete(id); this.selected.delete(id); }
    // 고른 부대 명령 줄
    setShown(this.bar, this.selected.size > 0);
    if (this.selected.size) {
      const ss = this.state.squads.filter((s) => this.selected.has(s.id));
      const html = `<b>부대 ${ss.length}개 · ${ss.reduce((a, s) => a + s.members.length, 0)}명</b>
        <button class="btn${ss.every((s) => s.formation === 'line') ? ' on' : ''}" data-sq="line">가로 대열</button>
        <button class="btn${ss.every((s) => s.formation === 'square') ? ' on' : ''}" data-sq="square">사각 대열</button>
        <button class="btn" data-sq="hold">제자리</button><button class="btn" data-sq="home">연무장으로</button><button class="btn" data-sq="clear">고르기 풀기</button>
        <span class="muted">오른쪽 클릭: 이동 · 오른쪽 끌기: 앞줄 폭·방향 · Ctrl+A: 모두</span>`;
      if (this.bar.innerHTML !== html) this.bar.innerHTML = html;
    }
    // 디버그: 이동 경로 (부대원 → 진형 자리)
    this.paths.visible = this.showPaths;
    if (this.showPaths) {
      const pts: number[] = [];
      for (const s of this.state.squads) {
        const sl = this.mil.slots(s);
        s.members.forEach((id, i) => {
          const u = this.state.units.find((q) => q.id === id);
          if (!u || !sl[i]) return;
          pts.push(u.x, this.heightAt(u.x, u.z) + 0.3, u.z, sl[i][0], this.heightAt(sl[i][0], sl[i][1]) + 0.3, sl[i][1]);
        });
      }
      this.paths.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    }
  }
}
