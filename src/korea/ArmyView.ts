import * as THREE from 'three';
import { Registry } from '../core/Registry';
import type { Campaign } from '../campaign/Campaign';
import { headcount } from '../campaign/battle';
import { armyAt, marchAt, marchOf } from '../campaign/geo';
import type { Army } from '../campaign/types';
import { ARMY, FACTION_COLORS, MARCH, NEUTRAL_COLOR } from '../data/campaign';
import { KOREA } from '../data/koreaWorld';
import { region } from '../data/regions';
import { UNITS } from '../data/units';
import { idlePose, walkPose } from '../render/people/anim';
import { PeopleRenderer, pickColors, type PersonView } from '../render/people/PeopleRenderer';
import { createPose } from '../render/people/Pose';
import type { OpenWorld } from './OpenWorld';

interface Token { el: HTMLElement; men: PersonView[]; line?: THREE.Line; key: string; text: string }

/**
 * 땅 위를 걷는 부대: 가까이서는 길을 따라 줄지어 걷는 병사로, 멀리서는 세력 색 깃발로 보인다.
 * 자리는 campaign의 셈(길 · 진척)에서 바로 나온다. 다스리는 고을 안에 들면 main이 실제 병사로 바꾼다. 좌표는 내 고을 좌표.
 */
export class ArmyView {
  readonly group = new THREE.Group();
  readonly labels = document.createElement('div');
  readonly people = new PeopleRenderer();
  selected: number | null = null;
  private tokens = new Map<number, Token>();
  private v = new THREE.Vector3();
  private time = 0;
  constructor(private w: OpenWorld, private onPick: (army: number) => void) { this.labels.className = 'army-labels passthrough'; }

  /** day = 지금 게임 날 (셈은 한 시간마다라 그 사이를 이어 준다) */
  update(dt: number, cp: Campaign | null, day: number, cam: THREE.PerspectiveCamera, target: THREE.Vector3, distance: number, map: boolean) {
    this.time += dt;
    const show: PersonView[] = [], seen = new Set<number>(), { ox, oz } = this.w.home, V = MARCH.view;
    if (cp) for (const a of cp.visibleArmies()) {
      const more = Math.max(0, Math.min(0.1, day - cp.c.last)), sp = cp.armySpeed(a) * (a.goal === 'supply' ? ARMY.cartSpeed : 1), at = armyAt(a, more, sp, cp.c.last);
      if (!at) continue;
      seen.add(a.id);
      let t = this.tokens.get(a.id);
      if (!t) { t = { el: document.createElement('div'), men: [], key: '', text: '' }; t.el.className = 'army-flag'; t.el.addEventListener('click', () => this.onPick(a.id)); this.labels.appendChild(t.el); this.tokens.set(a.id, t); }
      let x = at.x - ox, z = at.z - oz;
      // 고을에 닿아 진을 친 부대는 관아에서 조금 물러난 들에
      if (!a.route) { const r = cp.c.regions[a.at].wall?.len ? cp.c.regions[a.at].wall!.len / 6.28 + 26 : 60; z += r; }
      this.flag(t, a, cp, x, z, cam, map);
      this.route(t, a, map && (a.owner === cp.c.player || a.id === this.selected));
      if (map || distance > V.near || Math.hypot(target.x - x, target.z - z) > V.near) continue;
      this.column(t, a, at.m, x, z);
      show.push(...t.men);
    }
    for (const [id, t] of this.tokens) if (!seen.has(id)) { t.el.remove(); this.drop(t); this.tokens.delete(id); }
    this.people.update(show, cam);
  }
  /** 두 줄로 늘어서 길을 따라 걷는다 */
  private column(t: Token, a: Army, m: number, x: number, z: number) {
    const kinds = Object.entries(a.units).flatMap(([u, n]) => Array.from({ length: Math.round(n) }, () => u)), n = Math.min(MARCH.view.men, Math.max(a.goal === 'supply' ? 2 : 1, kinds.length));
    while (t.men.length > n) t.men.pop();
    while (t.men.length < n) {
      const U = UNITS[kinds[t.men.length]] ?? UNITS.podol, look = Registry.appearance(U.look);
      t.men.push({ look, colors: pickColors(look, a.id * 31 + t.men.length), x: 0, y: 0, z: 0, heading: 0, pose: createPose(), weapon: a.goal === 'supply' ? undefined : U.weapons?.[0] });
    }
    const p = marchOf(a), { ox, oz } = this.w.home, g = this.w.terrain;
    t.men.forEach((q, i) => {
      const row = Math.floor(i / 2), side = i % 2 ? 0.75 : -0.75;
      if (p) {
        const s = m - row * MARCH.view.row, b = marchAt(p, Math.max(0, s), 'm'), f = marchAt(p, Math.max(0, s) + 3, 'm'), dx = f.x - b.x, dz = f.z - b.z, L = Math.hypot(dx, dz) || 1, back = Math.min(0, s);
        q.x = b.x - ox + (dx / L) * back - (dz / L) * side; q.z = b.z - oz + (dz / L) * back + (dx / L) * side; q.heading = Math.atan2(dx, dz);
        walkPose(q.pose, (this.time * 1.7 + (i % 3) * 0.1) * Math.PI * 2);
      } else { q.x = x + ((i % 8) - 3.5) * 1.6; q.z = z + Math.floor(i / 8) * 1.7; q.heading = Math.PI; idlePose(q.pose, this.time + i); }
      q.y = Math.max(g.heightAt(q.x, q.z), g.isWater(q.x, q.z) ? g.waterY(q.x, q.z) : -Infinity);
    });
  }
  private flag(t: Token, a: Army, cp: Campaign, x: number, z: number, cam: THREE.PerspectiveCamera, map: boolean) {
    this.v.set(x, this.w.terrain.heightAt(x, z) + (map ? 0 : 7), z);
    const d = this.v.distanceTo(cam.position); this.v.project(cam);
    const on = this.v.z < 1 && Math.abs(this.v.x) < 1 && Math.abs(this.v.y) < 1 && (map || d < 2500);
    t.el.style.display = on ? '' : 'none';
    if (!on) return;
    t.el.style.transform = `translate(${((this.v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((0.5 - this.v.y * 0.5) * innerHeight).toFixed(1)}px) translate(-50%,-100%)`;
    const goal = { attack: '공격', return: '돌아감', hold: '머묾', supply: '보급', siege: '포위' }[a.goal], c = cp.c;
    const text = `${a.goal === 'supply' ? '짐' : Math.round(headcount(a.units))}|${goal}${a.to ? ` → ${region(a.to).name}` : ''}|${a.id === this.selected}|${a.owner === c.player || atWarText(cp, a)}`;
    if (text === t.text) return;
    t.text = text;
    t.el.style.setProperty('--c', FACTION_COLORS[a.owner] ?? NEUTRAL_COLOR);
    t.el.classList.toggle('sel', a.id === this.selected);
    t.el.innerHTML = `<b>${text.split('|')[0]}</b>`;
    t.el.title = `${c.factions[a.owner]?.name ?? a.owner} ${text.split('|')[1]}`;
  }
  /** 지도 보기의 길 (우리 부대 · 고른 부대) */
  private route(t: Token, a: Army, on: boolean) {
    const p = on ? marchOf(a) : null, key = p ? `${a.pos}>${a.to}` : '';
    if (key === t.key) return;
    this.drop(t); t.key = key;
    if (!p) return;
    const { ox, oz } = this.w.home, pos = new Float32Array(p.x.length * 3), y = KOREA.realLength * this.w.t.km * 0.02;
    for (let i = 0; i < p.x.length; i++) { pos[i * 3] = p.x[i] - ox; pos[i * 3 + 1] = y; pos[i * 3 + 2] = p.z[i] - oz; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    t.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: FACTION_COLORS[a.owner] ?? 0x8e2f25, depthTest: false, transparent: true, fog: false }));
    t.line.renderOrder = 8; t.line.frustumCulled = false; this.group.add(t.line);
  }
  private drop(t: Token) { if (t.line) { t.line.removeFromParent(); t.line.geometry.dispose(); (t.line.material as THREE.Material).dispose(); t.line = undefined; } t.key = ''; }
  get stats() { return [...this.tokens.entries()].map(([id, t]) => ({ id, men: t.men.length, line: !!t.line })); }
}
const atWarText = (cp: Campaign, a: Army) => cp.c.relations.some((r) => r.state === 'war' && [r.a, r.b].includes(a.owner) && [r.a, r.b].includes(cp.c.player));
