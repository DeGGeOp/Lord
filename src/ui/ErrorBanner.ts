import './error.css';
import { recentCommands } from '../core/CommandLog';
import { frameLog } from '../core/FrameLog';
import { VERSION } from '../core/version';

/**
 * 오류 창. 한 시스템이 실패해도 나머지와 입력은 계속 돈다 (core/Game).
 * - 같은 갈래의 첫 오류에만 창을 띄우고, 계속하기를 누른 뒤에는 위쪽 띠에 횟수만 센다
 * - 게임이 서기 전의 오류는 계속할 수 없다 (hooks 없음)
 */
export interface ErrorHooks {
  /** 보고서에 넣을 지금 판의 정보 */
  info: () => Record<string, string | number | undefined>;
  /** 창이 뜨고 닫힐 때 (시간을 멈추고 다시 흐르게) */
  hold: (on: boolean) => void;
  /** 가장 최근 저장 (없으면 undefined) */
  lastSave: () => { label: string; load: () => void } | undefined;
}
let hooks: ErrorHooks | null = null;
export const setErrorHooks = (h: ErrorHooks) => { hooks = h; };

interface Failure { name: string; count: number; text: string; first: string }
const seen = new Map<string, Failure>();
let banner: HTMLDivElement | null = null;
let win: HTMLDivElement | null = null;

const textOf = (e: unknown) => (e instanceof Error ? e.stack?.includes(e.message) ? e.stack : `${e.name}: ${e.message}\n${e.stack ?? ''}` : String(e));

/** 오류 보고서 글 */
export function errorReport(): string {
  let info: Record<string, string | number | undefined> = {};
  try { info = hooks?.info() ?? {}; } catch (e) { info = { '판 정보': `읽지 못함 (${String(e)})` }; }
  const cmds = recentCommands();
  return [
    '상량 오류 보고서',
    `버전: ${VERSION}`,
    `때: ${new Date().toISOString()}`,
    `브라우저: ${navigator.userAgent}`,
    `화면: ${innerWidth}×${innerHeight} (배율 ${devicePixelRatio})`,
    ...Object.entries(info).map(([k, v]) => `${k}: ${v ?? '없음'}`),
    '',
    '[오류]',
    ...[...seen.values()].map((f) => `${f.name} (${f.count}번, 처음 ${f.first})\n${f.text}`),
    '',
    `[끊김 ${frameLog.list.length}개 — 한 장이 오래 걸린 때]`,
    ...frameLog.lines(),
    '',
    `[최근 명령 ${cmds.length}개]`,
    ...cmds.map((c) => `${c.day}일 ${c.name} ${c.args}`),
  ].join('\n');
}

export function reportFailure(name: string, err: unknown) {
  if (seen.size > 40 && !seen.has(name)) return;
  const f = seen.get(name) ?? { name, count: 0, text: textOf(err).slice(0, 3000), first: new Date().toISOString().slice(11, 19) };
  f.count++;
  seen.set(name, f);
  if (f.count === 1) console.error(`[시스템 실패] ${name}`, err);
  if (typeof document === 'undefined') return;
  if (f.count === 1) openWindow(); else if (!win) drawBanner();
}

function drawBanner() {
  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'err-banner';
    banner.title = '누르면 오류 창을 다시 엽니다';
    banner.addEventListener('click', () => { banner?.remove(); banner = null; openWindow(); });
    document.body.appendChild(banner);
  }
  banner.textContent = `문제가 되풀이됩니다: ${[...seen.values()].map((f) => `${f.name} ${f.count}번`).join(' · ')}`;
}

/** 글을 복사한다 (못 하면 골라서 복사할 수 있게 글 상자를 채운다) */
export async function copyText(text: string, b: HTMLElement, box: HTMLTextAreaElement) {
  try { await navigator.clipboard.writeText(text); b.textContent = '복사했습니다'; }
  catch { box.hidden = false; box.value = text; box.select(); b.textContent = '글을 골라 복사하세요'; }
}

function button(text: string, on: (b: HTMLButtonElement) => void, primary = false) {
  const b = document.createElement('button');
  b.className = primary ? 'err-btn primary' : 'err-btn';
  b.textContent = text;
  b.addEventListener('click', () => on(b));
  return b;
}

function openWindow() {
  if (win) { win.querySelector('.err-what')!.textContent = [...seen.keys()].join(' · '); return; }
  banner?.remove(); banner = null;
  try { hooks?.hold(true); } catch { /* 멈추지 못해도 창은 띄운다 */ }
  win = document.createElement('div');
  win.className = 'err-shade';
  win.innerHTML = `<div class="err-win" role="alertdialog" aria-label="문제가 생겼습니다"><h2>문제가 생겼습니다</h2><p></p><div class="err-kind">어디서: <span class="err-what"></span></div><textarea class="err-text" readonly hidden></textarea><div class="err-foot"></div></div>`;
  win.querySelector('.err-what')!.textContent = [...seen.keys()].join(' · ');
  win.querySelector('p')!.textContent = hooks
    ? '시간을 멈췄습니다. 계속할 수는 있지만 같은 문제가 되풀이되면 마지막 저장을 불러오세요. 보고서를 복사해 보내 주시면 고치는 데 도움이 됩니다.'
    : '게임을 시작하지 못했습니다. 새로고침해도 같다면 보고서를 복사해 보내 주세요.';
  const foot = win.querySelector('.err-foot')!;
  const save = hooks?.lastSave();
  if (hooks) foot.append(button('계속하기', () => { win?.remove(); win = null; hooks?.hold(false); }, true));
  else foot.append(button('새로고침', () => location.reload(), true));
  if (save) foot.append(button(`마지막 저장 불러오기 (${save.label})`, () => save.load()));
  foot.append(button('오류 보고서 복사', async (b) => copyText(errorReport(), b, win!.querySelector<HTMLTextAreaElement>('.err-text')!)));
  document.body.appendChild(win);
}

/** 실패해도 멈추지 않는 한 단계 (초기화·불러오기 보정) */
export function safe<T>(name: string, fn: () => T, fallback?: T): T | undefined {
  try { return fn(); } catch (e) { reportFailure(name, e); return fallback; }
}

/** 처리되지 않은 오류도 화면에 */
let watching = false;
export function watchGlobalErrors() {
  if (watching) return;
  watching = true;
  window.addEventListener('error', (e) => {
    // 크기 관찰기의 해롭지 않은 알림은 뺀다
    if (/ResizeObserver loop/.test(e.message)) return;
    reportFailure('스크립트', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => reportFailure('비동기', e.reason));
}
