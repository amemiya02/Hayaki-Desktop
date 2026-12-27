// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it, vi } from "vitest";

import { closeDrafts, reopenDrafts } from "@/lib/note-draft";
import { useSync } from "@/lib/sync";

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

  it("does nothing while another collection takes the open one's place", async () => {
    const run = vi.fn();
    const [remove] = toOptions([{ label: "Delete Deck", run }]) as unknown as { action: () => void }[];
    await closeDrafts("Downloading");
    remove.action();
    expect(run).not.toHaveBeenCalled();
    reopenDrafts();
    remove.action();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does nothing while the dialog of a sync covers the window, and works until it shows", () => {
    const run = vi.fn();
    const dialog = vi.fn((): object | null => null);
    vi.stubGlobal("document", { querySelector: dialog });
    const [remove] = toOptions([{ label: "Delete Deck", run }]) as unknown as { action: () => void }[];
    useSync.setState({ locked: true });
    remove.action();
    expect(run).toHaveBeenCalledTimes(1);
    dialog.mockReturnValue({});
    remove.action();
    expect(run).toHaveBeenCalledTimes(1);
    useSync.setState({ locked: false });
    remove.action();
    expect(run).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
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
