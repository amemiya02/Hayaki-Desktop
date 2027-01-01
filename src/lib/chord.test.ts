// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { ariaChord, displayChord, splitChord, withChord } from "./chord";

/** What the interface shows: the screens and Hayaki's own strings. */
const sources = import.meta.glob<string>(["/src/**/*.tsx", "/src/lib/strings/*.ts"], { query: "?raw", import: "default", eager: true });

describe("a key named on screen", () => {
  it("goes through displayChord, which writes Ctrl as this platform does", () => {
    const byHand = Object.entries(sources).filter(([path, text]) =>
      path.includes("/strings/") ? /["'`][^"'`\n]*\bCtrl\b/.test(text) : /<kbd[^>]*>\s*Ctrl/.test(text),
    );
    expect(byHand.map(([path]) => path)).toEqual([]);
  });
});

describe("splitChord", () => {
  it("separates the keys, and keeps a plus that is one of them", () => {
    expect(splitChord("Ctrl+Shift+D")).toEqual(["Ctrl", "Shift", "D"]);
    expect(splitChord("?")).toEqual(["?"]);
    expect(splitChord("+")).toEqual(["+"]);
    expect(splitChord("Ctrl++")).toEqual(["Ctrl", "+"]);
    expect(splitChord("Ctrl+\\")).toEqual(["Ctrl", "\\"]);
  });
});

describe("a chord as it is read", () => {
  it.each([
    ["Ctrl+F", "\u2318F", "Ctrl+F"],
    ["Ctrl+Shift+I", "\u21E7\u2318I", "Ctrl+Shift+I"],
    ["Ctrl+Alt+Shift+C", "\u2325\u21E7\u2318C", "Ctrl+Alt+Shift+C"],
    ["Ctrl+\\", "\u2318\\", "Ctrl+\\"],
    ["Ctrl++", "\u2318+", "Ctrl++"],
    ["Ctrl+M, M", "\u2318M, M", "Ctrl+M, M"],
    ["Ctrl+Enter", "\u2318\u21A9", "Ctrl+Enter"],
    ["Alt+Up", "\u2325\u2191", "Alt+Up"],
    ["Esc", "\u238B", "Esc"],
    ["Escape", "\u238B", "Esc"],
    ["Tab", "\u21E5", "Tab"],
    ["Home", "\u2196", "Home"],
    ["End", "\u2198", "End"],
    ["PageUp", "\u21DE", "PgUp"],
    ["PageDown", "\u21DF", "PgDn"],
    ["F5", "F5", "F5"],
  ])("writes %s as %s on macOS and as %s elsewhere", (chord, mac, pc) => {
    expect(displayChord(chord, true)).toBe(mac);
    expect(displayChord(chord, false)).toBe(pc);
  });

  it("names the Delete that is there: above Return with Command, the forward one alone", () => {
    expect(displayChord("Delete", true)).toBe("\u2326");
    expect(displayChord("Ctrl+Del", true)).toBe("\u2318\u232B");
    expect(displayChord("Ctrl+Delete", false)).toBe("Ctrl+Del");
  });

  it("shows the real Control key where a chord names Command as well", () => {
    expect(displayChord("Ctrl+Cmd+F", true)).toBe("\u2303\u2318F");
  });

  it("calls the space bar what Anki calls it, on macOS too, whose sign for it is a hairline in an empty cap", () => {
    expect(displayChord("Space", true)).toBe("studying-space");
    expect(displayChord("Shift+Space", true)).toBe("\u21E7studying-space");
    expect(displayChord("Space", false)).toBe("studying-space");
  });

  it("goes in parentheses after a label in a title", () => {
    expect(withChord("Undo", "Ctrl+Z", true)).toBe("Undo (\u2318Z)");
    expect(withChord("Undo", "Ctrl+Z", false)).toBe("Undo (Ctrl+Z)");
    expect(withChord("Undo", undefined, true)).toBe("Undo");
  });
});

it("tells a screen reader a chord by the keys' own names", () => {
  expect(ariaChord("Ctrl+Shift+N", true)).toBe("Meta+Shift+N");
  expect(ariaChord("Ctrl+Shift+N", false)).toBe("Control+Shift+N");
  expect(ariaChord("Ctrl+Cmd+S", true)).toBe("Control+Meta+S");
  expect(ariaChord("Alt+Up", true)).toBe("Alt+ArrowUp");
  expect(ariaChord("Ctrl+Del", false)).toBe("Control+Delete");
  // One key after the other, which the attribute has no way to say.
  expect(ariaChord("Ctrl+M, M", true)).toBeUndefined();
  expect(ariaChord(undefined)).toBeUndefined();
});
