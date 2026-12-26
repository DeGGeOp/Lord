/** 달력: 한 철·한 해의 날수. 나이는 한 해에 한 살 먹는다 (한 해를 줄이려면 여기만 고친다 — 한 해 = 네 철) */
export const CALENDAR = { seasonDays: 30, yearDays: 120 };
export const SEASON_NAMES = ['봄', '여름', '가을', '겨울'];
export const seasonOf = (day: number) => Math.floor(day / CALENDAR.seasonDays) % 4;
/** "2년 가을 3일" */
export function calendarText(day: number): string {
  const d = Math.floor(day);
  return `${Math.floor(d / CALENDAR.yearDays) + 1}년 ${SEASON_NAMES[seasonOf(d)]} ${(d % CALENDAR.seasonDays) + 1}일`;
}
