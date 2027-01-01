/** 건물 카드 그림 (npm run cards로 만든다) — 선택 창과 사전이 함께 쓴다 */
const CARDS = import.meta.glob<string>('./cards/*.webp', { eager: true, query: '?url', import: 'default' });
export const cardOf = (defId: string): string | undefined => CARDS[`./cards/${defId}.webp`];
