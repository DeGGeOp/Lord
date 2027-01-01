import { describe, expect, it } from 'vitest';
import { CALENDAR, calendarText, dateOf, seasonOf } from '../src/data/calendar';

describe('날짜 읽기', () => {
  it('한 철 서른 날이 세 달이고, 열두 달이 한 해다', () => {
    expect(calendarText(0)).toBe('1년 1월 1일');
    expect(calendarText(29)).toBe('1년 3월 10일');
    expect(calendarText(30)).toBe('1년 4월 1일');
    expect(calendarText(CALENDAR.yearDays - 1)).toBe('1년 12월 10일');
    expect(calendarText(CALENDAR.yearDays)).toBe('2년 1월 1일');
  });
  it('달과 철이 어긋나지 않는다', () => {
    for (let d = 0; d < CALENDAR.yearDays * 2; d++) expect(Math.floor((dateOf(d).month - 1) / 3)).toBe(seasonOf(d));
  });
});
