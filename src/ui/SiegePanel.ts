import { ENGINES, ENGINE_ORDER, SIEGE, engineDef, type EngineId } from '../data/siege';
import { fortDef } from '../data/walls';
import type { SiegeCamp } from '../entities/Siege';
import type { FactionController } from '../systems/FactionController';
import type { FortSystem } from '../systems/FortSystem';
import type { SiegeSystem } from '../systems/SiegeSystem';

const STATE: Record<string, string> = { build: '만드는 중', ready: '대기', move: '밀고 가는 중', raise: '세우는 중', act: '쓰는 중', down: '넘어짐', wreck: '부서짐' };

/** 공성 진 패널: 우리 진이면 무기 만들기·총공격·불화살, 적의 진이면 무엇을 만드는지 */
export class SiegePanel {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private last = '';
  private acc = 1;
  private hidden = new Set<number>();
  unlocked: (tech?: string) => boolean = () => true;
  techName: (id: string) => string = (id) => id;
  /** 화면을 진으로 */
  onLook: (x: number, z: number) => void = () => {};
  /** 고른 부대로 가장 가까운 무기를 태우러 (수비) */
  onBurn: (camp: SiegeCamp) => string | null = () => null;
  /** 포위 정보 (팔도): 남은 군량 등 한 줄 */
  extra: (c: SiegeCamp) => string = () => '';

  constructor(root: HTMLElement, private siege: SiegeSystem, private fort: FortSystem, private faction: FactionController, private say: (m: string) => void) {
    this.el = document.createElement('div');
    this.el.className = 'siegepanel hanji hidden';
    this.body = document.createElement('div');
    this.el.appendChild(this.body);
    root.appendChild(this.el);
    this.el.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sg]');
      if (!b || (b as HTMLButtonElement).disabled) return;
      const [a, id, v] = b.dataset.sg!.split(':'), c = this.siege.camp(+id);
      if (!c) return;
      let msg: string | null = null;
      if (a === 'make') msg = this.faction.siegeBuild(c.id, v as EngineId) ?? `${ENGINES[v as EngineId].name}을(를) 만들 차례에 넣었습니다`;
      else if (a === 'assault') msg = this.faction.siegeOrder(c.id, 'assault') ?? '총공격을 시작합니다';
      else if (a === 'fire') msg = this.faction.siegeOrder(c.id, 'fire');
      else if (a === 'lift') msg = this.faction.siegeOrder(c.id, 'lift');
      else if (a === 'look') this.onLook(c.x, c.z);
      else if (a === 'burn') msg = this.onBurn(c) ?? '부대가 공성 무기를 태우러 나갑니다';
      else if (a === 'hide') this.hidden.add(c.id);
      if (msg) this.say(msg);
      this.last = ''; this.acc = 1;
    });
  }

  frame(dt: number) {
    if ((this.acc += dt) < 0.3) return;
    this.acc = 0;
    const list = this.siege.camps.filter((c) => !this.hidden.has(c.id));
    this.el.classList.toggle('hidden', !list.length);
    if (!list.length) { this.last = ''; return; }
    const h = list.slice(0, 3).map((c) => this.card(c)).join('');
    if (h !== this.last) { this.last = h; this.body.innerHTML = h; }
  }

  private card(c: SiegeCamp): string {
    const l = this.fort.line(c.fort), mine = !c.faction || c.faction === 'player', E = this.siege.engines.filter((e) => e.camp === c.id && e.state !== 'wreck');
    const type = l ? fortDef(this.fort.typeAt(l, c.s)).name : '성벽';
    const rows = E.map((e) => { const d = engineDef(e.kind), p = this.siege.progress(e); return `<li><span>${d.name}</span><span>${e.state === 'build' ? `${d.stages[e.stage]?.name ?? ''} ${(p * 100).toFixed(0)}%` : `${STATE[e.state]}${e.burn ? ' · <b class="bp-full">불탐</b>' : ''} · ${Math.max(0, (e.hp / d.hp) * 100).toFixed(0)}%`}</span></li>`; }).join('');
    const seg = l ? l.segs[this.fort.segAt(l, c.s)] : undefined, wall = l && seg ? (seg.hp === 0 ? '무너짐' : `${(this.fort.hpRatio(l, seg) * 100).toFixed(0)}%`) : '-';
    const g = l && this.fort.gate(l, c.gate);
    let h = `<div class="sg-card"><div class="bp-title">${mine ? '우리 공성 진' : '적의 공성 진'} · ${type}<span class="seg"><button class="btn small" data-sg="look:${c.id}">보기</button><button class="btn small" data-sg="hide:${c.id}" title="이 진의 패널 접기">✕</button></span></div>`
      + `<div class="bp-sub">${this.siege.describe(c)}</div>`
      + `<div class="bp-row"><span>목표</span><span>구간 ${wall}${g && l ? ` · 성문 ${(this.fort.gateRatio(l, g) * 100).toFixed(0)}%` : ''}${l?.moat && l.moat.prog > 0 ? ' · 해자 있음' : ''}</span></div>`
      + (rows ? `<ul class="sg-list">${rows}</ul>` : '') + (c.queue.length ? `<div class="bp-sub">다음 차례: ${c.queue.map((k) => ENGINES[k].name).join(', ')}</div>` : '') + this.extra(c);
    if (mine) {
      const prep = c.phase === 'prep';
      h += `<div class="sg-make">${ENGINE_ORDER.map((k) => { const d = ENGINES[k], no = d.soon ? '준비 중' : !this.unlocked(d.tech) ? `연구 필요: ${this.techName(d.tech!)}` : ''; return `<button class="btn small" data-sg="make:${c.id}:${k}" ${no ? 'disabled' : ''} title="${d.desc}${no ? ` (${no})` : ` · 목재 ${d.wood} · ${d.crew}명이 움직임`}">${d.name}</button>`; }).join('')}</div>`
        + `<div class="sg-make"><button class="btn small primary" data-sg="assault:${c.id}" ${prep ? '' : 'disabled'}>총공격</button><button class="btn small${c.fire ? ' on' : ''}" data-sg="fire:${c.id}" title="목책 · 성문 · 초가지붕에 불화살">불화살</button><button class="btn small" data-sg="lift:${c.id}">진 거두기</button></div>`
        + `<div class="bp-sub">성벽이나 성문을 오른쪽 클릭하면 목표를 바꾼다. 목재가 모자라면 둘레 나무를 벤다 (${SIEGE.chop.wood}씩)</div>`;
    } else h += `${c.note ? `<div class="bp-sub">${c.note}</div>` : ''}<div class="sg-make"><button class="btn small" data-sg="burn:${c.id}" title="고른 부대가 성문을 나가 바퀴 달린 무기를 부수고 태운다">나가서 태우기</button></div>`;
    return h + '</div>';
  }
}
