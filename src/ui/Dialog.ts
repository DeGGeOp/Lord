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

/** 설정 (아직 비어 있음 — 게임 안 설정은 게임 화면의 설정 단추에 그대로) */
export function settingsDialog(): Dialog {
  return dialog({ title: '설정', body: '<p class="dlg-note">준비 중입니다</p>', buttons: [{ label: '닫기', primary: true }] });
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

/**
 * 저장 칸 목록. load: 있는 저장만 (없으면 안내) / save: 칸 1~3 (빈 칸 포함)
 * regionName: 지역 id → 이름
 */
export function slotDialog(mode: 'load' | 'save', onPick: (slot: string) => void, regionName: (id?: string) => string): Dialog {
  const list = document.createElement('div');
  list.className = 'slot-list';
  const have = new Map(listSlots().map((m) => [m.slot, m] as [string, SlotMeta]));
  const rows: (SlotMeta | { slot: string; empty: true })[] = mode === 'load'
    ? [...have.values()]
    : SLOTS.map((s) => have.get(s) ?? { slot: s, empty: true as const });
  if (!rows.length) list.innerHTML = '<p class="dlg-note">저장한 게임이 없습니다</p>';
  let d: Dialog | null = null;
  for (const r of rows) {
    const btn = document.createElement('button');
    btn.className = 'slot';
    if ('empty' in r) btn.innerHTML = `<b>${slotName(r.slot)}</b><span class="slot-empty">빈 칸</span>`;
    else btn.innerHTML = `<b>${slotName(r.slot)}</b><span>${regionName(r.region)} · 지도 ${worldText(r)} · ${r.date} · 인구 ${r.population}명</span><small>${when(r.savedAt)} 저장</small>`;
    btn.addEventListener('click', () => {
      const go = () => { d?.close(); onPick(r.slot); };
      if (mode === 'save' && !('empty' in r)) confirmDialog('덮어쓰기', `${slotName(r.slot)}에 덮어쓸까요?`, '덮어쓰기', go);
      else go();
    });
    list.appendChild(btn);
  }
  d = dialog({ title: mode === 'load' ? '게임 불러오기' : '저장', body: list, wide: true, buttons: [{ label: '닫기' }] });
  return d;
}
