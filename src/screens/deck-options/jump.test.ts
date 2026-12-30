// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { arrived, follow, jumpTo, type Jump } from "./jump";

/** The page passes through these places after a jump that ends at 1000. */
function pass(...tops: number[]): Jump | null {
  let jump: Jump | null = jumpTo(1000);
  for (const top of tops) jump &&= follow(jump, top);
  return jump;
}

describe("a jump to a section", () => {
  it("lasts while the page comes nearer, and after it is there", () => {
    expect(pass(10, 400, 980, 1000)).not.toBeNull();
    expect(arrived(pass(10, 400)!)).toBe(false);
    expect(arrived(pass(10, 400, 1000)!)).toBe(true);
    expect(pass(400, 1000, 999.5, 1000)).not.toBeNull();
  });

  it("allows for the last step of a jump the other way that it cut short", () => {
    // It began at 700, on the way up.
    expect(pass(600, 800, 1000)).not.toBeNull();
  });

  it("is over at once when someone scrolls back, on the way or from its end", () => {
    expect(pass(400, 280)).toBeNull();
    expect(pass(400, 1000, 880)).toBeNull();
  });

  it("is over when the page is scrolled back in steps too small to notice one by one", () => {
    expect(pass(400, 390, 380, 370)).toBeNull();
  });

  it("is over when the page is scrolled on past its end", () => {
    expect(pass(400, 1000, 1100)).toBeNull();
  });
});
