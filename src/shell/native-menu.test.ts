// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { toOptions } from "./native-menu";

describe("toOptions", () => {
  it("drops leading, trailing and doubled separators", () => {
    const options = toOptions(["-", { label: "A" }, "-", "-", { label: "B" }, "-"]);
    expect(options.map((o) => ("item" in o ? o.item : (o as { text: string }).text))).toEqual(["A", "Separator", "B"]);
  });

  it("keeps disabled items, enabled by default", () => {
    const [a, b] = toOptions([{ label: "A" }, { label: "B", enabled: false }]) as { enabled: boolean }[];
    expect(a.enabled).toBe(true);
    expect(b.enabled).toBe(false);
  });

  it("builds submenus and system items", () => {
    const [sub, copy, hide] = toOptions([
      { label: "Flag", items: [{ label: "Red" }] },
      { label: "", predefined: "Copy" },
      { label: "Hide Hayaki", predefined: "Hide" },
    ]) as unknown as Record<string, unknown>[];
    expect(sub).toMatchObject({ text: "Flag", items: [{ text: "Red" }] });
    expect(copy).toEqual({ item: "Copy" });
    expect(hide).toEqual({ item: "Hide", text: "Hide Hayaki" });
  });

  it("passes the accelerator and id through", () => {
    const [quit] = toOptions([{ label: "Quit", id: "hayaki-quit", accelerator: "CmdOrCtrl+Q" }]) as unknown as Record<string, unknown>[];
    expect(quit).toMatchObject({ id: "hayaki-quit", text: "Quit", accelerator: "CmdOrCtrl+Q" });
  });
});
