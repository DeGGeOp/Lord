import type { FactionController } from '../systems/FactionController';
import { HOUSEHOLD, personName } from '../data/households';
import type { GameState } from '../core/GameState';
import type { Job, LaborSystem } from '../systems/Labor';

/**
 * 인원 배치 (백성 머리 아이콘) — 일꾼을 두는 모든 건물·논밭 패널이 함께 쓴다.
 *  [−] ●●●○○ [+]
 *        3 / 5명
 * - 빈 자리: 짙은 먹색(반투명) / 채운 자리: 한지 위 살구색 / 배정됐지만 아직 걸어오는 중: 밝은 테두리 + 반쯤 참
 * - [+] 한 명 더, [−] 한 명 풀기 (오른쪽부터 어두워지고 그 사람은 집으로), 아이콘 클릭 = 그 개수로, Shift+[+] 최대, Shift+[−] 모두 해제
 * - 채운 아이콘에 마우스: 이름·가구·나이 / 더 채울 사람이 없으면 [+]가 꺼지고 까닭, 빈 아이콘 테두리가 옅은 붉은색
 * DOM은 인원·상태가 바뀔 때만 바뀐다 (패널은 HTML이 같으면 다시 그리지 않는다). 새로 찬 아이콘만 톡 튄다.
 */

/** 동글동글한 머리 + 살짝 보이는 상투 (viewBox 0 0 24 26) */
export const HEAD_SVG = `<svg viewBox="0 0 24 26" aria-hidden="true"><path class="hd" d="M12 2.2c1.5 0 2.4.9 2.4 2.1 0 .7-.3 1.2-.8 1.6 3.9.9 6.6 4.3 6.6 8.6 0 5-3.7 9-8.2 9s-8.2-4-8.2-9c0-4.3 2.7-7.7 6.6-8.6-.5-.4-.8-.9-.8-1.6 0-1.2.9-2.1 2.4-2.1z"/><path class="fill" d="M3.8 14.5h16.4c0 5-3.7 9-8.2 9s-8.2-4-8.2-9z"/></svg>`;

/** 직전 인원과 튀는 아이콘 (새로 찬 아이콘만, 0.45초 동안 같은 HTML을 유지해 애니메이션이 끊기지 않게) */
const prevCount = new Map<string, { n: number; from: number; until: number }>();

export function slotsHtml(labor: LaborSystem, state: GameState, job: Job, opts: { big?: boolean } = {}): string {
  const slots = labor.slots(job);
  const n = slots.length;
  const now = performance.now();
  const pc = prevCount.get(job.key) ?? { n, from: n, until: 0 };
  if (n > pc.n) { pc.from = pc.n; pc.until = now + 450; }
  pc.n = n;
  prevCount.set(job.key, pc);
  const prev = now < pc.until ? pc.from : n;
  const why = n < job.max ? labor.canAdd(job) : null;
  const icons: string[] = [];
  for (let i = 0; i < job.max; i++) {
    const s = slots[i];
    if (s) {
      const hh = state.households.find((h) => h.id === s.u.household);
      const name = personName(s.u.id, s.u.sex, s.u.surname ?? hh?.surname, s.u.given);
      const tip = `${name} · ${hh ? hh.surname + HOUSEHOLD.nameSuffix : '-'} · ${s.u.sex === 'f' ? '여' : '남'} ${Math.floor(s.u.age ?? 0)}살${s.arriving ? ' · 일터로 오는 중' : ''}`;
      // 광부가 갱도 안이면 머리 아이콘에 작은 곡괭이
      const inT = s.u.tunnel !== undefined && s.u.tunnel >= 0.999;
      icons.push(`<button class="wslot ${s.arriving ? 'arrive' : 'on'}${i >= prev ? ' pop' : ''}${inT ? ' tunnel' : ''}" data-wslot="${i + 1}" title="${tip}${inT ? ' · 갱도 안' : ''}">${HEAD_SVG}${inT ? '<i class="wpick">⛏</i>' : ''}</button>`);
    } else {
      icons.push(`<button class="wslot${why ? ' short' : ''}${i < job.want ? ' want' : ''}" data-wslot="${i + 1}" title="${why ?? `${i + 1}명으로`}">${HEAD_SVG}</button>`);
    }
  }
  const minus = `<button class="wbtn" data-wdelta="-1" ${job.want <= 0 && n <= 0 ? 'disabled' : ''} title="한 명 풀기 (Shift: 모두)">−</button>`;
  const plus = `<button class="wbtn" data-wdelta="1" ${n >= job.max || why ? 'disabled' : ''} title="${why ?? '한 명 더 (Shift: 최대)'}">+</button>`;
  const wantTxt = job.want > n ? ` <span class="muted">(목표 ${job.want})</span>` : '';
  return `<div class="wslots${opts.big === false ? ' small' : ''}" data-wjob="${job.key}" data-wrole="${job.role}">
      <div class="wrow">${minus}<span class="wicons">${icons.join('')}</span>${plus}</div>
      <div class="wcount">${n} / ${job.max}명${wantTxt}</div>
      ${why && n < job.max ? `<div class="wwhy">${why}</div>` : ''}
    </div>`;
}

/** 패널 본문의 pointerdown을 받아 처리한다. 처리했으면 true */
export function slotsClick(e: PointerEvent | MouseEvent, labor: LaborSystem, cmd: FactionController, job: Job | undefined): boolean {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-wdelta],[data-wslot]');
  if (!t || !job) return false;
  e.preventDefault();
  if ((t as HTMLButtonElement).disabled) return true;
  const have = labor.workersOf(job).length;
  if (t.dataset.wdelta) {
    const d = Number(t.dataset.wdelta);
    if (e.shiftKey) cmd.setWorkers(job, d > 0 ? job.max : 0);
    // [+]: 지금 있는 사람보다 하나 더 / [−]: 하나 덜 (목표가 더 크면 목표부터 줄인다)
    else if (d > 0) cmd.setWorkers(job, Math.max(job.want, have) + 1);
    else cmd.setWorkers(job, Math.max(0, Math.min(job.want, have) - 1));
  } else {
    const k = Number(t.dataset.wslot);
    // 맨 끝 채운 아이콘을 다시 누르면 하나 줄인다 (그 개수 = 지금이면 토글)
    cmd.setWorkers(job, k === have && job.want === have ? k - 1 : k);
  }
  return true;
}
