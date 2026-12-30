// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { countStep, placeLabels, timeStep } from "./axis";
import { timeTick } from "./format";

describe("steps between gridlines", () => {
  it("count in whole numbers", () => {
    expect([0.2, 1.2, 3, 7, 45, 489, 500].map((n) => countStep(n))).toEqual([1, 2, 5, 10, 50, 500, 500]);
    expect([0.2, 1.2, 2.2, 7, 24, 239, 503].map((n) => countStep(n, true))).toEqual([1, 2, 3, 8, 25, 250, 600]);
  });

  it("measure time as a clock does", () => {
    const minutes = (n: number) => n * 60_000;
    expect([0.05, 3, 4.4, 11, 16, 31, 70].map((n) => timeStep(minutes(n)) / 60_000)).toEqual([5 / 60, 5, 5, 15, 30, 60, 120]);
    expect(timeStep(minutes(60 * 23), true)).toBe(minutes(60 * 25));
  });

  it("name every line in the unit of the step", () => {
    // tr() gives the bare key here, which ends in the unit
    const minute = 60_000;
    expect([0, 1, 2, 3].map((i) => timeTick(i * 30 * minute, 30 * minute))).toEqual(["0", ...Array(3).fill("statistics-elapsed-time-minutes")]);
    expect(timeTick(48 * 60 * minute, 24 * 60 * minute)).toBe("statistics-elapsed-time-hours");
  });
});

describe("labels under the axis", () => {
  it("keeps the ends inside the plot and drops what has no room beside them", () => {
    const placed = placeLabels([{ at: 0, text: "30 days ago" }, { at: 20, text: "-25" }, { at: 150, text: "-10" }, { at: 300, text: "Today" }], 0, 300);
    expect(placed.map((l) => l.text)).toEqual(["30 days ago", "Today", "-10"]);
    const [first, last] = placed;
    expect(first.at).toBeGreaterThan(30);
    expect(last.at).toBeLessThan(290);
  });

  it("writes one label once", () => {
    expect(placeLabels([{ at: 10, text: "Today" }], 0, 300)).toHaveLength(1);
  });
});
