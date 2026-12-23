import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { isChild } from '../systems/People';
import { personName } from '../data/households';
import { MILITARY } from '../data/military';
import { SCHOOL } from '../data/school';
import { unitDef } from '../data/units';
import type { SchoolSystem } from '../systems/SchoolSystem';
import type { MilitarySystem } from '../systems/MilitarySystem';

/**
 * 건물 패널에 덧붙는 칸: 서당(훈장·학생·학업·하루 학식) · 연무장(관아 산하·부속 건물·훈련생·교관·부대).
 * 누르는 단추는 data-x-act — main이 받아 SchoolSystem / FactionController 명령으로 넘긴다.
 */
export class DutyPanels {
  constructor(private state: GameState, private school: SchoolSystem, private mil: MilitarySystem, private progress: (b: BuildingState) => number) {}

  private u(id: number | undefined) { return id == null ? undefined : this.state.units.find((q) => q.id === id); }
  private name(u: UnitStateData) {
    const h = u.household != null ? this.state.households.find((x) => x.id === u.household) : undefined;
    return personName(u.id, u.sex, u.surname ?? h?.surname, u.given);
  }

  html(b: BuildingState): string {
    const def = Registry.building(b.defId);
    if (def.role.type === 'school') return this.schoolHtml(b);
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
    const max = def.attendance?.maxStudents ?? 8;
    const t = this.u(sc.teacher);
    const per = this.school.dailyEstimate();
    const rows = sc.students.map((id) => {
      const s = this.u(id);
      if (!s) return '';
      const days = (s.study ?? 0).toFixed(1);
      return `<li>${this.name(s)} · ${Math.floor(s.age ?? 0)}살 · 학업 ${days}일${this.school.isSeated(id) ? ' · 공부 중' : ''} <button class="btn sm" data-x-act="unstudent" data-x-id="${id}">빼기</button></li>`;
    }).join('');
    const cand = this.school.candidates(b).slice(0, 6).map((c) => `<button class="btn sm" data-x-act="student" data-x-id="${c.id}">${this.name(c)} ${Math.floor(c.age ?? 0)}살</button>`).join(' ');
    const tc = t ? '' : this.school.candidates(b, true).slice(0, 4).map((c) => `<button class="btn sm" data-x-act="teacher" data-x-id="${c.id}">${this.name(c)}</button>`).join(' ');
    return `<div class="bp-sec">서당</div>
      <div class="bp-row"><span>훈장</span><span>${t ? `${this.name(t)} <button class="btn sm" data-x-act="unteacher">내보내기</button>` : `<b class="warn">없음 — 학식이 쌓이지 않음</b>`}</span></div>
      ${tc ? `<div class="bp-row"><span></span><span>${tc}</span></div>` : ''}
      <div class="bp-row"><span>학생</span><span>${sc.students.length}/${max} · 지금 공부 ${this.school.studying(b)}명</span></div>
      <ul class="bp-list">${rows || '<li class="muted">아직 없음 (반경 안 양반가 남자 아이가 자동으로 들어온다)</li>'}</ul>
      ${cand && sc.students.length < max ? `<div class="bp-row"><span>더하기</span><span>${cand}</span></div>` : ''}
      <div class="bp-row"><span>하루 학식</span><span><b>${per.toFixed(1)}</b> (학생 × ${SCHOOL.perStudent} × 훈장 ${SCHOOL.teacherBonus}) · 어제 ${this.school.yesterday.toFixed(1)}</span></div>
      <div class="bp-row"><span>자동 입학</span><span><button class="btn sm${sc.manual ? '' : ' on'}" data-x-act="automode">${sc.manual ? '끔' : '켬'}</button></span></div>`;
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
