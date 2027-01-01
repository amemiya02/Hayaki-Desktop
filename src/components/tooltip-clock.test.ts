// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { type Tip, tooltipClock } from "./tooltip-clock";

/** What each tooltip shows now. */
let shown: Record<string, string> = {};
const tip = (name: string): Tip => (now) => {
  if (now) shown[name] = now;
  else delete shown[name];
};
let add = tip("add");
let sync = tip("sync");

beforeEach(() => {
  vi.useFakeTimers();
  shown = {};
  add = tip("add");
  sync = tip("sync");
  // What an earlier test did is long over.
  tooltipClock.key("Tab");
  vi.advanceTimersByTime(10_000);
});
afterEach(() => vi.useRealTimers());

const open = (which: Tip) => {
  tooltipClock.pointerCame(which);
  vi.advanceTimersByTime(500);
};

it("opens half a second after the pointer has come", () => {
  tooltipClock.pointerCame(add);
  vi.advanceTimersByTime(499);
  expect(shown).toEqual({});
  vi.advanceTimersByTime(1);
  expect(shown).toEqual({ add: "waited" });
});

it("does not open when the pointer has left or pressed before", () => {
  tooltipClock.pointerCame(add);
  vi.advanceTimersByTime(300);
  tooltipClock.pointerWent(add);
  vi.advanceTimersByTime(5000);
  expect(shown).toEqual({});
});

it("follows the pointer along a row of buttons without another wait", () => {
  open(add);
  tooltipClock.close(add);
  vi.advanceTimersByTime(150);
  tooltipClock.pointerCame(sync);
  expect(shown).toEqual({ sync: "at once" });
  // Long after it, the wait is whole again.
  tooltipClock.close(sync);
  vi.advanceTimersByTime(250);
  tooltipClock.pointerCame(add);
  expect(shown).toEqual({});
});

it.each([
  ["seconds after", 4000],
  ["soon after", 300],
  ["at the moment of", 0],
])("waits its half second on the next control, %s the key that closed one", (_, later) => {
  open(add);
  tooltipClock.key("a");
  expect(shown).toEqual({});
  vi.advanceTimersByTime(later);
  tooltipClock.pointerCame(sync);
  vi.advanceTimersByTime(499);
  expect(shown).toEqual({});
  vi.advanceTimersByTime(1);
  expect(shown).toEqual({ sync: "waited" });
});

it("waits its half second on the next control when a key kept one from opening", () => {
  tooltipClock.pointerCame(add);
  vi.advanceTimersByTime(300);
  tooltipClock.key("a");
  vi.advanceTimersByTime(5000);
  expect(shown).toEqual({});
  tooltipClock.pointerCame(sync);
  expect(shown).toEqual({});
  vi.advanceTimersByTime(500);
  expect(shown).toEqual({ sync: "waited" });
});

it("stays at a modifier, which alone does nothing", () => {
  open(add);
  tooltipClock.key("Shift");
  expect(shown).toEqual({ add: "waited" });
});

it("names a control that Tab or an arrow leads to, but not one that is given the focus back", () => {
  open(sync);
  tooltipClock.key("Tab");
  tooltipClock.focusCame(add);
  expect(shown).toEqual({ add: "at once" });
  tooltipClock.key("Escape");
  tooltipClock.focusCame(sync);
  expect(shown).toEqual({});
});

it("is one at a time", () => {
  tooltipClock.focusCame(add);
  tooltipClock.pointerCame(sync);
  expect(shown).toEqual({ sync: "at once" });
});

it("does not count a control that has gone from the page as one that is being read", () => {
  open(add);
  tooltipClock.removed(add);
  tooltipClock.pointerCame(sync);
  expect(shown).toEqual({ add: "waited" });
  tooltipClock.removed(sync);
  vi.advanceTimersByTime(5000);
  expect(shown).toEqual({ add: "waited" });
});
