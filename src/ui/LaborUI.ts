import type { FactionController } from '../systems/FactionController';
import { LABOR } from '../data/labor';
import type { Job, LaborSystem } from '../systems/Labor';
import { slotsClick, slotsHtml } from './WorkerSlots';

/** 목록에 보여 줄 후보 수 */
const MAX_LIST = 14;

/**
 * 건물·부지 패널이 함께 쓰는 일손 배정 칸.
 * [−] n / 최대 [+] — +는 자격 있는 사람 목록을 연다 (쉬는 사람 먼저, 다른 일 하는 사람은 옮겨 온다).
 * 모자라면 까닭을 띄운다 (예: '일할 수 있는 성인 남자가 부족합니다').
 */
export function laborHtml(labor: LaborSystem, job: Job, picking: boolean, title: string): string {
  const ws = labor.workersOf(job);
  const n = ws.length;
  const kinds = job.kinds.map((k) => LABOR.kinds[k].name).join('·');
  let html: string;
  if (job.role === 'build') {
    html = `
    <div class="bp-row"><span>${title}</span><span class="seg">
      <button class="btn" data-ljob="-1" ${job.want <= 0 ? 'disabled' : ''}>−</button><b>${n}${job.want !== n ? ` (목표 ${job.want})` : ''} / ${job.max}명</b><button class="btn ${picking ? 'on' : ''}" data-lpick="1" ${n >= job.max ? 'disabled' : ''}>+</button></span></div>`;
    const work = ws.filter((u) => u.task === 'work').length;
    html += `<div class="bp-row"><span>투입 인원</span><span>작업 ${work}명 · 운반 ${n - work}명</span></div>`;
    const b = labor.stageKindOf_(job);
    if (b) html += `<div class="bp-sub">이 단계: ${LABOR.kinds[b].name} — 자격이 안 되는 사람은 자재를 나른다</div>`;
  } else {
    // 백성 머리 아이콘 (ui/WorkerSlots) — 사람을 직접 고르는 목록은 작은 버튼으로
    html = `
    <div class="bp-row"><span>${title}</span><span><button class="btn small ${picking ? 'on' : ''}" data-lpick="1" ${n >= job.max ? 'disabled' : ''} title="배정할 사람을 직접 고른다">사람 고르기</button></span></div>
    ${slotsHtml(labor, labor.gameState, job)}
    <div class="bp-sub muted">${kinds} · 자격 있는 사람만 배정된다</div>`;
    return html + pickList(labor, job, picking, n);
  }
  const why = labor.shortReason(job);
  if (why) html += `<div class="bp-sub bp-full">${why}</div>`;
  const stageWhy = job.role === 'build' ? labor.stageShortOf(job) : null;
  if (stageWhy) html += `<div class="bp-sub bp-full">${stageWhy} — 이 단계 일이 멈춤</div>`;
  return html + pickList(labor, job, picking, n);
}

function pickList(labor: LaborSystem, job: Job, picking: boolean, n: number): string {
  if (!picking) return '';
  let html = '';
  {
    const cs = labor.candidates(job);
    const rows = cs.slice(0, MAX_LIST).map((c) => {
      const u = c.u;
      const st = c.busy ? `${c.busy.name}에서 일함` : '쉬는 중';
      return `<button class="btn lpick-row" data-lperson="${u.id}"><span>${c.household}</span><span>${u.sex === 'f' ? '여' : '남'} ${Math.floor(u.age ?? 0)}살</span><span class="muted">${st}</span></button>`;
    }).join('');
    html += `<div class="lpick">
      <button class="btn lpick-row" data-ljob="1" ${n >= job.max ? 'disabled' : ''}><span>자동으로 고르기</span><span class="muted">가구마다 고르게</span></button>
      ${rows || `<div class="bp-sub bp-full">${LABOR.kinds[job.kinds[0]].short}</div>`}
      ${cs.length > MAX_LIST ? `<div class="bp-sub muted">그 밖에 ${cs.length - MAX_LIST}명</div>` : ''}
    </div>`;
  }
  return html;
}

/**
 * 패널 본문의 pointerdown을 받아 배정 버튼을 처리한다. 처리했으면 true.
 * picking 상태는 패널이 들고 있다 (state.picking).
 */
export function laborClick(e: Event, labor: LaborSystem, cmd: FactionController, job: Job | undefined, st: { picking: boolean }): boolean {
  if (slotsClick(e as PointerEvent, labor, cmd, job)) { st.picking = false; return true; }
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-ljob],[data-lpick],[data-lperson]');
  if (!t || !job || (t as HTMLButtonElement).disabled) return false;
  e.preventDefault();
  if (t.dataset.lpick) st.picking = !st.picking;
  else if (t.dataset.ljob) { cmd.setWorkers(job, job.want + Number(t.dataset.ljob)); if (Number(t.dataset.ljob) > 0) st.picking = false; }
  else if (t.dataset.lperson) { cmd.assignPerson(job, Number(t.dataset.lperson)); st.picking = false; }
  return true;
}
