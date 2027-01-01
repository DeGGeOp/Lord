import * as THREE from 'three';
import { isKey, keyName } from '../core/Keys';
import { BRIDGE_RULES, bridgeDef, type BridgeId } from '../data/bridges';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import type { P2 } from '../entities/BridgeGeom';
import type { BridgeRenderer } from '../render/BridgeRenderer';
import type { BridgeOption, BridgeSystem, RoadCross } from '../systems/BridgeSystem';
import type { FactionController } from '../systems/FactionController';
import type { Terrain } from '../world/Terrain';
import { tipText, type HoverTip } from './HoverTip';
import { icon, type IconId } from './icons';
import type { WorldLabels } from './WorldLabels';

const mats = (o: BridgeOption) => Object.entries(o.mats).map(([r, v]) => `${RES_BY_ID[r as ResourceId].name} ${v}`).join(' · ');
export const crossersOf = (id: BridgeId) => { const d = bridgeDef(id); return ['사람·지게', d.cart && '소달구지', d.army && '군대'].filter(Boolean).join(' · '); };
/** 고른 다리 한 줄 설명: 길이 · 기둥 · 자재 · 짓는 날 · 건너는 것 */
export const optionText = (o: BridgeOption) => {
  const d = bridgeDef(o.kind);
  const pier = o.kind === 'hongye' ? `${o.piers + 1}칸` : o.piers ? `${o.kind === 'jing' ? '디딤돌' : o.kind === 'bae' ? '배' : '기둥'} ${o.piers}` : '물속 기둥 없음';
  return `길이 ${o.len.toFixed(0)}m · ${pier} · ${mats(o)} · ${o.short ? '모자란 자재는 들어오는 대로 · ' : ''}지금 인부로 약 ${o.days}일 · ${crossersOf(o.kind)} · ${d.twoLane ? '두 줄' : '한 줄'}${d.floodShut ? ' · 큰물에 잠김' : ''}`;
};

/** 다리 고르개 (선택 창의 한 줄 안): 이 물에 맞는 종류만 누를 수 있고, 나머지는 마우스를 올리면 까닭이 나온다. 길 도구와 다리 도구가 함께 쓴다 */
export class BridgePicker {
  readonly el = document.createElement('span');
  onPick: (id: BridgeId) => void = () => {};
  onSnap: (on: boolean) => void = () => {};
  onBuild: () => void = () => {};
  private sig = '';
  private now: RoadCross | null = null;
  private note = '';

  constructor(private sys: BridgeSystem, tip: HoverTip) {
    this.el.className = 'opt-set bridge-pick hidden';
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!b || b.classList.contains('off')) return;
      if (b.dataset.bridge) this.onPick(b.dataset.bridge as BridgeId);
      else if (b.dataset.snap) { this.sys.snap = !this.sys.snap; this.onSnap(this.sys.snap); }
      else if (b.dataset.lay) this.onBuild();
    });
    tip.within(this.el, '[data-bridge]', (b) => {
      const o = this.now?.options.find((q) => q.kind === b.dataset.bridge);
      return o ? tipText(bridgeDef(o.kind).name, '', bridgeDef(o.kind).desc) + (o.ok ? `<div class="sec">${optionText(o)}</div>` : `<div class="tip-why">${o.why}</div>`) : '';
    });
    tip.within(this.el, '[data-snap]', () => tipText('직각 맞춤', '', '물길에 직각이 되게 방향을 맞춘다'));
    tip.within(this.el, '[data-lay]', () => tipText('놓기', keyName('confirm'), this.now?.pick ? optionText(this.now.pick) : '') + (this.note ? `<div class="tip-why">${this.note}</div>` : ''));
  }
  get shown() { return !this.el.classList.contains('hidden'); }
  hide() { this.el.classList.add('hidden'); this.sig = ''; }
  show(c: RoadCross, note: string, canBuild: boolean) {
    this.el.classList.remove('hidden');
    this.now = c; this.note = note || (c.pick ? '' : c.cross.why || '놓을 수 있는 다리가 없음');
    const sig = JSON.stringify([c.pick?.kind, c.options.map((o) => o.ok), c.pick && optionText(c.pick), this.note, canBuild, this.sys.snap]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.innerHTML = c.options.map((o) => `<button class="opt${c.pick?.kind === o.kind ? ' on' : ''}${o.ok ? '' : ' off'}" data-bridge="${o.kind}">${bridgeDef(o.kind).name}</button>`).join('')
      + `<button class="opt${this.sys.snap ? ' on' : ''}" data-snap="1">${icon('o_square')}</button>`
      + (c.pick ? `<span class="opt-mats">${Object.entries(c.pick.mats).map(([r, v]) => `${icon(r as IconId)}${v}`).join(' ')} · ${c.pick.days}일</span>` : '')
      + `<button class="opt lay${canBuild ? '' : ' off'}" data-lay="1">놓기</button>`;
  }
}

export type BridgeMode = 'build' | 'demolish';

/**
 * 다리 도구: 이쪽 물가를 찍고 건너편 물가를 찍으면 맞는 다리를 고르게 한다. 놓기 단추·Enter·두 번 누르기로 확정.
 * 허물기는 다리를 가리켜 클릭.
 */
export class BridgeTool {
  mode: BridgeMode | null = null;
  private a: P2 | null = null;
  private b: P2 | null = null;
  private hover: P2 | null = null;
  private want: BridgeId | undefined;
  private now: RoadCross | null = null;
  onChange: (m: BridgeMode | null) => void = () => {};
  onBuilt: (id: number) => void = () => {};

  constructor(private cmd: FactionController, private sys: BridgeSystem, private view: BridgeRenderer, private picker: BridgePicker, private terrain: Terrain, private labels: WorldLabels) {}

  get active() { return this.mode !== null; }
  start(m: BridgeMode) { this.mode = m; this.a = this.b = null; this.want = undefined; this.onChange(m); this.refresh(); }
  cancel() {
    if (!this.mode) return;
    this.mode = null; this.a = this.b = null; this.now = null;
    this.view.preview([]); this.view.mark(null); this.picker.hide(); this.labels.remove('bridge');
    this.onChange(null);
  }
  key(e: KeyboardEvent): boolean {
    if (!this.mode) return false;
    if (isKey(e, 'confirm')) { this.confirm(); return true; }
    if (isKey(e, 'undo')) { if (this.b) this.b = null; else this.a = null; this.refresh(); return true; }
    return false;
  }
  move(p: THREE.Vector3 | null) { if (!this.mode) return; this.hover = p ? [p.x, p.z] : null; this.refresh(); }
  click() {
    if (!this.mode || !this.hover) return;
    if (this.mode === 'demolish') {
      const b = this.sys.at(...this.hover);
      const why = b && this.cmd.bridgeOrder(b.id, 'clear');
      if (why) this.flash(why);
    } else if (!this.a) this.a = this.hover;
    else if (typeof this.sys.between(this.a, this.hover) === 'string') this.flash(this.sys.between(this.a, this.hover) as string);
    else this.b = this.hover;
    this.refresh();
  }
  dblclick() { if (this.mode === 'build' && this.b) this.confirm(); }
  pick(id: BridgeId) { this.want = id; this.refresh(); }
  refreshIfOn() { if (this.mode) this.refresh(); }

  confirm() {
    const o = this.now?.pick;
    if (this.mode !== 'build') return;
    if (!o) { if (this.now) this.flash(this.now.cross.why || '놓을 수 있는 다리가 없음'); return; }
    const id = this.cmd.buildBridge(o.kind, o.a, o.b);
    if (id < 0) { this.flash('놓을 수 없음'); return; }
    this.a = this.b = null;
    this.onBuilt(id);
    this.refresh();
  }
  private flash(msg: string) {
    if (this.hover) this.labels.flash(`<b>${msg}</b>`, 'warn', new THREE.Vector3(this.hover[0], this.terrain.heightAt(...this.hover) + 3, this.hover[1]), 1.6);
  }
  private refresh() {
    const h = this.b ?? this.hover;
    this.now = null;
    if (!this.mode || !h) { this.view.preview([]); this.view.mark(null); this.picker.hide(); this.labels.remove('bridge'); return; }
    const pos = new THREE.Vector3(h[0], Math.max(this.terrain.heightAt(...h), this.terrain.waterY(...h)) + 3.2, h[1]), say = (html: string, bad = false) => this.labels.set('bridge', html, bad ? 'ghost bad' : 'ghost', () => pos);
    if (this.mode === 'demolish') {
      this.view.preview([]); this.picker.hide();
      const b = this.sys.at(...h);
      this.view.mark(b?.id ?? null);
      say(`<b>${b ? `${bridgeDef(b.kind).name} ${b.take ? '허무는 중' : '허물기'}` : '다리 허물기'}</b><span>${!b ? '허물 다리를 클릭' : this.sys.done(b) ? `클릭 · 인부가 헐고 자재 ${BRIDGE_RULES.refund * 100}%를 되찾음` : '클릭 · 바로 치움'} · Esc 끝내기</span>`, !!b);
      return;
    }
    if (!this.a) { this.view.preview([]); this.picker.hide(); say('<b>다리 놓기</b><span>이쪽 물가를 클릭 · Esc 끝내기</span>'); return; }
    const c = this.sys.between(this.a, h);
    if (typeof c === 'string') { this.view.preview([]); this.picker.hide(); say(`<b>다리 놓기</b><span>${c} · Backspace 되돌리기</span>`, true); return; }
    const options = this.sys.options(c), pick = options.find((o) => o.ok && o.kind === this.want) ?? options.find((o) => o.ok) ?? null;
    this.now = { cross: c, options, pick };
    const show = pick ?? options.find((o) => o.kind === this.want) ?? options[1];
    this.view.preview(c.why ? [] : [{ kind: show.kind, a: show.a, b: show.b, ok: !!pick }]);
    this.picker.show(this.now, this.b ? '' : '건너편 물가를 클릭', !!pick && !!this.b);
    say(`<b>${pick ? bridgeDef(pick.kind).name : '다리'} ${show.len.toFixed(0)}m</b><span>${pick ? `${mats(pick)} · ` : ''}${!pick ? c.why || '놓을 수 있는 다리가 없음' : this.b ? '놓기 단추 · Enter 확정' : '건너편 물가를 클릭'} · Backspace 되돌리기</span>`, !pick);
  }
}
