// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { ankiToday, buildCalendar, calendarRange, countDays, countWeeks, dailyTotals, floorWeek } from "./calendar";

describe("calendar intervals", () => {
  it("floors weeks to the chosen first day", () => {
    // Wednesday 2026-11-18
    const wed = new Date(2026, 10, 18, 15);
    expect(floorWeek(wed, 0)).toEqual(new Date(2026, 10, 15));
    expect(floorWeek(wed, 1)).toEqual(new Date(2026, 10, 16));
    expect(floorWeek(wed, 5)).toEqual(new Date(2026, 10, 13));
    expect(floorWeek(wed, 6)).toEqual(new Date(2026, 10, 14));
  });

  it("counts days and weeks like d3", () => {
    expect(countDays(new Date(2026, 0, 1), new Date(2026, 0, 1, 23))).toBe(0);
    expect(countDays(new Date(2026, 0, 1), new Date(2026, 11, 31))).toBe(364);
    // 2026-01-01 is a Thursday; its Sunday week starts 2025-12-28
    expect(countWeeks(new Date(2026, 0, 1), new Date(2026, 0, 4), 0)).toBe(1);
    expect(countWeeks(new Date(2026, 0, 1), new Date(2026, 0, 3), 0)).toBe(0);
  });
});

describe("buildCalendar", () => {
  const now = new Date(2026, 10, 21, 12);

  it("places reviews on calendar days and marks future days in a calendar year", () => {
    const { start, end } = calendarRange(2026, ankiToday(now, 4));
    const r = buildCalendar(new Map([[0, 5], [-1, 2]]), 4, 0, start, end, "all", now)!;
    expect(r.maxCount).toBe(5);
    const today = r.days.find((d) => d.count === 5)!;
    expect(today.date.getDate()).toBe(21);
    expect(today.today).toBe(true);
    // Saturday in a Sunday-first week
    expect(today.weekDay).toBe(6);
    // All 365 days of 2026 are present: past/today plus future days in surface-2
    expect(r.days.length).toBe(365);
    const future = r.days.filter((d) => d.future);
    expect(future.length).toBe(countDays(now, new Date(2026, 11, 31)));
    expect(r.days.filter((d) => !d.future).length).toBe(countDays(new Date(2026, 0, 1), now) + 1);
  });

  it("opens on the last 12 months with today in the last week and no future days", () => {
    const dates = [
      { label: "1 January", now: new Date(2027, 0, 1, 12), expectedDays: 365 },
      { label: "31 December", now: new Date(2026, 11, 31, 12), expectedDays: 365 },
      { label: "29 February", now: new Date(2024, 1, 29, 12), expectedDays: 366 },
    ];
    for (const { label, now: clock, expectedDays } of dates) {
      for (const weekday of [6, 0, 1]) {
        const today = ankiToday(clock, 4);
        const { start, end } = calendarRange(null, today);
        const r = buildCalendar(new Map([[0, 3], [-10, 8], [-300, 4]]), 4, weekday, start, end, "year", clock)!;
        expect(r.days.length, `${label} weekday=${weekday}`).toBe(expectedDays);
        expect(r.weeks, `${label} weekday=${weekday}`).toBeGreaterThanOrEqual(53);
        expect(r.weeks, `${label} weekday=${weekday}`).toBeLessThanOrEqual(54);
        expect(r.days.some((d) => d.future), `${label} weekday=${weekday}`).toBe(false);
        const todayEntry = r.days.find((d) => d.today)!;
        expect(todayEntry, `${label} weekday=${weekday}`).toBeDefined();
        expect(todayEntry.count, `${label} weekday=${weekday}`).toBe(3);
        expect(todayEntry.weekNumber, `${label} weekday=${weekday}`).toBe(r.weeks - 1);
        expect(todayEntry.date.getFullYear()).toBe(clock.getFullYear());
        expect(todayEntry.date.getMonth()).toBe(clock.getMonth());
        expect(todayEntry.date.getDate()).toBe(clock.getDate());
      }
    }
  });

  it("handles a 4am rollover on 1 January before rollover (still 31 December in Anki)", () => {
    const beforeRollover = new Date(2027, 0, 1, 2, 30);
    const today = ankiToday(beforeRollover, 4);
    expect(today).toEqual(new Date(2026, 11, 31));
    const { start, end } = calendarRange(null, today);
    expect(start).toEqual(new Date(2026, 0, 1));
    expect(end).toEqual(new Date(2026, 11, 31));
    const r = buildCalendar(new Map([[0, 7], [-1, 2]]), 4, 1, start, end, "year", beforeRollover)!;
    const todayEntry = r.days.find((d) => d.today)!;
    expect(todayEntry.count).toBe(7);
    expect(todayEntry.date.getFullYear()).toBe(2026);
    expect(todayEntry.date.getMonth()).toBe(11);
    expect(todayEntry.date.getDate()).toBe(31);
    expect(todayEntry.weekNumber).toBe(r.weeks - 1);
  });

  it("handles a 54-week span in the last 12 months", () => {
    // 2028-12-31 is a Sunday, leap year (2028-01-01 is Saturday): 54 Sunday-first week columns
    const clock = new Date(2028, 11, 31, 12);
    const today = ankiToday(clock, 4);
    const { start, end } = calendarRange(null, today);
    const r = buildCalendar(new Map([[0, 4]]), 4, 0, start, end, "year", clock)!;
    expect(r.days.length).toBe(366);
    expect(r.weeks).toBe(54);
    expect(r.days.find((d) => d.today)!.weekNumber).toBe(53);
  });

  it("returns null without reviews", () => {
    const { start, end } = calendarRange(2026, ankiToday(now, 4));
    expect(buildCalendar(new Map(), 4, 0, start, end, "year", now)).toBeNull();
  });

  it("sums review kinds per day", () => {
    const totals = dailyTotals({ 0: { learn: 1, relearn: 2, young: 3, mature: 4, filtered: 5 } });
    expect(totals.get(0)).toBe(15);
  });
});
