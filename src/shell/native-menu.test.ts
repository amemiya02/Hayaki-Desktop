// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeDrafts, reopenDrafts } from "@/lib/note-draft";
import { useSync } from "@/lib/sync";

import { installMenuBar } from "./menubar";
import { popupMenu, toOptions } from "./native-menu";

/**
 * Tauri's table of menus (2.12 and 2.13): `popup` keeps it locked until the menu closes, and every other command
 * waits for that lock on the main thread, which the open menu needs to close. Such a wait never ends.
 */
const tauri = vi.hoisted(() => {
  const state = { open: null as null | (() => void), frozen: [] as string[], log: [] as string[], failPopup: false };
  const command = (name: string) => {
    if (state.open) {
      state.frozen.push(name);
      return new Promise<never>(() => undefined);
    }
    state.log.push(name);
    return Promise.resolve();
  };
  class Item {
    constructor(readonly name: string) {}
    close = () => command(`close ${this.name}`);
    setAsAppMenu = () => command(`show ${this.name}`);
    setAsWindowsMenuForNSApp = () => command("windows menu");
    setAsHelpMenuForNSApp = () => command("help menu");
    popup = async () => {
      await command(`popup ${this.name}`);
      if (state.failPopup) throw new Error("no menu");
      await new Promise<void>((closed) => {
        state.open = () => {
          state.open = null;
          closed();
        };
      });
    };
  }
  const create = async ({ text, items }: { text?: string; items: { text?: string }[] }) => {
    const name = text ?? items[0]?.text ?? "menu bar";
    await command(`new ${name}`);
    return new Item(name);
  };
  return { state, create };
});
vi.mock("@tauri-apps/api/menu", () => ({ Menu: { new: tauri.create }, Submenu: { new: tauri.create } }));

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

describe("one menu at a time", () => {
  const { state } = tauri;
  const settle = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { location: { search: "" } });
    Object.assign(state, { open: null, frozen: [], log: [], failPopup: false });
  });
  afterEach(async () => {
    state.open?.();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("frees a menu only once the next one has closed", async () => {
    const first = popupMenu([{ label: "A" }]);
    await settle();
    state.open!();
    expect(await first).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    const second = popupMenu([{ label: "B" }]);
    await settle();
    await vi.advanceTimersByTimeAsync(5000);
    expect(state.frozen).toEqual([]);
    expect(state.log).toEqual(["new A", "popup A", "new B", "popup B"]);
    state.open!();
    expect(await second).toBe(true);
    await settle();
    expect(state.log.slice(4)).toEqual(["close A"]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(state.log.slice(4)).toEqual(["close A", "close B"]);
  });

  it("makes no menu while one is open, and then shows only the last that was asked for", async () => {
    const first = popupMenu([{ label: "A" }]);
    await settle();
    const passed = popupMenu([{ label: "B" }]);
    const last = popupMenu([{ label: "C" }]);
    await settle();
    expect(state.frozen).toEqual([]);
    state.open!();
    expect(await first).toBe(true);
    expect(await passed).toBe(true);
    await settle();
    expect(state.log).toEqual(["new A", "popup A", "new C", "popup C"]);
    state.open!();
    expect(await last).toBe(true);
  });

  it("replaces the menu bar only once an open menu has closed", async () => {
    const bar = (edit: string) => installMenuBar("Hayaki", [{ label: "Quit" }], [{ label: edit, items: [{ label: "Undo" }] }]);
    await bar("Edit");
    state.log.length = 0;
    const menu = popupMenu([{ label: "A" }]);
    await settle();
    const skipped = bar("Edit 2");
    const shown = bar("Edit 3");
    await vi.advanceTimersByTimeAsync(5000);
    expect(state.frozen).toEqual([]);
    expect(state.log).toEqual(["new A", "popup A"]);
    state.open!();
    await Promise.all([menu, skipped, shown]);
    expect(state.log).not.toContain("new Edit 2");
    expect(state.log.slice(2, 6)).toEqual(["new Hayaki", "new Edit 3", "new menu bar", "show menu bar"]);
    // The menu bar it replaces is freed in the same turn, before another menu can open.
    expect(state.log).toContain("close Edit");
  });

  it("lets the page draw the menu when the system's fails, and frees what was made", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    state.failPopup = true;
    expect(await popupMenu([{ label: "A" }])).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(state.log).toEqual(["new A", "popup A", "close A"]);
    state.failPopup = false;
    const next = popupMenu([{ label: "B" }]);
    await settle();
    state.open!();
    expect(await next).toBe(true);
  });
});
