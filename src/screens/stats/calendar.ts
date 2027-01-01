// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The review calendar's day grid, placed exactly as upstream's calendar.ts
 * does with d3's local-time intervals (timeDay, timeYear, timeSunday…).
 */
import type { RevlogRange } from "./data";

const DAY_MS = 864e5;
const WEEK_MS = 6048e5;
const MINUTE_MS = 6e4;

function tzDiff(start: Date, end: Date): number {
  return (end.getTimezoneOffset() - start.getTimezoneOffset()) * MINUTE_MS;
}

export function floorDay(date: Date): Date {
  const d = new Date(+date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function offsetDay(date: Date, days: number): Date {
  const d = new Date(+date);
  d.setDate(d.getDate() + days);
  return d;
}

/** Anki's current study day in local time, shifted back by the rollover hour. */
export function ankiToday(now: Date, rolloverHour: number): Date {
  return floorDay(new Date(+now - rolloverHour * 36e5));
}

/** First calendar day of the 12 months ending on `end` (365 days, or 366 across a leap day). */
function rollingStart(end: Date): Date {
  const next = offsetDay(end, 1);
  return new Date(next.getFullYear() - 1, next.getMonth(), next.getDate());
}

/** The inclusive start and end calendar dates for the rolling window (`year === null`) or one calendar year. */
export function calendarRange(year: number | null, today: Date): { start: Date; end: Date } {
  if (year === null) return { start: rollingStart(today), end: floorDay(today) };
  return { start: new Date(year, 0, 1), end: new Date(year, 11, 31) };
}

/** Start of the week containing `date`, with weeks starting on `weekday` (0 = Sunday). */
export function floorWeek(date: Date, weekday: number): Date {
  const d = new Date(+date);
  d.setDate(d.getDate() - ((d.getDay() + 7 - weekday) % 7));
  d.setHours(0, 0, 0, 0);
  return d;
}

/** d3 `timeDay.count(start, end)`. */
export function countDays(start: Date, end: Date): number {
  const s = floorDay(start);
  const e = floorDay(end);
  return Math.floor((+e - +s - tzDiff(s, e)) / DAY_MS);
}

/** d3 `timeSunday.count` and friends. */
export function countWeeks(start: Date, end: Date, weekday: number): number {
  const s = floorWeek(start, weekday);
  const e = floorWeek(end, weekday);
  return Math.floor((+e - +s - tzDiff(s, e)) / WEEK_MS);
}

export interface CalendarDay {
  /** Anki day relative to today (0 = today); for filled-in blanks, day offset from today. */
  day: number;
  count: number;
  /** 0–53 */
  weekNumber: number;
  /** 0–6, counted from the first day of the week. */
  weekDay: number;
  date: Date;
  /** True for calendar days after Anki's today (drawn quiet in a year view). */
  future?: boolean;
  /** True for Anki's current study day. */
  today?: boolean;
}

export interface CalendarData {
  days: CalendarDay[];
  start: Date;
  end: Date;
  weeks: number;
  maxCount: number;
}

/**
 * Lays out calendar days between `start` and `end` (inclusive). `reviewCount`
 * maps Anki days (relative to today) to review totals; `rolloverHour` shifts
 * Anki days onto calendar days.
 */
export function buildCalendar(
  reviewCount: Map<number, number>,
  rolloverHour: number,
  firstDayOfWeek: number,
  start: Date,
  end: Date,
  revlogRange: RevlogRange,
  now: Date = new Date(),
): CalendarData | null {
  const weekday = [0, 1, 5, 6].includes(firstDayOfWeek) ? firstDayOfWeek : 0;
  const rangeStart = floorDay(start);
  const rangeEnd = floorDay(end);
  const today = ankiToday(now, rolloverHour);
  const dayMap = new Map<number, CalendarDay>();
  let maxCount = 0;
  for (const [day, count] of reviewCount) {
    let date = offsetDay(now, day);
    // an Anki day does not necessarily roll over at midnight
    date = new Date(+date - rolloverHour * 36e5);
    if (count > maxCount) maxCount = count;
    const floored = floorDay(date);
    if (floored < rangeStart || floored > rangeEnd) continue;
    const index = countDays(rangeStart, floored);
    const weekNumber = countWeeks(rangeStart, floored, weekday);
    const weekDay = countDays(floorWeek(floored, weekday), floored);
    dayMap.set(index, { day, count, weekNumber, weekDay, date, today: countDays(today, floored) === 0 });
  }
  if (!maxCount) return null;

  const earliestLoaded = offsetDay(today, -365);
  const totalDays = countDays(rangeStart, rangeEnd) + 1;
  for (let i = 0; i < totalDays; i++) {
    const date = offsetDay(rangeStart, i);
    const isFuture = countDays(today, date) > 0;
    if (!isFuture && revlogRange === "year" && date < earliestLoaded) continue;
    if (!dayMap.has(i)) {
      dayMap.set(i, {
        day: countDays(today, date),
        count: 0,
        weekNumber: countWeeks(rangeStart, date, weekday),
        weekDay: countDays(floorWeek(date, weekday), date),
        date,
        future: isFuture || undefined,
        today: countDays(today, date) === 0 || undefined,
      });
    }
  }
  return {
    days: Array.from(dayMap.values()),
    start: rangeStart,
    end: rangeEnd,
    weeks: countWeeks(rangeStart, rangeEnd, weekday) + 1,
    maxCount,
  };
}

/**
 * How dark each number of reviews is drawn, from 1 to 4. The days studied are
 * split at their quartiles, so a steady learner's still differ; days with the
 * same number stay together, in the shade of their middle. Under ten days have
 * no quartiles worth the name and are measured against the busiest. Days that
 * are all alike are neither light nor dark.
 */
export function dayShades(counts: number[]): Map<number, number> {
  const studied = counts.filter((n) => n > 0).sort((a, b) => a - b);
  const [lowest, busiest] = [studied[0], studied[studied.length - 1]];
  const shades = new Map<number, number>();
  studied.forEach((n, i) => {
    if (shades.has(n)) return;
    const middle = (i + studied.lastIndexOf(n) + 1) / 2;
    if (lowest === busiest) shades.set(n, 3);
    else shades.set(n, studied.length < 10 ? Math.ceil((n / busiest) * 4) : Math.floor((middle / studied.length) * 4) + 1);
  });
  return shades;
}

/** Review totals per Anki day, all kinds together. */
export function dailyTotals(count: { [key: number]: { learn: number; relearn: number; young: number; mature: number; filtered: number } }): Map<number, number> {
  return new Map(
    Object.entries(count).map(([k, v]) => [Number(k), v.learn + v.relearn + v.mature + v.filtered + v.young]),
  );
}
