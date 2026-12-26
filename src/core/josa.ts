/**
 * 한국어 조사 고르기: 앞 말의 끝소리(받침)에 따라 이/가 · 을/를 · 은/는 · 와/과 · (으)로.
 * 한글이 아니면 받침 없음으로 본다. 'ㄹ' 받침 + 로 = '로' (서울로).
 */
const last = (w: string) => {
  const ch = w.replace(/<[^>]+>/g, '').trim().slice(-1);
  const c = ch.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171) return { has: false, rieul: false };
  const jong = c % 28;
  return { has: jong !== 0, rieul: jong === 8 };
};
export type Josa = '이' | '을' | '은' | '와' | '로';
export function josa(word: string, kind: Josa): string {
  const { has, rieul } = last(word);
  switch (kind) {
    case '이': return has ? '이' : '가';
    case '을': return has ? '을' : '를';
    case '은': return has ? '은' : '는';
    case '와': return has ? '과' : '와';
    case '로': return has && !rieul ? '으로' : '로';
  }
}
/** 말 + 조사 */
export const jo = (word: string, kind: Josa) => word + josa(word, kind);
const PAIR: Record<string, Josa> = { '이(가)': '이', '을(를)': '을', '은(는)': '은', '와(과)': '와', '(으)로': '로' };
/** 글 속의 '이(가)·을(를)·은(는)·와(과)·(으)로'를 앞 글자의 받침에 맞게 바꾼다 (사이의 꺾쇠 태그는 그대로) */
export const fixJosa = (s: string) => s.replace(/([가-힣])((?:<\/?[^>]+>)*)(이\(가\)|을\(를\)|은\(는\)|와\(과\)|\(으\)로)/g,
  (_, c: string, tag: string, j: string) => c + tag + josa(c, PAIR[j]));
