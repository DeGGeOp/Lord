import { bridgeDef } from '../data/bridges';
import { BRIDGE_WEAR as W, type BridgeDown } from '../data/bridgeWear';
import { CALENDAR, SEASON_NAMES, seasonOf } from '../data/calendar';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import type { BridgeState } from '../entities/BridgeGeom';
import type { BridgeSystem } from '../systems/BridgeSystem';
import type { BridgeOrder, FactionController } from '../systems/FactionController';
import type { Materials } from '../systems/RoadNetwork';
import { crossersOf } from './BridgeTool';

export const matList = (m: Materials) => (Object.entries(m) as [ResourceId, number][]).filter(([, v]) => v > 0).map(([r, v]) => `${RES_BY_ID[r]?.name ?? r} ${Math.ceil(v)}`).join(' · ') || '없음';
/** 건널 수 없게 된 까닭 */
export const DOWN_TEXT: Record<BridgeDown, string> = { stow: '걷어 둠', wash: '큰물에 떠내려감', fall: '무너짐', burn: '불에 탐', cut: '헐어 끊음' };
/** 멈춘 까닭 (공사 표시와 패널) */
export const stopText = (q: ReturnType<BridgeSystem['status']>) => q.stop === 'flood' ? '큰물로 물일 중지' : q.stop === 'mats' ? `자재를 기다림 — ${matList(q.lack ?? {})}` : q.stop === 'night' ? '밤에는 쉼' : q.stop === 'wait' ? '앞 공사를 기다림' : '';

/** 고른 다리 정보: 내구도 · 건너는 것 · 고치기 · 걷어 두기 · 다시 놓기 · 헐기 */
export class BridgePanel {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private id: number | null = null;
  private last = '';
  private acc = 1;
  onClose: () => void = () => {};
  /** main이 잇는다: 다리 앞에서 기다리는 수레 수 · 큰물인가 */
  waiting: (id: number) => number = () => 0;
  flooded: () => boolean = () => false;
  day: () => number = () => 0;
  /** 이 다리로 보낼 부대 (고른 부대, 없으면 가까운 부대) · 보내기 */
  squads: (id: number) => number[] = () => [];
  send: (id: number, act: 'cut' | 'burn') => string | null = () => null;

  constructor(root: HTMLElement, private sys: BridgeSystem, private cmd: FactionController, private say: (msg: string) => void) {
    this.el = document.createElement('div');
    this.el.className = 'bpanel fortpanel bridgepanel hanji hidden';
    this.el.innerHTML = `<span class="close" title="닫기 (Esc)">✕</span><div class="body"></div>`;
    this.body = this.el.querySelector('.body')!;
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose());
    root.appendChild(this.el);
    this.body.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ba],[data-bw]');
      if (!b || b.disabled || this.id === null) return;
      const why = b.dataset.bw ? this.send(this.id, b.dataset.bw as 'cut' | 'burn') : this.cmd.bridgeOrder(this.id, b.dataset.ba as BridgeOrder);
      if (why) this.say(why);
      this.last = ''; this.acc = 1;
    });
  }
  get shown() { return this.id; }
  show(id: number | null) { this.id = id; this.last = ''; this.el.classList.toggle('hidden', id === null); this.acc = 1; this.frame(0); }

  frame(dt: number) {
    if (this.id === null || (this.acc += dt) < 0.25) return;
    this.acc = 0;
    const b = this.sys.get(this.id), S = this.sys.shape(this.id);
    if (!b || !S) { this.onClose(); return; }
    const h = this.html(b, S.len);
    if (h !== this.last) { this.last = h; this.body.innerHTML = h; }
  }

  private html(b: BridgeState, len: number): string {
    const d = bridgeDef(b.kind), f = this.sys, q = f.status(b), r = f.ratio(b), up = f.done(b), row = (a: string, c: string) => `<div class="bp-row"><span>${a}</span><span>${c}</span></div>`;
    const btn = (act: BridgeOrder, text: string, tip = '', on = false) => `<button class="btn small${on ? ' on' : ''}" data-ba="${act}"${tip ? ` title="${tip}"` : ''}>${text}</button>`;
    const state = b.burn ? `<b class="bp-full">불타는 중 ${Math.floor(b.burn.p * 100)}%${f.blazing(b) ? ' · 건널 수 없음' : ''}</b>`
      : b.down ? `<b class="bp-full">${DOWN_TEXT[b.down.why]}</b>`
      : b.stage !== undefined ? `놓는 중 ${Math.floor(q.total * 100)}% · ${q.name}`
      : b.take ? `${q.name} ${Math.floor(q.total * 100)}% · <b class="bp-full">건널 수 없음</b>`
      : this.flooded() && d.floodShut ? '<b class="bp-full">큰물에 잠김</b>' : r < W.cart && d.cart ? '<b class="bp-full">낡아서 수레는 못 건넘</b>' : '건널 수 있음';
    const why = stopText(q), wait = this.waiting(b.id), fix = f.repairMats(b);
    const own = !b.faction, war = (act: 'cut' | 'burn', text: string, tip: string) => `<button class="btn small" data-bw="${act}" title="${tip}">${text}</button>`;
    let h = `<div class="bp-title">${b.temp ? `${own ? '' : '적의 '}임시 ${d.name}` : d.name}</div>` + row('길이', `${len.toFixed(0)}m · ${d.twoLane ? '두 줄' : '한 줄'}`) + row('건너는 것', up && d.cart && r < W.cart ? '사람·지게' : crossersOf(b.kind)) + row('형편', state)
      + (why ? row('공사', `<b class="bp-full">${why}</b>`) : '')
      + (wait ? row('기다리는 수레', `${wait}대`) : '');
    if (up) {
      h += row('내구도', `<span class="bar hp${r < W.cart ? ' low' : ''}"><i style="width:${(r * 100).toFixed(0)}%"></i></span> ${(r * 100).toFixed(0)}%`);
      const note = [d.rot ? `한 해에 약 ${Math.round(d.rot * 100)}%씩 썩음` : '썩지 않음', d.flood === 'wash' ? '큰물에 떠내려감' : d.flood === 'sink' ? '큰물에 잠겼다 다시 나옴' : d.flood === 'rare' ? '큰물에 거의 다치지 않음' : '큰물에 다치기도 함'];
      h += `<div class="bp-sub">${note.join(' · ')}</div>`;
      if (!b.take && !b.burn && own) h += row('수리', `<span class="seg">${b.fix ? '<span>고치는 중</span>' : r < 0.995 ? btn('repair', '수리', `지금 고친다 — ${matList(fix)}`) : '<span>온전함</span>'}${btn(b.noFix ? 'auto' : 'manual', b.noFix ? '저절로 고치지 않음' : '저절로 고침', `내구도가 ${W.repair.at * 100}% 아래로 내려가면 인부가 고친다`, !b.noFix)}</span>`);
      if (!b.take && !b.burn && own && r < 0.995) h += row('드는 자재', matList(fix));
      const n = b.burn ? 0 : this.squads(b.id).length;
      if (n) h += row('부대 보내기', `<span class="seg">${war('cut', '헐기', '병사들이 헐어 끊는다 (돌다리는 오래 걸린다)')}${d.fire ? war('burn', '태우기', '횃불을 대거나, 다가갈 수 없으면 불화살을 쏜다') : ''}</span>`);
    }
    const keep = Object.keys(b.kept ?? {}).length ? matList(b.kept!) : '';
    if (keep) h += row('곁에 쌓아 둔 것', keep);
    if (b.down) h += row('다시 놓는 자재', matList(f.relayMats(b))) + (d.flood === 'wash' && seasonOf(this.day()) === 1 ? `<div class="bp-sub">여름 큰물이 지나고 ${SEASON_NAMES[W.relaySeason]}에 놓으면 다음 여름까지 간다 (약 ${CALENDAR.yearDays - CALENDAR.seasonDays}일)</div>` : '');
    const acts = !own || b.burn ? '' : b.down ? btn('relay', '다시 놓기', '남은 다리머리 사이에 다시 놓는다') + btn('clear', '치우기', '자리와 길까지 없애고 쌓아 둔 자재를 거둔다')
      : b.take ? btn('stop', '그만두기', '떼어 낸 만큼 고쳐야 한다')
      : b.stage !== undefined ? btn('clear', '그만 놓기', '쓴 자재의 절반을 되찾는다')
      : (d.flood === 'wash' ? btn('stow', '걷어 두기', `큰물 전에 걷으면 통나무 ${Math.round((W.keep.stow ?? 0) * 100)}%를 물가에 쌓아 두고 가을에 다시 놓는다`) : '')
        + btn('cut', '헐기', '바닥을 헐어 끊는다. 자리는 남아 다시 놓을 수 있다') + (d.fire ? btn('burn', '태우기', '불을 놓아 태운다. 통나무도 못 쓰게 된다') : '') + btn('clear', '없애기', '다 헐고 자리와 길까지 없앤다');
    return h + `<div class="bp-row"><span></span><span class="seg">${acts}</span></div>`;
  }
}
