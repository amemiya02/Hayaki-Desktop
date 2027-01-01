// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { scrollFadeMask } from "./scroll-fade";

describe("scrollFadeMask", () => {
  it("returns no mask when nothing overflows", () => {
    expect(scrollFadeMask(false, false)).toBeUndefined();
  });

  it("fades only the bottom 24px at the top of a scrollable list", () => {
    expect(scrollFadeMask(false, true)).toBe("linear-gradient(to bottom, black 0, black calc(100% - 24px), transparent 100%)");
  });

  it("fades both edges by 24px in the middle of a scrollable list", () => {
    expect(scrollFadeMask(true, true)).toBe("linear-gradient(to bottom, transparent 0, black 24px, black calc(100% - 24px), transparent 100%)");
  });

  it("fades only the top 24px at the end of a scrollable list", () => {
    expect(scrollFadeMask(true, false)).toBe("linear-gradient(to bottom, transparent 0, black 24px, black 100%)");
  });
});
