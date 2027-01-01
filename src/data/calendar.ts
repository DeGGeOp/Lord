/** 달력: 한 철·한 해의 날수. 나이는 한 해에 한 살 먹는다 (한 해를 줄이려면 여기만 고친다 — 한 해 = 네 철) */
export const CALENDAR = { seasonDays: 30, yearDays: 120 };
/** 한 철을 세 달로 나눠 읽는다 (보이는 날짜만 — 셈은 날수로 한다). 봄 1~3월 · 여름 4~6월 · 가을 7~9월 · 겨울 10~12월 */
export const MONTHS_PER_SEASON = 3;
export const SEASON_NAMES = ['봄', '여름', '가을', '겨울'];
export const seasonOf = (day: number) => Math.floor(day / CALENDAR.seasonDays) % 4;
/** 몇 년 몇 월 며칠 · 그 철이 지난 정도 (0~1) */
export function dateOf(day: number) {
  const d = Math.floor(day), season = seasonOf(d), inSeason = d % CALENDAR.seasonDays, len = CALENDAR.seasonDays / MONTHS_PER_SEASON, m = Math.floor(inSeason / len);
  return { year: Math.floor(d / CALENDAR.yearDays) + 1, season, month: season * MONTHS_PER_SEASON + m + 1, day: Math.floor(inSeason - m * len) + 1, done: inSeason / CALENDAR.seasonDays };
}
/** "2년 7월 3일" */
export function calendarText(day: number): string {
  const d = dateOf(day);
  return `${d.year}년 ${d.month}월 ${d.day}일`;
}
