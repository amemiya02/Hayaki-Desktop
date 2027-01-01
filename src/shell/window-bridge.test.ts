// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (event: { payload: unknown }) => void;

const bus = vi.hoisted(() => ({
  label: "settings",
  emitted: [] as { event: string; payload: unknown }[],
  listeners: new Map<string, Listener[]>(),
  onEmit: null as ((event: string, payload: unknown) => void) | null,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    label: bus.label,
    setTheme: () => Promise.resolve(),
    theme: () => Promise.resolve("light"),
  }),
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: (event: string, payload: unknown) => {
    bus.emitted.push({ event, payload });
    bus.onEmit?.(event, payload);
    return Promise.resolve();
  },
  emitTo: () => Promise.resolve(),
  listen: (event: string, handler: Listener) => {
    const list = bus.listeners.get(event) ?? [];
    list.push(handler);
    bus.listeners.set(event, list);
    return Promise.resolve(() => {
      const current = bus.listeners.get(event);
      if (current) bus.listeners.set(event, current.filter((h) => h !== handler));
    });
  },
}));

function makeWindow() {
  const store = new Map<string, string>();
  const storageListeners: ((e: { key: string | null; oldValue: string | null; newValue: string | null }) => void)[] = [];
  let setCount = 0;
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      setCount++;
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  return {
    store,
    get setCount() {
      return setCount;
    },
    resetSetCount() {
      setCount = 0;
    },
    dispatchStorage(event: { key: string | null; oldValue: string | null; newValue: string | null }) {
      for (const listener of storageListeners) listener(event);
    },
    win: {
      location: { search: "" },
      localStorage,
      addEventListener: (type: string, listener: (e: { key: string | null; oldValue: string | null; newValue: string | null }) => void) => {
        if (type === "storage") storageListeners.push(listener);
      },
      removeEventListener: (type: string, listener: (e: { key: string | null; oldValue: string | null; newValue: string | null }) => void) => {
        if (type === "storage") {
          const idx = storageListeners.indexOf(listener);
          if (idx >= 0) storageListeners.splice(idx, 1);
        }
      },
    },
  };
}

describe("cross-window preference sync (window-bridge)", () => {
  beforeEach(() => {
    vi.resetModules();
    bus.emitted = [];
    bus.listeners.clear();
    bus.onEmit = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("applies a Theme and Appearance change in another window even when localStorage has not replicated yet", async () => {
    // Window A (settings) writes a preference change. Zustand persist fires
    // subscribe() before localStorage.setItem(), and WebView2 replicates
    // localStorage asynchronously across windows.
    const settingsEnv = makeWindow();
    vi.stubGlobal("window", settingsEnv.win);
    bus.label = "settings";

    const settingsPrefs = await import("@/lib/prefs");
    const settingsBridge = await import("@/shell/window-bridge");
    settingsBridge.shareStateAcrossWindows();

    // Capture the exact payload emitted at the moment subscribe() fires, while
    // localStorage in the sender has NOT even been updated yet.
    let localStorageAtEmitTime: string | null = "unset";
    bus.onEmit = (event) => {
      if (event === "hayaki://prefs") localStorageAtEmitTime = settingsEnv.win.localStorage.getItem("hayaki.prefs");
    };

    settingsPrefs.usePrefs.getState().setTheme("sakura");
    settingsPrefs.usePrefs.getState().setAppearance("black");

    // Confirm the Zustand persist race: localStorage was stale when the first emit fired.
    const prefsEmits = bus.emitted.filter((e) => e.event === "hayaki://prefs");
    expect(prefsEmits.length).toBe(2);
    expect(localStorageAtEmitTime).not.toContain('"black"');

    // Now spin up Window B (main) whose localStorage still holds the OLD value ("hayaki" / "system").
    vi.resetModules();
    bus.listeners.clear();
    bus.onEmit = null;
    const mainEnv = makeWindow();
    mainEnv.store.set(
      "hayaki.prefs",
      JSON.stringify({ state: { theme: "hayaki", appearance: "system", sidebarWidth: 248, sidebarCollapsed: false, autoCheckUpdates: true }, version: 2 }),
    );
    vi.stubGlobal("window", mainEnv.win);
    bus.label = "main";

    const mainPrefs = await import("@/lib/prefs");
    const mainBridge = await import("@/shell/window-bridge");
    mainBridge.shareStateAcrossWindows();
    mainEnv.resetSetCount();
    const emitsBefore = bus.emitted.length;

    // Deliver the events emitted by settings while main's localStorage is still stale.
    const mainListeners = bus.listeners.get("hayaki://prefs") ?? [];
    expect(mainListeners.length).toBeGreaterThan(0);
    for (const emitted of prefsEmits) {
      for (const listener of mainListeners) listener({ payload: emitted.payload });
    }
    await Promise.resolve();

    expect(mainPrefs.usePrefs.getState().theme).toBe("sakura");
    expect(mainPrefs.usePrefs.getState().appearance).toBe("black");
    // Applying remote prefs must neither echo back nor overwrite shared localStorage.
    expect(bus.emitted.length).toBe(emitsBefore);
    expect(mainEnv.setCount).toBe(0);
  });

  it("syncs preferences from a browser storage event when a live event was missed, without echoing", async () => {
    const mainEnv = makeWindow();
    const oldRaw = JSON.stringify({ state: { theme: "hayaki", appearance: "system", sidebarWidth: 248, sidebarCollapsed: false, autoCheckUpdates: true }, version: 2 });
    const newRaw = JSON.stringify({ state: { theme: "matcha", appearance: "dark", sidebarWidth: 248, sidebarCollapsed: false, autoCheckUpdates: true }, version: 2 });
    mainEnv.store.set("hayaki.prefs", oldRaw);
    vi.stubGlobal("window", mainEnv.win);
    bus.label = "main";

    const mainPrefs = await import("@/lib/prefs");
    const mainBridge = await import("@/shell/window-bridge");
    mainBridge.shareStateAcrossWindows();
    mainEnv.resetSetCount();
    const emitsBefore = bus.emitted.length;

    mainEnv.store.set("hayaki.prefs", newRaw);
    mainEnv.dispatchStorage({ key: "hayaki.prefs", oldValue: oldRaw, newValue: newRaw });
    await Promise.resolve();

    expect(mainPrefs.usePrefs.getState().theme).toBe("matcha");
    expect(mainPrefs.usePrefs.getState().appearance).toBe("dark");
    expect(bus.emitted.length).toBe(emitsBefore);
    expect(mainEnv.setCount).toBe(0);
  });

  it("ignores a delayed storage event from an earlier click after a newer live event has landed", async () => {
    const mainEnv = makeWindow();
    const hayakiRaw = JSON.stringify({ state: { theme: "hayaki", appearance: "system", sidebarWidth: 248, sidebarCollapsed: false, autoCheckUpdates: true }, version: 2 });
    const sakuraRaw = JSON.stringify({ state: { theme: "sakura", appearance: "system", sidebarWidth: 248, sidebarCollapsed: false, autoCheckUpdates: true }, version: 2 });
    mainEnv.store.set("hayaki.prefs", hayakiRaw);
    vi.stubGlobal("window", mainEnv.win);
    bus.label = "main";

    const mainPrefs = await import("@/lib/prefs");
    const mainBridge = await import("@/shell/window-bridge");
    mainBridge.shareStateAcrossWindows();

    // Live events deliver sakura then matcha first.
    const listeners = bus.listeners.get("hayaki://prefs") ?? [];
    for (const theme of ["sakura", "matcha"] as const) {
      for (const listener of listeners) {
        listener({
          payload: { from: "settings", prefs: { theme, appearance: "system", sidebarWidth: 248, sidebarCollapsed: false, autoCheckUpdates: true } },
        });
      }
    }
    expect(mainPrefs.usePrefs.getState().theme).toBe("matcha");

    // Delayed storage event from the first click arrives later; must not roll back to sakura.
    mainEnv.store.set("hayaki.prefs", sakuraRaw);
    mainEnv.dispatchStorage({ key: "hayaki.prefs", oldValue: hayakiRaw, newValue: sakuraRaw });
    await Promise.resolve();

    expect(mainPrefs.usePrefs.getState().theme).toBe("matcha");
  });
});
