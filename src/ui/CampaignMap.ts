import { traitsOf } from '../data/regionTraits';
import { jo } from '../core/josa';
import { REGIONS, region as regionDef } from '../data/regions';
import { ARMY, CAMPAIGN } from '../data/campaign';
import { DIPLOMACY, DIP_STATES } from '../data/diplomacy';
import { STRATEGIES } from '../data/ai/strategies';
import { UNITS } from '../data/units';
import { dateText } from '../core/SaveSlots';
import type { Campaign } from '../campaign/Campaign';
import type { Army, RegionSim } from '../campaign/types';
import { adjacent, legOf, marchOf } from '../campaign/geo';
import { crossList, overText } from '../campaign/cross';
import { rel, regionsOf, relationFactors, alive } from '../campaign/diplomacy';
import { headcount } from '../campaign/battle';
import { housing, foodOf } from '../campaign/sim';
import { RES_BY_ID } from '../data/resources';
import { ENGINES, ENGINE_ORDER, type EngineId } from '../data/siege';
import { SIEGE_WAR } from '../data/siegeWar';
import { walled, wallText } from '../campaign/walls';
import { engineText, foodDaysOf, insideDays, oddsReady, odds } from '../campaign/siege';

const rname = (id: string) => regionDef(id).name;

export interface CampaignMapHooks {
  /** 내 다른 지역으로 가기 (지금 지역을 저장하고 그 지역을 활성으로) */
  switchTo(region: string): void;
  /** 비활성 내 지역에서 출정 (지킴이에서 n명) */
  dispatch(from: string, n: number, target: string, commander: boolean): void;
  /** 보급 수레 (활성 지역 창고에서) */
  supply(to: string, rice: number): void;
  /** 머무는 부대로 공격 (자동 전투 / 직접 지휘) */
  assault(armyId: number, mode: 'auto' | 'live'): void;
  /** 머무는 부대로 포위 시작 · 포위당한 우리 고을에서 나가 싸우기 / 무기 태우기 */
  besiege(armyId: number): void;
  sortie(region: string, burn: boolean): void;
  /** 지금 보는 지역(실제 지도)에서 벌어지는 포위: 성 안 먹을 것 며칠치 · 무기 진척 글 (없으면 null) */
  liveSiege(): { days: number; text: string; p: number } | null;
  /** 열리고 닫힘 (입력 모드) */
  shown(on: boolean, map?: boolean): void;
  /** 그 고을 땅으로 카메라를 옮긴다 */
  look(region: string): void;
}

type Tab = 'region' | 'dip' | 'list' | 'letters' | 'reports' | 'army';

/**
 * 팔도 패널 (M · HUD [팔도 지도]): 지역·외교·목록·서찰·전투 보고·부대. 지도 자체는 땅 위 지도 보기가 맡고
 * (고을 표 korea/TownView · 부대 깃발 korea/ArmyView) 이 패널은 그 옆에 뜬다. 보는 동안에도 시간이 흐른다.
 */
export class CampaignMap {
  readonly el: HTMLElement;
  private side: HTMLElement;
  private top: HTMLElement;
  private sel: string | null = null;
  private selArmy: number | null = null;
  private tab: Tab = 'region';
  private acc = 0;
  /** 부대에게 목표를 찍는 중 */
  private picking = false;
  on = false;

  constructor(private cp: () => Campaign | null, private hooks: CampaignMapHooks) {
    const root = document.createElement('div');
    root.className = 'campaign-screen docked gone';
    root.innerHTML = `
      <div class="campaign-sheet hanji">
        <div class="campaign-top"></div>
        <div class="campaign-side"></div>
      </div>`;
    this.top = root.querySelector('.campaign-top') as HTMLElement;
    this.side = root.querySelector('.campaign-side') as HTMLElement;
    this.top.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-tab],[data-close]') as HTMLElement | null;
      if (!b) return;
      if (b.dataset.close != null) { this.hide(); return; }
      this.tab = b.dataset.tab as Tab;
      this.render();
    });
    this.side.addEventListener('click', (e) => this.onSide(e));
    this.side.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.out != null) { const o = this.side.querySelector('[data-outv]'); if (o) o.textContent = t.value; }
    });
    document.body.appendChild(root);
    this.el = root;
  }

  /** 이 지역 패널을 바로 연다 (땅 위 고을 이름표) */
  open(id: string) { if (this.on && this.picking) { this.clickRegion(id); return; } this.sel = id; this.selArmy = null; this.tab = 'region'; this.show(false); }
  openArmy(id: number) { this.selArmy = id; this.tab = 'army'; this.show(false); }
  get army() { return this.on ? this.selArmy : null; }
  show(map = true) { if (!this.cp()) return; this.on = true; this.el.classList.remove('gone'); this.sel ??= this.cp()!.c.active; this.render(); this.hooks.shown(true, map); }
  hide() { this.on = false; this.picking = false; this.el.classList.add('gone'); this.hooks.shown(false); }
  toggle() { if (this.on) this.hide(); else this.show(); }
  openTab(t: Tab) { this.tab = t; this.show(); }

  update(dt: number) {
    if (!this.on) return;
    this.acc += dt;
    if (this.acc < 0.5) return;
    this.acc = 0;
    this.render(true);
  }

  private clickRegion(id: string) {
    const cp = this.cp();
    if (this.picking && this.selArmy != null && cp) {
      const a = cp.c.armies.find((x) => x.id === this.selArmy);
      if (a) {
        const rs = cp.c.regions[id];
        const goal: Army['goal'] = rs.owner === a.owner ? (a.goal === 'supply' ? 'supply' : 'return') : 'attack';
        cp.order(a, id, goal);
      }
      this.picking = false;
      this.tab = 'army';
      this.render();
      return;
    }
    this.sel = id;
    this.tab = 'region';
    this.render();
  }

  private render(soft = false) {
    const cp = this.cp();
    if (!cp) return;
    const c = cp.c;
    const letters = c.letters.filter((l) => l.ask).length;
    this.top.innerHTML = `<b class="cm-title">팔도 지도</b><span class="cm-date">${dateText(c.last)}</span>
      <span class="cm-tabs">
        ${(['region', 'dip', 'list', 'letters', 'reports'] as Tab[]).map((t) => `<button class="dlg-btn small${this.tab === t ? ' primary' : ''}" data-tab="${t}">${{ region: '지역', dip: '외교', list: '지역 목록', letters: `서찰${letters ? ` (${letters})` : ''}`, reports: '전투 보고', army: '부대' }[t]}</button>`).join('')}
      </span><button class="dlg-btn small" data-close>닫기 (M)</button>`;
    if (soft && this.side.contains(document.activeElement) && (document.activeElement as HTMLElement).tagName === 'INPUT') return;
    this.side.innerHTML = this.tab === 'region' ? this.regionHtml(cp, this.sel ?? c.active)
      : this.tab === 'dip' ? this.dipHtml(cp) : this.tab === 'list' ? this.listHtml(cp)
        : this.tab === 'letters' ? this.lettersHtml(cp) : this.tab === 'reports' ? this.reportsHtml(cp) : this.armyHtml(cp);
  }

  /** 땅 위 고을 표에 붙는 글: 성벽 · 불안 · 포위(성 안 먹을 것 며칠치) · 우리와 전쟁 중 — 자세한 것은 아는 지역만 */
  note(rs: RegionSim): { text: string; title: string; war: boolean } {
    const cp = this.cp();
    if (!cp) return { text: '', title: '', war: false };
    const c = cp.c, known = this.known(cp, rs.id), out: string[] = [], tip: string[] = [], S = rs.siege;
    const live = rs.id === c.active ? this.hooks.liveSiege() : null;
    if (known && walled(rs)) tip.push(wallText(rs.wall));
    if (rs.unrest > 0.05) out.push('불안');
    if (live) { out.push(`포위 · 식량 ${Math.max(0, Math.floor(live.days))}일`); tip.push(live.text); }
    else if (S) { out.push(known ? `포위 · 식량 ${Math.max(0, Math.floor(insideDays(rs)))}일` : '포위'); if (known && S.note) tip.push(S.note); }
    return { text: out.map((q) => ` · ${q}`).join(''), title: tip.map((q) => `\n${q}`).join(''), war: !!rs.owner && rs.owner !== c.player && rel(c, c.player, rs.owner).state === 'war' };
  }
  /** 자세히 아는 지역: 내 땅 · 지금 지역 · 이웃 · 우리 부대가 있는 곳 */
  private known(cp: Campaign, id: string) {
    const c = cp.c;
    return c.regions[id].owner === c.player || id === c.active || c.armies.some((a) => a.owner === c.player && !a.route && a.at === id)
      || regionsOf(c, c.player).some((p) => adjacent(p.id, id));
  }

  // ── 옆 패널 ──
  private regionHtml(cp: Campaign, id: string): string {
    const c = cp.c, rs = c.regions[id], f = rs.owner ? c.factions[rs.owner] : null;
    const mine = rs.owner === c.player;
    const st = f ? STRATEGIES[f.strategy] : null;
    const food = foodOf(rs.res), days = food / Math.max(1, rs.pop * 0.52);
    const r = f && !mine ? rel(c, c.player, f.id) : null;
    const counts = new Map<string, number>();
    for (const b of rs.buildings) if (b.done) counts.set(b.defId, (counts.get(b.defId) ?? 0) + 1);
    const bnames: Record<string, string> = { gwana: '관아', umak: '움막', choga_house: '초가집', 'field:paddy': '논', 'field:dryfield': '밭', 'field:hwajeon': '화전', lumber_camp: '벌목장', quarry: '채석장', fishing_hut: '낚시터', hunting_lodge: '사냥막', granary: '식량 창고', storehouse: '자재 창고', seodang: '서당', yeonmujang: '연무장', clay_pit: '흙채취장', mine: '광산' };
    const blist = [...counts].map(([k, n]) => `${bnames[k] ?? k} ${n}`).join(' · ');
    const top = ['rice', 'wood', 'stone', 'fish', 'meat', 'veg'].map((k) => `${RES_BY_ID[k as keyof typeof RES_BY_ID]?.name ?? k} ${Math.round(rs.res[k as keyof typeof rs.res] ?? 0)}`).join(' · ');
    const known = this.known(cp, id);
    let acts = `<button class="dlg-btn" data-act="look">땅에서 보기</button>`;
    if (mine && id !== c.active) {
      acts += `<button class="dlg-btn primary" data-act="switch">이 지역으로 가기</button>`;
      if (rs.garrison >= ARMY.minSize) acts += this.dispatchForm(cp, rs);
    }
    if (mine && id === c.active) acts += `<p class="cm-hint">지금 다스리는 지역입니다. 병사 부대를 고르고 부대 패널의 [출정]으로 다른 지역에 보냅니다.</p>`;
    if (mine && id !== c.active && c.regions[c.active].owner === c.player) acts += `<button class="dlg-btn" data-act="supply">보급 수레 보내기 (쌀 ${ARMY.cartCap})</button>`;
    if (f && !mine) acts += r!.state === 'war' ? `<button class="dlg-btn" data-act="peace" data-f="${f.id}">화친 청하기</button>` : `<button class="dlg-btn" data-act="war" data-f="${f.id}">선전포고…</button>`;
    return `<h2 class="cm-h">${rname(id)}${id === c.active ? ' <small>(지금 여기)</small>' : ''}</h2>
      <div class="cm-row"><span>주인</span><b style="color:${f?.color ?? '#7a6a50'}">${f ? f.name + (mine ? ' (우리)' : '') : '주인 없는 고을'}</b></div>
      ${r ? `<div class="cm-row"><span>관계</span><b>${DIP_STATES[r.state].name} · ${Math.round(r.score)}</b></div>` : ''}
      ${st ? `<div class="cm-row"><span>성장 전략</span><span>${st.focus}</span></div>` : ''}
      ${f && !f.player ? `<div class="cm-row"><span>지금 목표</span><span>${f.goal}</span></div>` : ''}
      <div class="cm-row"><span>사람</span><b>${Math.round(rs.pop)}명${known ? ` / 집 ${housing(rs)}` : ''}</b></div>
      ${known ? `<div class="cm-row"><span>지킴이</span><b>${Math.round(rs.garrison)}명</b></div>
      <div class="cm-row"><span>먹을거리</span><span>${Math.round(food)} (약 ${Math.round(days)}일)</span></div>
      <div class="cm-row"><span>건물</span><span>${blist}</span></div>
      <div class="cm-row"><span>쌓인 것</span><span>${top}</span></div>
      ${rs.unrest > 0.02 ? `<div class="cm-row"><span>민심</span><span>불안 ${Math.round(rs.unrest * 100)}% (생산 줄어듦)</span></div>` : ''}
      <div class="cm-row"><span>관아</span><span>내구도 ${Math.round(rs.hallHp * 100)}%</span></div>
      <div class="cm-row"><span>성벽</span><span>${wallText(rs.wall)}</span></div>
      ${this.siegeHtml(cp, rs)}` : `<p class="cm-hint">멀리 있어 자세한 것은 모릅니다 (이웃 지역만 보입니다)</p>`}
      ${traitsOf(id).passDefense > 1 ? `<div class="cm-row"><span>고갯길</span><span>지키는 쪽 힘 +${Math.round((traitsOf(id).passDefense - 1) * 100)}%</span></div>` : ''}
      <div class="cm-row"><span>길</span><span>${cp.waysText(id).join('<br>')}</span></div>
      <div class="cm-acts">${acts}</div>`;
  }
  /** 포위 상황 (지역 패널 · 부대 패널이 같이 쓴다) */
  private siegeHtml(cp: Campaign, rs: RegionSim): string {
    const c = cp.c, S = rs.siege;
    const live = rs.id === c.active ? this.hooks.liveSiege() : null;
    if (live) return `<div class="cm-siegebox"><b>공성 중</b><div class="cm-row"><span>성 안 먹을 것</span><b>${Math.floor(live.days)}일치</b></div><div class="cm-row"><span>공성 무기</span><span>${live.text}</span></div></div>`;
    if (!S) return '';
    const a = c.armies.find((x) => x.id === S.army), mine = S.by === c.player, ours = rs.owner === c.player;
    const o = a ? odds(c, cp.sideOf(a), rs, { engines: S.engines, fill: S.fill, men: headcount(a.units) }) : 0;
    const has = (k: EngineId) => !ENGINES[k].soon && (!ENGINES[k].tech || !!c.factions[c.player]?.tech.includes(ENGINES[k].tech!));
    const next = S.queue.length ? `${ENGINES[S.queue[0]].name} ${Math.round(S.p * 100)}%${S.queue.length > 1 ? ` · 뒤에 ${S.queue.slice(1).map((k) => ENGINES[k].name).join('·')}` : ''}` : '없음';
    return `<div class="cm-siegebox"><b>포위 ${Math.floor(c.last - S.since)}일째</b> — ${c.factions[S.by]?.name ?? S.by} ${a ? Math.round(headcount(a.units)) : 0}명
      <div class="cm-row"><span>성 안 먹을 것</span><b>${insideDays(rs) < 0.5 ? `떨어짐 (${Math.floor(S.hunger)}일째 굶주림)` : `${Math.floor(insideDays(rs))}일치`}</b></div>
      ${a && (mine || ours) ? `<div class="cm-row"><span>공격군 군량</span><span>약 ${Math.floor(foodDaysOf(a, 1 - SIEGE_WAR.forage))}일치 (성 밖에서 구해 먹음 포함)</span></div>` : ''}
      <div class="cm-row"><span>만든 무기</span><span>${engineText(S)}</span></div>
      <div class="cm-row"><span>만드는 중</span><span>${next}</span></div>
      ${rs.wall?.moat ? `<div class="cm-row"><span>해자 메움</span><span>${Math.round(S.fill * 100)}%</span></div>` : ''}
      <div class="cm-row"><span>${mine ? '이길 셈' : '적의 이길 셈'}</span><b>${o.toFixed(2)} ${o >= SIEGE_WAR.assaultReady ? '(칠 만함)' : o >= SIEGE_WAR.assaultLast ? '(아슬아슬)' : '(어려움)'}</b></div>
      ${mine ? `<div class="cm-acts">${ENGINE_ORDER.filter(has).map((k) => `<button class="dlg-btn small" data-act="mk" data-k="${k}" data-r="${rs.id}" title="${ENGINES[k].desc}">+ ${ENGINES[k].name}</button>`).join('')}</div>
        <div class="cm-acts"><button class="dlg-btn primary" data-act="sg-live" data-r="${rs.id}">직접 지휘로 총공격</button><button class="dlg-btn" data-act="sg-auto" data-r="${rs.id}">자동 전투로 총공격</button><button class="dlg-btn" data-act="sg-lift" data-r="${rs.id}">포위를 푼다</button></div>` : ''}
      ${ours ? `<div class="cm-acts"><button class="dlg-btn" data-act="sg-sortie" data-r="${rs.id}">성문을 열고 나가 싸운다</button><button class="dlg-btn" data-act="sg-burn" data-r="${rs.id}">밤에 나가 무기를 태운다</button></div>
        <p class="cm-hint">다른 지역에서 이리로 출정시키면 원군이 되어 진을 앞뒤에서 칩니다. [이 지역으로 가기]로 직접 지킬 수도 있습니다.</p>` : ''}</div>`;
  }
  private dispatchForm(cp: Campaign, rs: RegionSim) {
    const c = cp.c;
    const targets = REGIONS.filter((r) => r.id !== rs.id);
    return `<div class="cm-form"><b>출정 (지킴이 ${Math.floor(rs.garrison)}명)</b>
      <label>병사 <input type="range" min="${ARMY.minSize}" max="${Math.floor(rs.garrison)}" value="${Math.floor(rs.garrison)}" data-out><b data-outv>${Math.floor(rs.garrison)}</b></label>
      <label>목표 <select data-target>${targets.map((r) => `<option value="${r.id}">${r.name}${c.regions[r.id].owner ? ` (${c.factions[c.regions[r.id].owner!]?.name})` : ' (주인 없음)'}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" data-cmdr> 지휘관을 붙인다 (빠르기·사기)</label>
      <button class="dlg-btn" data-act="dispatch">출정</button></div>`;
  }
  private dipHtml(cp: Campaign): string {
    const c = cp.c;
    const rows = alive(c).filter((f) => !f.player).map((f) => {
      const r = rel(c, c.player, f.id), fx = relationFactors(c, c.player, f.id);
      const parts = fx.parts.map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${Math.round(v)}`).join(' · ');
      const until = r.state === 'truce' && r.until ? ` (${Math.ceil((r.until - c.last) / CAMPAIGN.year * 10) / 10}년 남음)` : '';
      return `<div class="cm-dip"><div class="cm-dip-h"><b style="color:${f.color}">${f.name}</b><span class="cm-state ${r.state}">${DIP_STATES[r.state].name}${until}</span><b>${Math.round(r.score)}</b></div>
        <div class="cm-dip-p">${parts}</div>
        <div class="cm-dip-p">땅 ${regionsOf(c, f.id).map((x) => rname(x.id)).join('·')} · 전쟁 피로 ${Math.round(f.weary)}</div>
        <div class="cm-acts">${r.state === 'war' ? `<button class="dlg-btn small" data-act="peace" data-f="${f.id}">화친 청하기</button>` : `<button class="dlg-btn small" data-act="war" data-f="${f.id}">선전포고…</button>`}
        <button class="dlg-btn small" disabled title="준비 중">교류 (준비 중)</button></div></div>`;
    }).join('');
    return `<h2 class="cm-h">외교</h2><p class="cm-hint">관계 점수는 −100 ~ 100. 국경·확장·힘 차이·원한·도발·같은 적·성향·오랜 평화가 날마다 조금씩 움직입니다. 도적·왜구는 외교 대상이 아닙니다.</p>${rows || '<p>남은 세력이 없습니다</p>'}`;
  }
  private listHtml(cp: Campaign): string {
    const c = cp.c;
    const mine = regionsOf(c, c.player);
    const rows = mine.map((rs) => `<div class="cm-dip"><div class="cm-dip-h"><b>${rname(rs.id)}</b>${rs.id === c.active ? '<span class="cm-state peace">지금 여기</span>' : `<button class="dlg-btn small" data-act="go" data-r="${rs.id}">가기</button>`}</div>
      <div class="cm-dip-p">사람 ${Math.round(rs.pop)} · 지킴이 ${Math.round(rs.garrison)} · 먹을거리 ${Math.round(foodOf(rs.res))} · 나무 ${Math.round(rs.res.wood ?? 0)} · 돌 ${Math.round(rs.res.stone ?? 0)}${rs.unrest > 0.02 ? ` · 불안 ${Math.round(rs.unrest * 100)}%` : ''}</div></div>`).join('');
    const log = c.log.slice(0, 18).map((l) => `<li><small>${dateText(l.day)}</small> ${l.text}</li>`).join('');
    return `<h2 class="cm-h">우리 지역 (${mine.length}/9)</h2>${rows}<h3 class="cm-h3">소식</h3><ul class="cm-log">${log}</ul>`;
  }
  private lettersHtml(cp: Campaign): string {
    const c = cp.c;
    if (!c.letters.length) return '<h2 class="cm-h">서찰</h2><p class="cm-hint">받은 서찰이 없습니다</p>';
    return `<h2 class="cm-h">서찰</h2>${c.letters.slice().reverse().map((l) => `<div class="cm-letter hanji"><div class="cm-letter-h">${c.factions[l.from]?.name ?? l.from} · <small>${dateText(l.day)}</small></div><p>${l.text}</p>
      <div class="cm-acts">${l.ask ? `<button class="dlg-btn primary small" data-act="yes" data-l="${l.id}">받아들인다</button><button class="dlg-btn small" data-act="no" data-l="${l.id}">물리친다</button>` : `<button class="dlg-btn small" data-act="read" data-l="${l.id}">읽음</button>`}</div></div>`).join('')}`;
  }
  private reportsHtml(cp: Campaign): string {
    const c = cp.c;
    if (!c.reports.length) return '<h2 class="cm-h">전투 보고</h2><p class="cm-hint">아직 전투가 없습니다</p>';
    return `<h2 class="cm-h">전투 보고</h2>${c.reports.slice(0, 12).map((r) => `<div class="cm-letter hanji"><div class="cm-letter-h">${r.where} · <small>${dateText(r.day)}</small></div>
      <p>${r.text}</p><div class="cm-dip-p">${c.factions[r.a]?.name ?? r.a} ${r.aStart}명 중 ${r.aLoss}명 잃음 · ${c.factions[r.b]?.name ?? (r.b || '고을 지킴이')} ${r.bStart}명 중 ${r.bLoss}명 잃음</div></div>`).join('')}`;
  }
  private armyHtml(cp: Campaign): string {
    const c = cp.c, a = c.armies.find((x) => x.id === this.selArmy);
    if (!a) return '<h2 class="cm-h">부대</h2><p class="cm-hint">지도에서 부대 깃발을 누르세요</p>';
    const mine = a.owner === c.player;
    const n = headcount(a.units);
    const units = Object.entries(a.units).map(([u, k]) => `${UNITS[u]?.name ?? u} ${Math.round(k)}`).join(' · ');
    const where = a.route ? `${rname(a.from!)} → ${rname(a.to!)} (${legOf(a)?.name ?? '길 위'}, ${Math.round(a.t! * 100)}%${` · 지금 ${rname(a.at)} 땅`})` : rname(a.at);
    const goal = { attack: '공격', return: '돌아가기', hold: '머물기', supply: '보급', siege: '포위' }[a.goal];
    // 지금 건너는 강 · 앞으로 건널 곳
    const way = marchOf(a), now = a.over && way?.cross.find((q) => q.i === a.over!.i), left = way && { ...way, cross: way.cross.filter((q) => way.day[q.i] > a.t! * way.days + 1e-4 && q !== now) };
    const river = `${now ? overText(a.over!, now, c.cross?.find((b) => b.id === a.over!.id)?.kind) : ''}${left?.cross.length ? `${now ? '<br>앞으로 ' : ''}${crossList(left)}` : ''}`;
    const others = c.armies.filter((b) => b !== a && b.owner === a.owner && !b.route && !a.route && b.at === a.at);
    return `<h2 class="cm-h">부대 <small style="color:${c.factions[a.owner]?.color}">${c.factions[a.owner]?.name}</small></h2>
      <div class="cm-row"><span>병사</span><b>${Math.round(n)}명</b></div><div class="cm-row"><span>병종</span><span>${units}</span></div>
      ${mine ? `<div class="cm-row"><span>군량</span><span>${Math.round(a.food)} (약 ${Math.floor(a.food / Math.max(0.1, n * ARMY.ration))}일)</span></div>
      <div class="cm-row"><span>사기</span><span>${Math.round(a.morale * 100)}%</span></div><div class="cm-row"><span>지휘관</span><span>${a.commander ?? '없음'}</span></div>
      ${a.wood ? `<div class="cm-row"><span>통나무</span><span>${Math.round(a.wood)} (임시 다리)</span></div>` : ''}` : ''}
      <div class="cm-row"><span>있는 곳</span><span>${where}</span></div>
      ${river ? `<div class="cm-row"><span>강</span><span>${river}</span></div>` : ''}
      <div class="cm-row"><span>목적</span><span>${goal}${a.target ? ` · ${rname(a.target)}` : ''}</span></div>
      ${mine ? `<div class="cm-acts"><button class="dlg-btn${this.picking ? ' primary' : ''}" data-act="pick">${this.picking ? '지도에서 목표를 누르세요' : '목표 바꾸기'}</button>
        <button class="dlg-btn" data-act="home">돌아가기</button>
        ${n >= ARMY.minSize * 2 && !a.route ? '<button class="dlg-btn" data-act="split">반으로 나누기</button>' : ''}
        ${others.length ? '<button class="dlg-btn" data-act="merge">같은 곳 부대와 합치기</button>' : ''}
        ${!a.route && c.regions[a.at].owner !== a.owner && (!c.regions[a.at].owner || rel(c, a.owner, c.regions[a.at].owner!).state === 'war') ? `<button class="dlg-btn primary" data-act="live">직접 지휘</button><button class="dlg-btn" data-act="auto">자동 전투</button>${walled(c.regions[a.at]) && !c.regions[a.at].siege ? '<button class="dlg-btn primary" data-act="siege">포위</button>' : ''}` : ''}</div>
        ${!a.route && walled(c.regions[a.at]) && c.regions[a.at].owner !== a.owner && !c.regions[a.at].siege ? `<p class="cm-hint">성벽: ${wallText(c.regions[a.at].wall)}<br>이길 셈 — 지금 ${odds(c, cp.sideOf(a), c.regions[a.at], { engines: {}, fill: 0, men: n }).toFixed(2)} · 공성 무기를 갖추면 ${oddsReady(c, cp.sideOf(a), c.regions[a.at]).toFixed(2)}</p>` : ''}` : ''}
      ${a.goal === 'siege' ? this.siegeHtml(cp, c.regions[a.at]) : ''}`;
  }

  private onSide(e: Event) {
    const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    const cp = this.cp();
    if (!b || !cp) return;
    const c = cp.c;
    const act = b.dataset.act!;
    if (act === 'look' && this.sel) { this.hooks.look(this.sel); return; }
    if (act === 'switch' && this.sel) { this.hooks.switchTo(this.sel); return; }
    if (act === 'go' && b.dataset.r) { this.hooks.switchTo(b.dataset.r); return; }
    if (act === 'dispatch' && this.sel) {
      const n = Number((this.side.querySelector('[data-out]') as HTMLInputElement).value);
      const t = (this.side.querySelector('[data-target]') as HTMLSelectElement).value;
      const cm = (this.side.querySelector('[data-cmdr]') as HTMLInputElement).checked;
      this.hooks.dispatch(this.sel, n, t, cm);
    }
    if (act === 'supply' && this.sel) this.hooks.supply(this.sel, ARMY.cartCap);
    if (act === 'war' && b.dataset.f) this.warDialog(cp, b.dataset.f);
    if (act === 'peace' && b.dataset.f) {
      const ok = cp.playerOfferPeace(b.dataset.f);
      if (!ok) cp.log(`${jo(c.factions[b.dataset.f]?.name ?? '', '이')} 화친 제안을 물리쳤습니다`);
    }
    if ((act === 'yes' || act === 'no' || act === 'read') && b.dataset.l) cp.answer(Number(b.dataset.l), act === 'yes');
    const a = c.armies.find((x) => x.id === this.selArmy);
    if (a && (act === 'live' || act === 'auto')) { this.hooks.assault(a.id, act); if (act === 'live') return; }
    const rs = b.dataset.r ? c.regions[b.dataset.r] : undefined, S = rs?.siege;
    if (a && act === 'siege') this.hooks.besiege(a.id);
    if (rs && S && act === 'mk') cp.queueEngine(rs, b.dataset.k as EngineId);
    if (rs && S && (act === 'sg-live' || act === 'sg-auto')) { this.hooks.assault(S.army, act === 'sg-live' ? 'live' : 'auto'); if (act === 'sg-live') return; }
    if (rs && S && act === 'sg-lift') cp.liftSiege(rs, '우리 부대가 진을 거두었습니다');
    if (rs && S && (act === 'sg-sortie' || act === 'sg-burn')) this.hooks.sortie(rs.id, act === 'sg-burn');
    if (a && act === 'pick') this.picking = !this.picking;
    if (a && act === 'home') { const h = regionsOf(c, a.owner).sort((x, y) => (x.id === c.active ? -1 : y.id === c.active ? 1 : 0))[0]; if (h) cp.order(a, h.id, 'return'); }
    if (a && act === 'split') {
      const half: Record<string, number> = {};
      for (const [k, v] of Object.entries(a.units)) { half[k] = Math.floor(v / 2); a.units[k] = v - half[k]; }
      const food = a.food / 2, wood = (a.wood ?? 0) / 2; a.food -= food; if (a.wood) a.wood -= wood;
      const nb = cp.raiseArmy(a.owner, a.at, half, food, 'hold', undefined, undefined, a.pos, wood);
      nb.morale = a.morale;
      this.selArmy = nb.id;
    }
    if (a && act === 'merge') {
      for (const b2 of c.armies.filter((x) => x !== a && x.owner === a.owner && !x.route && x.at === a.at)) {
        for (const [k, v] of Object.entries(b2.units)) a.units[k] = (a.units[k] ?? 0) + v;
        a.food += b2.food; if (b2.wood) a.wood = (a.wood ?? 0) + b2.wood; a.morale = (a.morale + b2.morale) / 2; a.commander ??= b2.commander;
        c.armies = c.armies.filter((x) => x !== b2);
      }
    }
    this.render();
  }

  private warDialog(cp: Campaign, target: string) {
    const c = cp.c;
    const sug = cp.suggestReason(target);
    const opts = DIPLOMACY.reasons.map((r) => `<option value="${r.id}"${r.id === sug ? ' selected' : ''}>${r.name} — ${r.text}${r.id === sug ? ' (명분 있음)' : ''}</option>`).join('');
    const box = document.createElement('div');
    box.className = 'cm-war-box';
    box.innerHTML = `<p><b>${c.factions[target]?.name}</b>에 선전포고합니다.</p>
      <label>명분 <select>${sug ? '' : '<option value="">(명분 없음 — 모든 세력의 관계가 나빠짐)</option>'}${opts}</select></label>
      <p class="cm-hint">명분이 없으면 상대 관계 ${DIPLOMACY.noReasonPenalty.target}, 다른 세력 모두 ${DIPLOMACY.noReasonPenalty.others}. 지금 맞는 명분: ${sug ? DIPLOMACY.reasons.find((r) => r.id === sug)?.name : '없음'}</p>`;
    import('./Dialog').then(({ dialog }) => dialog({
      title: '선전포고', body: box, buttons: [
        { label: '그만둔다' },
        { label: '선전포고', primary: true, onClick: () => { const v = (box.querySelector('select') as HTMLSelectElement).value; cp.playerDeclare(target, v && v === sug ? v : null); this.render(); } },
      ],
    }));
  }
}
