/**
 * 글꼴 후보 비교용 (개발): 주소에 ?font=제목,메뉴 를 붙이면 CSS 변수를 바꾼다.
 * 제목: eastsea | brush | songmyung / 메뉴: gowun | hahmlet | myeongjo
 */
const TITLE: Record<string, string> = { eastsea: 'Sangryang Title EastSea', brush: 'Sangryang Title Brush', songmyung: 'Sangryang Title SongMyung' };
const MENU: Record<string, string> = { gowun: 'Sangryang Gowun', hahmlet: 'Sangryang Hahmlet', myeongjo: 'Sangryang Myeongjo' };

export function applyFontParam() {
  const q = new URLSearchParams(location.search).get('font');
  if (!q) return;
  const [t, m] = q.split(',');
  const root = document.documentElement.style;
  if (t && TITLE[t]) root.setProperty('--font-title', `'${TITLE[t]}', serif`);
  if (m && MENU[m]) root.setProperty('--font-menu', `'${MENU[m]}', serif`);
}
