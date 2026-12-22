// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

/** What the interface shows: the screens and Hayaki's own strings. */
const sources = import.meta.glob<string>(["/src/**/*.tsx", "/src/lib/strings/*.ts"], { query: "?raw", import: "default", eager: true });

describe("a key named on screen", () => {
  it("goes through displayChord, which writes Ctrl as this platform does", () => {
    const byHand = Object.entries(sources).filter(([path, text]) =>
      path.includes("/strings/") ? /["'`][^"'`\n]*\bCtrl\b/.test(text) : /<Kbd[^>]*>\s*Ctrl/.test(text),
    );
    expect(byHand.map(([path]) => path)).toEqual([]);
  });
});
