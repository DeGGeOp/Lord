import { isKey } from '../core/Keys';
import * as THREE from 'three';
import { FORT_ORDER, FORT_PARTS, FORT_RULES, fortDef, type FortId } from '../data/walls';
import { pickDef } from '../data/pickMenu';
import { icon } from './icons';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import type { FortLine, P2 } from '../entities/Fort';
import type { FortRenderer } from '../render/FortRenderer';
import type { FactionController, FortAdd } from '../systems/FactionController';
import type { FortSystem, Mat } from '../systems/FortSystem';
import type { Terrain } from '../world/Terrain';
import type { WorldLabels } from './WorldLabels';

export type FortMode = FortId | FortAdd | 'demolish';
export const matText = (m: Mat) => Object.entries(m).filter(([, v]) => (v ?? 0) >= 0.5).map(([k, v]) => `${RES_BY_ID[k as ResourceId].name} ${Math.round(v!)}`).join(' · ') || '없음';

/**
 * 성벽 놓기 도구. 길처럼 점을 찍으면 곡선으로 이어지고, 첫 점에 다시 찍으면 닫힌 성이 된다.
 * 더블클릭·Enter 확정, Backspace 한 점 되돌리기, Esc 취소. 시설은 지어진 성벽을 클릭해 붙인다.
 */
export class FortTool {
  mode: FortMode | null = null;
  autoChi = true;
  private ctrl: P2[] = [];
  private hover: { x: number; z: number } | null = null;
  onChange: (m: FortMode | null) => void = () => {};
  /** 이 종류·시설을 쓸 수 있는가 (연구) */
  unlocked: (tech?: string) => boolean = () => true;

  constructor(private fort: FortSystem, private view: FortRenderer, private faction: FactionController, private terrain: Terrain, private labels: WorldLabels) {}

  get active() { return this.mode !== null; }
  private isType(m: FortMode | null): m is FortId { return !!m && (FORT_ORDER as string[]).includes(m); }

  start(m: FortMode) { this.mode = m; this.ctrl = []; this.onChange(m); this.refresh(); }
  cancel() {
    if (!this.mode) return;
    this.mode = null; this.ctrl = [];
    this.view.hidePlan();
    this.labels.remove('fort');
    this.onChange(null);
  }

  key(e: KeyboardEvent): boolean {
    if (!this.mode) return false;
    if (isKey(e, 'confirm')) { this.confirm(); return true; }
    if (isKey(e, 'undo')) { this.ctrl.pop(); this.refresh(); return true; }
    return false;
  }
  undo() { if (!this.mode || !this.ctrl.length) return false; this.ctrl.pop(); this.refresh(); return true; }

  move(p: THREE.Vector3 | null) {
    if (!this.mode) return;
    this.hover = p ? this.snap(p.x, p.z) : null;
    this.refresh();
  }
  /** 첫 점 곁이면 첫 점에 (닫힌 성), 지어진 성벽 끝 곁이면 그 끝에 */
  private snap(x: number, z: number) {
    const f = this.ctrl[0];
    if (this.isType(this.mode) && f && this.ctrl.length >= 3 && Math.hypot(f[0] - x, f[1] - z) <= FORT_RULES.closeDist) return { x: f[0], z: f[1] };
    return { x, z };
  }

  click() {
    if (!this.mode || !this.hover) return;
    if (this.isType(this.mode)) {
      const last = this.ctrl[this.ctrl.length - 1], h = this.hover;
      if (last && Math.hypot(last[0] - h.x, last[1] - h.z) < FORT_RULES.minPointGap) return;
      this.ctrl.push([h.x, h.z]);
      // 첫 점으로 돌아오면 바로 확정
      if (this.ctrl.length >= 4 && this.ctrl[0][0] === h.x && this.ctrl[0][1] === h.z) { this.confirm(); return; }
      this.refresh();
      return;
    }
    const hit = this.pick(this.hover.x, this.hover.z);
    if (!hit) { this.flash('성벽을 클릭'); return; }
    if (this.mode === 'demolish') { this.faction.demolishFort(hit.line.id); this.refresh(); return; }
    const err = this.faction.addFortPart(hit.line.id, this.mode, hit.s);
    this.flash(err ?? `${pickDef(`fort:${this.mode}`)!.name} 자리를 잡았습니다`, err ? 'warn' : 'info');
    this.refresh();
  }
  dblclick() { if (this.isType(this.mode)) this.confirm(); }

  /** 카메라 자리 — 있으면 땅이 아니라 보이는 성벽 면·윗면을 집는다 */
  eye: (() => { x: number; y: number; z: number }) | null = null;
  pick(x: number, z: number): { line: FortLine; s: number } | null {
    const e = this.eye?.(), y = this.terrain.heightAt(x, z);
    // 눈에서 땅까지 선을 따라 내려오며 처음 닿는 성벽
    if (e && e.y > y + 2) for (let h = 7; h >= 0.5; h -= 0.5) {
      const k = h / (e.y - y), px = x + (e.x - x) * k, pz = z + (e.z - z) * k;
      const q = this.pickAt(px, pz, 0.2);
      if (q && this.fort.at(q.line, q.s).gy + fortDef(this.fort.typeAt(q.line, q.s)).height + 0.6 >= y + h) return q;
    }
    return this.pickAt(x, z, 2);
  }
  private pickAt(x: number, z: number, pad: number): { line: FortLine; s: number } | null {
    let best: { line: FortLine; s: number } | null = null, bd = Infinity;
    for (const l of this.fort.lines) {
      const B = this.fort.geo(l).box;
      if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) continue;
      const n = this.fort.nearest(l, x, z);
      if (n.d < fortDef(l.type).baseW / 2 + pad && n.d < bd) { bd = n.d; best = { line: l, s: n.s }; }
    }
    return best;
  }

  private points(): P2[] {
    const pts = this.ctrl.slice(), h = this.hover, last = pts[pts.length - 1];
    if (h && (!last || Math.hypot(last[0] - h.x, last[1] - h.z) >= FORT_RULES.minPointGap)) pts.push([h.x, h.z]);
    return pts;
  }
  private confirm() {
    if (!this.isType(this.mode)) return;
    const pts = this.ctrl.length >= 2 ? this.ctrl : this.points();
    if (pts.length < 2) return;
    const plan = this.fort.plan(pts, this.mode, { autoChi: this.autoChi && this.unlocked(FORT_PARTS.chi.tech) });
    if (!plan.ok) { this.flash(plan.reason); return; }
    this.faction.buildFort(plan, this.mode);
    this.ctrl = [];
    this.refresh();
  }
  private flash(msg: string, kind: 'warn' | 'info' = 'warn') {
    if (!this.hover) return;
    this.labels.flash(`<b>${msg}</b>`, kind, new THREE.Vector3(this.hover.x, this.terrain.heightAt(this.hover.x, this.hover.z) + 4, this.hover.z), 1.8);
  }

  private refresh() {
    const m = this.mode, h = this.hover;
    if (!m) return;
    if (!h) { this.view.hidePlan(); this.labels.remove('fort'); return; }
    const pos = new THREE.Vector3(h.x, this.terrain.heightAt(h.x, h.z) + 4, h.z);
    if (!this.isType(m)) {
      this.view.hidePlan();
      const hit = this.pick(h.x, h.z), a = pickDef(`fort:${m}`);
      const what = hit ? `${fortDef(hit.line.type).name} ${this.fort.geo(hit.line).len.toFixed(0)}m` : '성벽을 클릭';
      this.labels.set('fort', m === 'demolish' ? `<b>성벽 허물기</b><span>${what} · 자재 일부를 되찾는다 · Esc 끝내기</span>` : `<b>${a!.name}</b><span>${what} · ${a!.text} · Esc 끝내기</span>`, hit ? 'ghost' : 'ghost bad', () => pos);
      return;
    }
    const pts = this.points(), d = fortDef(m);
    if (pts.length < 2) {
      this.view.hidePlan();
      this.labels.set('fort', `<b>${d.name}</b><span>높이 ${d.height}m · 아랫너비 ${d.baseW}m${d.topW ? ` · 통로 ${d.topW}m` : ' · 통로 없음'} · 클릭해서 시작</span>`, 'ghost', () => pos);
      return;
    }
    const plan = this.fort.plan(pts, m, { autoChi: this.autoChi && this.unlocked(FORT_PARTS.chi.tech) });
    this.view.showPlan(plan, m);
    const near = this.ctrl.length >= 3 && !plan.closed ? ' · 첫 점에 찍으면 닫힌 성' : '';
    this.labels.set('fort',
      `<b>${d.name} ${plan.len.toFixed(0)}m${plan.closed ? (plan.hallInside ? ' · 읍성' : ' · 닫힌 성') : ''}</b><span>성문 ${plan.gates.length} · 치 ${plan.chis.length} · ${matText(plan.mat)} · 약 ${plan.days < 10 ? plan.days.toFixed(1) : Math.round(plan.days)}일</span><span>${plan.ok ? '더블클릭·Enter 확정' : plan.reason}${near} · Backspace 되돌리기 · Esc 취소</span>`,
      plan.ok ? 'ghost' : 'ghost bad', () => pos);
  }
}

/** 성벽을 고른 뒤의 선택지: 치를 저절로 둘지 (토성·석축) */
export class FortOptions {
  readonly el = document.createElement('label');
  onAuto: (on: boolean) => void = () => {};
  constructor() {
    this.el.className = 'opt hidden';
    this.el.innerHTML = `<input type="checkbox" checked>${icon('f_chi')}치 자동`;
    this.el.title = `성벽을 그을 때 치를 약 ${FORT_PARTS.chi.spacing}m마다 저절로`;
    this.el.querySelector('input')!.addEventListener('change', (e) => this.onAuto((e.target as HTMLInputElement).checked));
  }
  set(m: FortMode | null) { this.el.classList.toggle('hidden', m !== 'toseong' && m !== 'seokseong'); }
}

/** 고른 성벽 정보 패널 */
export class FortPanel {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private line: number | null = null;
  private last = '';
  private acc = 1;
  onClose: () => void = () => {};
  unlocked: (tech?: string) => boolean = () => true;
  techName: (id: string) => string = (id) => id;

  constructor(root: HTMLElement, private fort: FortSystem, private faction: FactionController, private say: (msg: string) => void) {
    this.el = document.createElement('div');
    this.el.className = 'bpanel fortpanel hanji hidden';
    this.el.innerHTML = `<span class="close" title="닫기 (Esc)">✕</span><div class="body"></div>`;
    this.body = this.el.querySelector('.body')!;
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose());
    root.appendChild(this.el);
    this.body.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-fa]'), l = this.fort.line(this.line ?? undefined);
      if (!b || !l || l.faction) return;
      const [a, v, w] = b.dataset.fa!.split(':');
      let msg: string | null = null;
      if (a === 'gate') this.faction.setFortGate(l.id, +v, w as 'open' | 'closed' | 'auto');
      else if (a === 'up') msg = this.faction.upgradeFort(l.id, v as FortId) ?? `${fortDef(v as FortId).name}(으)로 개축을 시작합니다`;
      else if (a === 'stones') msg = this.faction.stockStones(l.id);
      else if (a === 'repair') l.noRepair = !l.noRepair;
      else if (a === 'down') { this.faction.demolishFort(l.id); this.onClose(); }
      if (msg) this.say(msg);
      this.last = ''; this.acc = 1;
    });
  }
  get shown() { return this.line; }
  show(id: number | null) { this.line = id; this.last = ''; this.el.classList.toggle('hidden', id == null); this.acc = 1; this.frame(0); }

  frame(dt: number) {
    if (this.line == null || (this.acc += dt) < 0.25) return;
    this.acc = 0;
    const l = this.fort.line(this.line);
    if (!l) { this.onClose(); return; }
    const f = this.fort, d = fortDef(l.type), len = f.geo(l).len, pr = f.progress(l), row = (a: string, b: string) => `<div class="bp-row"><span>${a}</span><span>${b}</span></div>`;
    const count = new Map<string, number>();
    for (const s of l.segs) { const t = fortDef(s.from ?? s.type).name; count.set(t, (count.get(t) ?? 0) + s.s1 - s.s0); }
    const site = f.sites.find((s) => s.line === l), miss = f.stalled.get(l.id);
    const walls = l.segs.filter((s) => s.gate == null && f.done(l, s)), ratios = walls.map((s) => f.hpRatio(l, s));
    const low = ratios.length ? Math.min(...ratios) : 1, breach = l.segs.filter((s) => s.hp === 0).length, fire = l.segs.filter((s) => s.burn).length;
    const stage = site ? (site.at === 'repair' ? '수리' : site.at === 'seg' || site.at === 'gate' ? f.stagesOf(l.segs[site.seg!]).find((s) => s.id === site.stage)?.name ?? '' : FORT_STAGE_NAME[site.stage] ?? site.stage) : '';
    const mine = !l.faction;
    const eup = f.eupseong(l.faction) === l;
    let h = `<div class="bp-title">${eup ? '읍성' : l.closed ? '성' : '성벽'} · ${d.name}</div>`
      + row('길이', `${len.toFixed(0)}m${count.size > 1 ? ` (${[...count].map(([k, v]) => `${k} ${v.toFixed(0)}m`).join(' · ')})` : ''}`)
      + row('높이', `${d.height}m${d.parapet ? ` + 여장 ${d.parapet.h}m` : ''}`)
      + (pr < 0.999 ? row('공사', `${(pr * 100).toFixed(0)}%${stage ? ` · ${stage}` : f.working() ? '' : ' · 밤에는 쉼'}`) : stage ? row('공사', stage) : '')
      + (miss ? row('자재 부족', `<b class="bp-full">${matText(miss)}</b>`) : '')
      + row('내구도', `가장 약한 곳 ${(low * 100).toFixed(0)}%${breach ? ` · <b class="bp-full">무너진 구간 ${breach}</b>` : ''}${fire ? ` · <b class="bp-full">불타는 구간 ${fire}</b>` : ''}`)
      + row('시설', [`치 ${l.parts.filter((p) => p.kind === 'chi').length}`, `계단 ${l.parts.filter((p) => p.kind === 'stair').length}`, `망루 ${l.parts.filter((p) => p.kind === 'mangru').length}`, l.moat ? `해자 ${(l.moat.prog * 100).toFixed(0)}%${l.moat.stakes ? '(목익)' : ''}` : '', l.nokgak != null ? `녹각 ${(l.nokgak * 100).toFixed(0)}%` : ''].filter(Boolean).join(' · '))
      + (d.topW > 0 ? row('돌무더기', `${Math.floor(l.stones ?? 0)}개${mine ? ` <button class="btn small" data-fa="stones" title="석재로 던질 돌을 성벽 위에 쌓는다">돌 쌓기</button>` : ''}`) : '')
      + (eup ? `<div class="bp-sub">관아를 감싼 읍성 — 성안 가구 만족도 +${Math.round(FORT_RULES.insideSatisfaction * 100)}, 성안에서 싸우는 우리 편 방어 +${Math.round((FORT_RULES.insideDefense - 1) * 100)}%</div>` : '');
    l.gates.forEach((g, i) => {
      const r = f.gateRatio(l, g), st = f.gateStages(l, g), state = g.stage < st.length ? `짓는 중 (${st[g.stage]?.name ?? ''})` : g.hp === 0 ? '<b class="bp-full">부서짐</b>' : `${g.open ? '열림' : '닫힘'}${r < 1 ? ` · ${(r * 100).toFixed(0)}%` : ''}`;
      const bt = (m: string, n: string) => `<button class="btn small${(g.manual === (m === 'auto' ? undefined : m)) ? ' on' : ''}" data-fa="gate:${g.id}:${m}">${n}</button>`;
      h += `<div class="bp-row"><span>성문 ${i + 1}${g.ong != null ? ' (옹성)' : ''}</span><span>${state}</span></div>${mine && g.stage >= 3 ? `<div class="bp-row fgate"><span></span><span class="seg">${bt('auto', '저절로')}${bt('open', '열기')}${bt('closed', '닫기')}</span></div>` : ''}`;
    });
    if (mine) {
      const ups = new Set<FortId>();
      for (const s of l.segs) if (f.done(l, s) && !s.from) for (const t of fortDef(s.type).upgradeTo ?? []) ups.add(t);
      if (ups.size) h += `<div class="bp-row"><span>개축</span><span class="seg">${[...ups].map((t) => { const q = fortDef(t), ok = this.unlocked(q.tech); return `<button class="btn small" data-fa="up:${t}" ${ok ? `title="1m당 ${matText(q.mat)} — 공사 동안 약해진다"` : `disabled title="발전표 '${this.techName(q.tech!)}' 연구가 필요"`}>${q.name}</button>`; }).join('')}</span></div>`;
      h += `<div class="bp-row"><span>수리</span><span class="seg"><button class="btn small${l.noRepair ? '' : ' on'}" data-fa="repair">${l.noRepair ? '멈춤' : '저절로'}</button><button class="btn small" data-fa="down">허물기</button></span></div>`;
    }
    if (h !== this.last) { this.last = h; this.body.innerHTML = h; }
  }
}
const FORT_STAGE_NAME: Record<string, string> = { chi: '치 쌓기', stair: '등성 계단', mangru: '망루 세우기', ong: '옹성 쌓기', moat: '해자 파기', nokgak: '녹각 놓기', repair: '수리' };
