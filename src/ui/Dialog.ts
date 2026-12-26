import { settingsView } from './SettingsPanel';
import { listSlots, slotName, SLOTS, worldText, type SlotMeta } from '../core/SaveSlots';

/** 한지 대화 상자 (로비·멈춤 메뉴가 같이 쓴다) */
export interface DialogButton {
  label: string;
  primary?: boolean;
  disabled?: boolean;
  /** false를 돌려주면 닫지 않는다 */
  onClick?: () => void | boolean;
}

export interface Dialog { el: HTMLElement; close(): void }

let open: Dialog[] = [];

export function dialog(opts: { title: string; body?: string | HTMLElement; buttons: DialogButton[]; wide?: boolean; onClose?: () => void }): Dialog {
  const back = document.createElement('div');
  back.className = 'dlg-back';
  const el = document.createElement('div');
  el.className = `dlg hanji${opts.wide ? ' wide' : ''}`;
  el.innerHTML = `<div class="dlg-title">${opts.title}</div>`;
  const body = document.createElement('div');
  body.className = 'dlg-body';
  if (typeof opts.body === 'string') body.innerHTML = opts.body;
  else if (opts.body) body.appendChild(opts.body);
  el.appendChild(body);
  const row = document.createElement('div');
  row.className = 'dlg-buttons';
  const d: Dialog = {
    el,
    close() {
      back.remove();
      open = open.filter((x) => x !== d);
      opts.onClose?.();
    },
  };
  for (const b of opts.buttons) {
    const btn = document.createElement('button');
    btn.className = `dlg-btn${b.primary ? ' primary' : ''}`;
    btn.textContent = b.label;
    btn.disabled = !!b.disabled;
    btn.addEventListener('click', () => { if (b.onClick?.() !== false) d.close(); });
    row.appendChild(btn);
  }
  el.appendChild(row);
  back.appendChild(el);
  document.body.appendChild(back);
  open.push(d);
  return d;
}

/** 맨 위 대화 상자를 닫는다 (Esc). 닫은 것이 있으면 true */
export function closeTopDialog(): boolean {
  const d = open[open.length - 1];
  if (!d) return false;
  d.close();
  return true;
}
export const dialogOpen = () => open.length > 0;

/** 설정 (로비·멈춤 메뉴 — 게임 화면의 설정 창과 같은 내용) */
export function settingsDialog(): Dialog {
  return dialog({ title: '설정', body: settingsView(), buttons: [{ label: '닫기', primary: true }] });
}

/** 확인 상자 */
export function confirmDialog(title: string, text: string, yes: string, onYes: () => void): Dialog {
  return dialog({ title, body: `<p class="dlg-note">${text}</p>`, buttons: [{ label: '아니오' }, { label: yes, primary: true, onClick: onYes }] });
}

function when(ms: number): string {
  if (!ms) return '때 모름';
  const t = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}.${p(t.getMonth() + 1)}.${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}

/** 저장 칸에 하는 일. 실패면 까닭 글 */
export interface SlotTools {
  exportFile(slot: string): Promise<string | null>;
  importFile(file: Blob, slot: string): Promise<string | null>;
  remove(slot: string): Promise<void>;
}
const note = (title: string, text: string) => dialog({ title, body: `<p class="dlg-note">${text}</p>`, buttons: [{ label: '닫기', primary: true }] });

/**
 * 저장 칸 목록. load: 있는 저장만 (자동 저장 포함) / save: 칸 1~3 (빈 칸 포함)
 * regionName: 지역 id → 이름
 */
export function slotDialog(mode: 'load' | 'save', onPick: (slot: string) => void, regionName: (id?: string) => string, tools: SlotTools): Dialog {
  const list = document.createElement('div');
  list.className = 'slot-list';
  const have = () => new Map(listSlots().map((m) => [m.slot, m] as [string, SlotMeta]));
  let d: Dialog | null = null;
  const small = (label: string, act: () => void) => {
    const b = document.createElement('button');
    b.className = 'slot-act'; b.textContent = label; b.addEventListener('click', act);
    return b;
  };
  const fill = () => {
    const m = have();
    const rows: (SlotMeta | { slot: string; empty: true })[] = mode === 'load'
      ? [...m.values()].sort((a, b) => b.savedAt - a.savedAt)
      : SLOTS.map((s) => m.get(s) ?? { slot: s, empty: true as const });
    list.innerHTML = rows.length ? '' : '<p class="dlg-note">저장한 게임이 없습니다</p>';
    for (const r of rows) {
      const row = document.createElement('div'), btn = document.createElement('button');
      row.className = 'slot-row';
      btn.className = 'slot';
      btn.dataset.slot = r.slot;
      if ('empty' in r) btn.innerHTML = `<b>${slotName(r.slot)}</b><span class="slot-empty">빈 칸</span>`;
      else btn.innerHTML = `<b>${slotName(r.slot)}</b><span>${regionName(r.region)} · 지도 ${worldText(r)} · ${r.date} · 인구 ${r.population}명</span><small>${when(r.savedAt)} 저장</small>`;
      btn.addEventListener('click', () => {
        const go = () => { d?.close(); onPick(r.slot); };
        if (mode === 'save' && !('empty' in r)) confirmDialog('덮어쓰기', `${slotName(r.slot)}에 덮어쓸까요?`, '덮어쓰기', go);
        else go();
      });
      row.appendChild(btn);
      if (!('empty' in r)) row.append(
        small('내보내기', () => void tools.exportFile(r.slot).then((why) => { if (why) note('내보내기', why); })),
        small('지우기', () => confirmDialog('저장 지우기', `${slotName(r.slot)}을 지울까요? 되돌릴 수 없습니다.`, '지우기', () => void tools.remove(r.slot).then(fill))),
      );
      list.appendChild(row);
    }
  };
  fill();
  // 파일에서 가져오기: 빈 칸에, 모두 찼으면 칸을 고르게 한다
  const bring = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      if (!f) return;
      const put = (slot: string) => void tools.importFile(f, slot).then((why) => { note('파일에서 가져오기', why ?? `${slotName(slot)}에 넣었습니다`); fill(); });
      const free = SLOTS.find((s) => !have().has(s));
      if (free) put(free);
      else dialog({ title: '어느 칸에 넣을까요?', body: '<p class="dlg-note">빈 칸이 없습니다. 고른 칸의 저장은 사라집니다.</p>', buttons: [{ label: '그만두기' }, ...SLOTS.map((s) => ({ label: slotName(s), onClick: () => put(s) }))] });
    });
    inp.click();
  };
  d = dialog({ title: mode === 'load' ? '게임 불러오기' : '저장', body: list, wide: true, buttons: [{ label: '파일에서 가져오기', onClick: () => { bring(); return false; } }, { label: '닫기' }] });
  return d;
}
