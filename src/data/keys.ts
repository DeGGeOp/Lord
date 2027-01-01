/**
 * 단축키 표 — 화면의 모든 글쇠는 여기서 정한다. 사전의 조작법(H)과 설정의 목록도 이 표에서 나온다.
 * 바꾼 글쇠는 사용자 설정(settings.keys: { id: code })에 두고 core/Keys가 먼저 본다.
 * 같은 글쇠를 두 번 쓰지 않는다 (tests/code.test.ts가 검사).
 */
export interface KeyDef { id: string; group: string; name: string; code: string; /** 같은 일을 하는 다른 글쇠 */ alt?: string[]; ctrl?: boolean }

export const KEYS = [
  { id: 'forward', group: '화면 이동', name: '앞으로', code: 'KeyW', alt: ['ArrowUp'] },
  { id: 'back', group: '화면 이동', name: '뒤로', code: 'KeyS', alt: ['ArrowDown'] },
  { id: 'left', group: '화면 이동', name: '왼쪽으로', code: 'KeyA', alt: ['ArrowLeft'] },
  { id: 'right', group: '화면 이동', name: '오른쪽으로', code: 'KeyD', alt: ['ArrowRight'] },
  { id: 'turnLeft', group: '화면 이동', name: '왼쪽으로 돌기', code: 'KeyQ' },
  { id: 'turnRight', group: '화면 이동', name: '오른쪽으로 돌기', code: 'KeyE' },
  { id: 'tiltUp', group: '화면 이동', name: '내려다보기', code: 'PageUp' },
  { id: 'tiltDown', group: '화면 이동', name: '눕혀 보기', code: 'PageDown' },
  { id: 'pause', group: '시간', name: '멈춤 · 다시 흐름', code: 'Space' },
  { id: 'speed1', group: '시간', name: '정배속', code: 'Digit1' },
  { id: 'speed2', group: '시간', name: '4배속', code: 'Digit2' },
  { id: 'speed3', group: '시간', name: '8배속', code: 'Digit3' },
  { id: 'help', group: '창', name: '조작법', code: 'KeyH' },
  { id: 'menuRoad', group: '창', name: '길', code: 'KeyG' },
  { id: 'menuBuild', group: '창', name: '건축', code: 'KeyB' },
  { id: 'menuMap', group: '창', name: '지도와 보기', code: 'KeyV' },
  { id: 'menuGear', group: '창', name: '설정', code: 'KeyO' },
  { id: 'research', group: '창', name: '발전표', code: 'KeyT' },
  { id: 'map', group: '창', name: '팔도 지도', code: 'KeyM' },
  { id: 'news', group: '창', name: '지난 소식', code: 'KeyN' },
  { id: 'escape', group: '창', name: '하던 일 그만두기 · 창 닫기 · 멈춤 메뉴', code: 'Escape' },
  { id: 'rotate', group: '짓기', name: '돌리기 (Shift: 반대로, 누른 채 마우스: 자유롭게)', code: 'KeyR' },
  { id: 'variant', group: '짓기', name: '다른 모양 · 구덩이 계단 벽 바꾸기', code: 'Tab' },
  { id: 'confirm', group: '짓기', name: '길 · 성벽 · 구역 확정', code: 'Enter', alt: ['NumpadEnter'] },
  { id: 'undo', group: '짓기', name: '마지막 점 지우기', code: 'Backspace' },
  { id: 'follow', group: '짓기', name: '부지 그릴 때 길 따라가기', code: 'KeyC' },
  { id: 'allSquads', group: '부대', name: '부대 모두 고르기', code: 'KeyA', ctrl: true },
  { id: 'debug', group: '개발', name: '측정 표시', code: 'F3' },
  { id: 'dev', group: '개발', name: '개발 도구', code: 'F4' },
] as const satisfies readonly KeyDef[];

export type KeyId = (typeof KEYS)[number]['id'];

/** 마우스 쓰는 법 (사전의 조작법) */
export const MOUSE: [string, string][] = [
  ['왼쪽 단추', '고르기 · 짓기 · 점 찍기'],
  ['오른쪽 단추', '마지막 점 지우기 · 도구 끄기 · 고른 부대 이동과 공격'],
  ['오른쪽 단추 끌기', '화면 끌기 (부대를 골랐으면 대형 펼치기)'],
  ['가운데 단추 끌기', '화면 돌리기 · 기울이기'],
  ['휠', '가까이 · 멀리 (끝까지 멀리 가면 지도)'],
];
