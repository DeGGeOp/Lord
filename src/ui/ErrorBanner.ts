/**
 * 화면 경고: 어느 시스템이 실패했는지 띄운다 (게임은 계속 돈다 — 입력 처리도 살아 있다).
 * 같은 이름은 한 번만 적고 횟수만 센다. 누르면 닫힌다.
 */
const seen = new Map<string, number>();
let el: HTMLDivElement | null = null;

export function reportFailure(name: string, err: unknown) {
  const n = (seen.get(name) ?? 0) + 1;
  seen.set(name, n);
  if (n === 1) console.error(`[시스템 실패] ${name}`, err);
  if (typeof document === 'undefined') return;
  if (!el) {
    el = document.createElement('div');
    el.className = 'err-banner';
    el.title = '누르면 닫힘 — 자세한 내용은 브라우저 콘솔';
    el.addEventListener('click', () => { el?.remove(); el = null; seen.clear(); });
    document.body.appendChild(el);
  }
  el.innerHTML = `<b>오류가 난 시스템</b> ${[...seen].map(([k, c]) => `${k}${c > 1 ? ` ×${c}` : ''}`).join(' · ')}`;
}

/** 실패해도 멈추지 않는 한 단계 (초기화·불러오기 보정) */
export function safe<T>(name: string, fn: () => T, fallback?: T): T | undefined {
  try { return fn(); } catch (e) { reportFailure(name, e); return fallback; }
}

/** 처리되지 않은 오류도 화면에 */
export function watchGlobalErrors() {
  window.addEventListener('error', (e) => reportFailure('스크립트', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportFailure('비동기', e.reason));
}
