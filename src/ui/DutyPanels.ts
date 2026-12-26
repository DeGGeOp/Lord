import type { FactionController } from '../systems/FactionController';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { isChild } from '../systems/People';
import { personName } from '../data/households';
import { MILITARY } from '../data/military';
import { SCHOOL } from '../data/school';
import { EDUCATION } from '../data/education';
import { classOf, className } from '../data/classes';

const EFFECT_NAME: Record<string, string> = { taxLeak: '세금 덜 샘', taxSpeed: '세금 빨리', immigration: '이주 늘림', store: '관아 창고 늘림', records: '호적 정리', study: '학업' };
import { classBadge } from './LandUI';
import { unitDef } from '../data/units';
import type { SchoolSystem } from '../systems/SchoolSystem';
import type { MilitarySystem } from '../systems/MilitarySystem';
import type { ExamSystem } from '../systems/ExamSystem';
import type { OfficeSystem } from '../systems/OfficeSystem';
import { EXAM, JUNGIN_RULES } from '../data/education';
import { TAX_LEAK } from '../data/offices';
import { HEAD_SVG } from './WorkerSlots';

/**
 * 건물 패널에 덧붙는 칸: 서당(훈장·학생·학업·하루 학식) · 연무장(관아 산하·부속 건물·훈련생·교관·부대).
 * 누르는 단추는 data-x-act — main이 받아 SchoolSystem / FactionController 명령으로 넘긴다.
 */
export class DutyPanels {
  /** 건물마다 고른 칸 (관아: 'main' | 'office') · 관직 후보 목록을 연 자리 */
  private tab = new Map<number, string>();
  private picking = new Map<number, string | undefined>();
  exams?: ExamSystem;
  offices?: OfficeSystem;
  constructor(private cmd: FactionController, private state: GameState, private school: SchoolSystem, private mil: MilitarySystem, private progress: (b: BuildingState) => number) {}

  /** 패널 단추 (관직 칸) — 처리했으면 true */
  click(d: DOMStringMap, b: BuildingState): string | null | false {
    const O = this.offices;
    switch (d.xAct) {
      case 'tab': this.tab.set(b.uid, d.xId ?? 'main'); return null;
      case 'opick': this.picking.set(b.uid, this.picking.get(b.uid) === d.xO ? undefined : d.xO); return null;
      case 'office': if (!O || d.xO == null || d.xId == null) return null; this.picking.set(b.uid, undefined); return this.cmd.assignOffice(b.uid, d.xO, Number(d.xId));
      case 'unoffice': if (O && d.xId != null) this.cmd.leaveOffice(Number(d.xId)); return null;
    }
    return false;
  }

  private u(id: number | undefined) { return id == null ? undefined : this.state.units.find((q) => q.id === id); }
  private name(u: UnitStateData) {
    const h = u.household != null ? this.state.households.find((x) => x.id === u.household) : undefined;
    return personName(u.id, u.sex, u.surname ?? h?.surname, u.given);
  }

  html(b: BuildingState): string {
    const def = Registry.building(b.defId);
    if (def.role.type === 'school') return this.schoolHtml(b);
    if (this.offices && this.offices.officesOf(b).length && b.status === 'complete') return this.hallHtml(b);
    if (def.training) return this.campHtml(b);
    if (def.annexOf && b.parent != null) {
      const p = this.state.building(b.parent);
      return p ? `<div class="bp-row"><span>딸린 곳</span><span>${Registry.building(p.defId).name}의 부속 건물</span></div>` : '';
    }
    return '';
  }

  private schoolHtml(b: BuildingState): string {
    const def = Registry.building(b.defId);
    const sc = b.school ?? { students: [] };
    void def;
    const max = this.school.capacity(b);
    const t = this.u(sc.teacher);
    const per = this.school.dailyEstimate();
    const sn = this.school.seasonIndex();
    const rows = sc.students.map((id) => {
      const s = this.u(id);
      if (!s) return '';
      const h = s.household != null ? this.state.households.find((x) => x.id === s.household) : undefined;
      const st = s.study ?? 0, frac = Math.min(1, st / EDUCATION.graduate);
      const fee = this.school.fee(s);
      const pay = fee > 0 ? (sc.paid?.[id] === sn ? ` · 수업료 냄(쌀 ${fee})` : ` · <b class="warn">수업료 아직</b>`) : '';
      const state = this.school.absent(s) ? ' · <b class="warn">결석 (집 농사)</b>' : this.school.isSeated(id) ? ' · 공부 중' : '';
      return `<li>${classBadge(classOf(h?.class))} ${this.name(s)} · ${Math.floor(s.age ?? 0)}살${state}${pay} <button class="btn sm" data-x-act="unstudent" data-x-id="${id}">빼기</button>
        <div class="bar study"><i style="width:${frac * 100}%"></i></div><div class="bp-sub">학업 ${st.toFixed(1)} / ${EDUCATION.graduate} · 수료까지 ${Math.max(0, EDUCATION.graduate - st).toFixed(1)}</div></li>`;
    }).join('');
    const unpaid = Object.entries(sc.unpaid ?? {}).filter(([, v]) => v === sn).map(([id]) => this.u(Number(id))).filter((u): u is UnitStateData => !!u);
    const cand = this.school.candidates(b).slice(0, 6).map((c) => `<button class="btn sm" data-x-act="student" data-x-id="${c.id}">${this.name(c)} ${Math.floor(c.age ?? 0)}살</button>`).join(' ');
    const tc = t ? '' : this.school.candidates(b, true).slice(0, 4).map((c) => `<button class="btn sm" data-x-act="teacher" data-x-id="${c.id}">${this.name(c)}</button>`).join(' ');
    return `<div class="bp-sec">서당</div>
      <div class="bp-row"><span>훈장</span><span>${t ? `${this.name(t)} <button class="btn sm" data-x-act="unteacher">내보내기</button>` : `<b class="warn">없음 — 학식이 쌓이지 않음</b>`}</span></div>
      ${tc ? `<div class="bp-row"><span></span><span>${tc}</span></div>` : ''}
      <div class="bp-row"><span>학생</span><span>${sc.students.length}/${max} · 지금 공부 ${this.school.studying(b)}명</span></div>
      <ul class="bp-list">${rows || '<li class="muted">아직 없음 (반경 안 양반·중인·상민 사내아이가 자동으로 들어온다 — 정원이 차면 양반 → 중인 → 상민)</li>'}</ul>
      ${unpaid.length ? `<div class="bp-sub warn">수업료를 못 내 이번 계절 쉬는 아이: ${unpaid.map((u) => this.name(u)).join(' · ')}</div>` : ''}
      ${cand && sc.students.length < max ? `<div class="bp-row"><span>더하기</span><span>${cand}</span></div>` : ''}
      <div class="bp-row"><span>하루 학식</span><span><b>${per.toFixed(1)}</b> (학생 × ${SCHOOL.perStudent} × 훈장 ${SCHOOL.teacherBonus}) · 어제 ${this.school.yesterday.toFixed(1)}</span></div>
      <div class="bp-row"><span>자동 입학</span><span><button class="btn sm${sc.manual ? '' : ' on'}" data-x-act="automode">${sc.manual ? '끔' : '켬'}</button></span></div>`;
  }

  /** 관아: [개요] [관직] 칸 — 관직 칸은 자리(머리 아이콘)·후보·까닭 · 잡과 일정 */
  private hallHtml(b: BuildingState): string {
    const tab = this.tab.get(b.uid) ?? 'main';
    const tabs = `<div class="bp-tabs"><button class="btn sm${tab === 'main' ? ' on' : ''}" data-x-act="tab" data-x-id="main">개요</button><button class="btn sm${tab === 'office' ? ' on' : ''}" data-x-act="tab" data-x-id="office">관직</button></div>`;
    const ex = this.examHtml();
    if (tab !== 'office') return `${tabs}${ex}`;
    const O = this.offices!;
    const pick = this.picking.get(b.uid);
    const secs = O.officesOf(b).map((o) => {
      if (!o.ready) return `<div class="bp-row muted"><span>${o.name}</span><span>준비 중 — ${o.desc}</span></div>`;
      const max = O.slots(o), hs = O.holders(b, o.id);
      const icons: string[] = [];
      for (let i = 0; i < max; i++) {
        const u = hs[i];
        if (u) icons.push(`<button class="wslot on" data-x-act="unoffice" data-x-id="${u.id}" title="${this.name(u)} · ${Math.floor(u.age ?? 0)}살 · 눌러서 내보내기">${HEAD_SVG}</button>`);
        else icons.push(`<button class="wslot" data-x-act="opick" data-x-o="${o.id}" title="사람 고르기">${HEAD_SVG}</button>`);
      }
      const names = hs.map((u) => `${classBadge(classOf(this.hh(u)?.class))} ${this.name(u)}${u.duty === 'office' ? ' · 대청에서 일함' : ''}`).join('<br>');
      const cands = O.candidates(b, o);
      const list = pick === o.id ? (cands.length ? `<div class="lpick">${cands.slice(0, 10).map((c) => `<button class="btn lpick-row" data-x-act="office" data-x-o="${o.id}" data-x-id="${c.id}"><span>${this.name(c)}</span><span>${Math.floor(c.age ?? 0)}살</span><span class="muted">${(c.study ?? 0) > 0 ? '학업 ' + (c.study ?? 0).toFixed(0) : ''}</span></button>`).join('')}</div>`
        : `<div class="bp-sub bp-full">맡을 수 있는 사람이 없다 — ${O.whyNone(o)}</div>`) : '';
      const eff = Object.entries(o.effects).filter(([, v]) => v).map(([k]) => EFFECT_NAME[k] ?? k).join(' · ');
      return `<div class="bp-row"><span><b>${o.name}</b></span><span class="muted">${o.classes.map(className).join('·')}${o.exam ? ' · 잡과 합격' : ''}</span></div>
        <div class="bp-sub">${o.desc}${eff ? ` — ${eff}` : ''}</div>
        <div class="wslots"><div class="wrow"><span class="wicons">${icons.join('')}</span></div><div class="wcount">${hs.length} / ${max}자리</div></div>
        ${names ? `<div class="bp-sub">${names}</div>` : ''}${list}`;
    }).join('');
    const leak = O.taxLeak(), fast = O.taxFast();
    const sum = `<div class="bp-row"><span>향리 효과</span><span>세금 새는 몫 ${Math.round(leak * 100)}% (기본 ${Math.round(TAX_LEAK.base * 100)}%) · 곧장 창고로 ${Math.round(fast * 100)}% · 이주 ×${O.immigrationMul().toFixed(2)} · 임시 창고 +${Math.round(O.storeBonus())}</span></div>`;
    return `${tabs}<div class="bp-sec">관직</div>${secs}${sum}${ex}`;
  }

  private hh(u: UnitStateData) { return u.household != null ? this.state.households.find((x) => x.id === u.household) : undefined; }

  /** 잡과 일정 (관아 패널) */
  private examHtml(): string {
    const E = this.exams;
    if (!E) return '';
    if (E.rule() === 'graduate') return `<div class="bp-row"><span>잡과</span><span>규칙 '${JUNGIN_RULES.graduate.name}' — 시험 없이 수료자가 어른이 되면 중인</span></div>`;
    const last = this.state.exam.last;
    const lastTxt = last ? ` · 지난번 합격 ${last.passed.length} / 응시 ${last.passed.length + last.failed.length}` : '';
    return `<div class="bp-row"><span>다음 잡과</span><span>${E.running() ? '<b>지금 치르는 중</b>' : `${Math.ceil(E.daysLeft())}일 뒤`} · 볼 수 있는 사람 ${E.candidates().length}명${lastTxt}</span></div>
      <div class="bp-sub muted">해마다 가을, 관아 마당 · 서당 수료(또는 생도 학업 ${EXAM.apprenticeStudy}) · 성인 남자 상민·중인</div>`;
  }

  private campHtml(b: BuildingState): string {
    const def = Registry.building(b.defId);
    const T = def.training!;
    const c = b.camp ?? { trainees: [], annexes: [] };
    const parent = def.nearBuilding ? this.state.buildings.filter((x) => x.defId === def.nearBuilding!.defId).sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))[0] : undefined;
    const ann = (def.annexes ?? []).map((a, i) => {
      const ab = this.state.building(c.annexes[i]);
      const st = !ab ? (i === c.annexes.length && b.status === 'complete' ? '곧 착공' : '대기') : ab.status === 'complete' ? '완공' : `짓는 중 ${Math.round(this.progress(ab) * 100)}%`;
      return `${Registry.building(a.defId).name} ${st}`;
    }).join(' · ');
    const ins = this.u(c.instructor);
    const days = this.mil.trainDays(T.unit);
    const rows = c.trainees.map((id) => {
      const s = this.u(id);
      if (!s) return '';
      return `<li>${this.name(s)} · ${Math.floor(s.age ?? 0)}살 · 훈련 ${Math.round((s.trained ?? 0) * 100)}% <button class="btn sm" data-x-act="untrain" data-x-id="${id}">빼기</button></li>`;
    }).join('');
    const ready = b.status === 'complete';
    const cand = ready && c.trainees.length < T.maxTrainees ? this.mil.candidates(b.uid).slice(0, 6).map((u) => `<button class="btn sm" data-x-act="train" data-x-id="${u.id}">${this.name(u)} ${Math.floor(u.age ?? 0)}살</button>`).join(' ') : '';
    const icand = ready && !ins ? this.mil.candidates(b.uid, true).slice(0, 4).map((u) => `<button class="btn sm" data-x-act="instructor" data-x-id="${u.id}">${this.name(u)}</button>`).join(' ') : '';
    const squads = this.state.squads.filter((s) => s.camp === b.uid);
    const sq = squads.map((s) => {
      const mem = s.members.map((id) => this.u(id)).filter((u): u is UnitStateData => !!u);
      const mor = mem.length ? mem.reduce((a, u) => a + (u.soldier?.morale ?? 0), 0) / mem.length : 0;
      return `<li>${unitDef(s.unit).name} 부대 ${s.id} · ${mem.length}명 · 사기 ${Math.round(mor)} ${mem.slice(0, 3).map((u) => `<button class="btn sm" data-x-act="disband" data-x-id="${u.id}" title="포졸을 마을 사람으로 돌려보낸다">${this.name(u)} 해산</button>`).join(' ')}${mem.length > 3 ? ' …' : ''}</li>`;
    }).join('');
    const cost = Object.entries(MILITARY.cost.train).map(([r, v]) => `${r === 'wood' ? '목재' : r} ${v}`).join(' · ');
    return `<div class="bp-sec">연무장</div>
      <div class="bp-row"><span>소속</span><span>${parent ? `${Registry.building(parent.defId).name} 산하` : '<b class="warn">관아 없음</b>'}</span></div>
      <div class="bp-row"><span>부속 건물</span><span>${ann || '-'}</span></div>
      <div class="bp-row"><span>교관</span><span>${ins ? `${this.name(ins)} <button class="btn sm" data-x-act="uninstructor">내보내기</button>` : '<b class="warn">없음 — 훈련이 느림</b>'}</span></div>
      ${icand ? `<div class="bp-row"><span></span><span>${icand}</span></div>` : ''}
      <div class="bp-row"><span>훈련생</span><span>${c.trainees.length}/${T.maxTrainees} · 훈련 기간 ${days.toFixed(1)}일 · 1명당 ${cost} · 하루 식량 ${MILITARY.cost.upkeep}/명</span></div>
      <ul class="bp-list">${rows || `<li class="muted">${ready ? '아래에서 훈련생을 고르세요 (성인 남자 · 양반 제외)' : '연무장이 다 지어지면 훈련생을 받는다'}</li>`}</ul>
      ${cand ? `<div class="bp-row"><span>더하기</span><span>${cand}</span></div>` : ''}
      <div class="bp-sec">부대</div>
      <ul class="bp-list">${sq || '<li class="muted">아직 없음</li>'}</ul>`;
  }
}

export const isAdultMale = (u: UnitStateData) => !isChild(u) && (u.sex ?? 'm') === 'm';
