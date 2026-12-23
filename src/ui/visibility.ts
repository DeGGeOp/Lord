/**
 * UI 열기·닫기 한 곳. 닫힌 요소는 늘 .hidden(display: none)이 되어 클릭을 가로채지 않는다.
 * 화면 전체를 덮는 표시층은 passthrough()로 만든다 (hanji.css .passthrough).
 */
export function setShown(el: HTMLElement, on: boolean) {
  el.classList.toggle('hidden', !on);
  el.setAttribute('aria-hidden', on ? 'false' : 'true');
}

export const isShown = (el: HTMLElement) => !el.classList.contains('hidden');

/** 클릭을 지나보내는 표시층 (누를 수 있는 자식은 CSS에서 pointer-events: auto) */
export function passthrough(el: HTMLElement): HTMLElement {
  el.classList.add('passthrough');
  return el;
}
