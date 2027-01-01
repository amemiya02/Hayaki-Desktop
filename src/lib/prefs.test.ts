// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nativeWindow = vi.hoisted(() => ({
  theme: "light" as "light" | "dark" | null,
  setThemeCalls: [] as ("light" | "dark" | null)[],
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    label: "main",
    setTheme: (next: "light" | "dark" | null) => {
      nativeWindow.setThemeCalls.push(next);
      return Promise.resolve();
    },
    theme: () => Promise.resolve(nativeWindow.theme),
  }),
}));

function makeMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<() => void>();
  const mql = {
    get matches() {
      return matches;
    },
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => listeners.delete(fn),
    set(next: boolean) {
      matches = next;
      for (const fn of listeners) fn();
    },
  };
  return mql;
}

function makeDocument() {
  const classes = new Set<string>();
  return {
    documentElement: {
      dataset: {} as Record<string, string>,
      classList: {
        toggle: (name: string, force?: boolean) => {
          if (force) classes.add(name);
          else classes.delete(name);
        },
        contains: (name: string) => classes.has(name),
      },
    },
  };
}

describe("applyAppearance and system appearance sync", () => {
  beforeEach(() => {
    vi.resetModules();
    nativeWindow.theme = "light";
    nativeWindow.setThemeCalls = [];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reconciles with the native window theme when switching to system while matchMedia still reflects the previous override", async () => {
    // Simulate Windows WebView2 where a prior dark override left matchMedia dark,
    // while resetting the window theme to null restores the OS Light theme.
    const media = makeMedia(true);
    const doc = makeDocument();
    vi.stubGlobal("window", { matchMedia: () => media });
    vi.stubGlobal("document", doc);
    nativeWindow.theme = "light";

    const { applyAppearance, resolveAppearance, watchSystemAppearance } = await import("@/lib/prefs");

    const notifications: string[] = [];
    const stop = watchSystemAppearance(() => notifications.push(resolveAppearance("system")));

    applyAppearance("sakura", "system");
    // Flush the async setTheme(null) -> theme() chain.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(nativeWindow.setThemeCalls).toContain(null);
    expect(doc.documentElement.dataset.theme).toBe("sakura");
    expect(doc.documentElement.dataset.appearance).toBe("light");
    expect(doc.documentElement.classList.contains("dark")).toBe(false);
    expect(resolveAppearance("system")).toBe("light");
    expect(notifications).toContain("light");

    // A later OS change via matchMedia clears the reconciled value and follows the OS.
    media.set(true);
    expect(resolveAppearance("system")).toBe("dark");
    stop();
  });
});
