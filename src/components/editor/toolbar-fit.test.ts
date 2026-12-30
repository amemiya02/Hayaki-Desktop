// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { DIVIDER, MORE, toolsThatFit } from "./toolbar-fit";

const groups = [["bold", "script"], ["colour"], ["cloze", "attach"]] as const;
const order = ["bold", "colour", "cloze", "script", "attach"] as const;
const widths = { bold: 80, script: 50, colour: 40, cloze: 30, attach: 30 };
const all = 230 + 2 * DIVIDER;

describe("toolsThatFit", () => {
  it("shows every tool, and no “…”, down to the last pixel they need", () => {
    expect(toolsThatFit(groups, order, widths, all)).toBe(5);
    expect(toolsThatFit(groups, order, widths, all - 1)).toBe(4);
  });

  it("keeps the most needed, wherever they stand, and room for “…”", () => {
    const three = 80 + 40 + 30 + 2 * DIVIDER + MORE;
    expect(toolsThatFit(groups, order, widths, three)).toBe(3);
    expect(toolsThatFit(groups, order, widths, three - 1)).toBe(2);
  });

  it("takes no smaller tool in place of a more needed one that does not fit", () => {
    // Attach alone would fit where Script does not.
    expect(toolsThatFit(groups, order, widths, 80 + 40 + 30 + 40 + 2 * DIVIDER + MORE)).toBe(3);
  });

  it("holds when there is room for nothing", () => {
    expect(toolsThatFit(groups, order, widths, 0)).toBe(0);
  });
});
