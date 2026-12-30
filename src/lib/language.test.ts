import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, core, sendToWindow, error } = vi.hoisted(() => ({
  invoke: vi.fn(),
  core: { getPreferences: vi.fn(), setPreferences: vi.fn(() => Promise.resolve()) },
  sendToWindow: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@/shell/window-bridge", () => ({ sendToWindow }));
vi.mock("sonner", () => ({ toast: { error } }));

import { create } from "@bufbuild/protobuf";

import { PreferencesSchema } from "@/lib/anki/proto/anki/config_pb";
import { savePreference } from "@/screens/preferences/save";
import { chooseLanguageForSettings } from "@/shell/WindowSettings";

import { LANGUAGES, languageTag, sameLanguage, storedLanguage } from "./language";
import { setLeaveGuard } from "./nav";

describe("languages", () => {
  it("offers upstream's list sorted by name, each code once", () => {
    expect(LANGUAGES.length).toBeGreaterThan(50);
    expect(new Set(LANGUAGES.map((l) => l.code)).size).toBe(LANGUAGES.length);
    const names = LANGUAGES.map((l) => l.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(LANGUAGES).toContainEqual({ name: "日本語", code: "ja_JP" });
  });

  it("hands the core a BCP 47 tag", () => {
    expect(languageTag("ja_JP")).toBe("ja-JP");
    expect(languageTag("yi")).toBe("yi");
  });

  it("recognises the language the core already runs in", () => {
    expect(sameLanguage("ja-JP", "ja_JP")).toBe(true);
    expect(sameLanguage("JA-jp", "ja_JP")).toBe(true);
    expect(sameLanguage("en-US", "ja_JP")).toBe(false);
    expect(sameLanguage(undefined, "ja_JP")).toBe(false);
  });
});

describe("another language chosen in Settings", () => {
  /** What happened, in order. */
  let order: string[];
  let agrees: boolean;

  beforeEach(() => {
    order = [];
    const stored = new Map([["hayaki.language", "ja_JP"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    });
    vi.stubGlobal("location", { reload: () => void order.push("reload") });
    error.mockReset();
    invoke.mockReset().mockImplementation(async (command: string, args: { langs: string[] }) => void order.push(`${command} ${args.langs}`));
    sendToWindow.mockReset().mockImplementation(async (label: string, message: { kind: string }) => !!order.push(`${label}: ${message.kind}`));
    const remove = setLeaveGuard(async () => {
      order.push("ask");
      return agrees;
    });
    return () => {
      remove();
      vi.unstubAllGlobals();
    };
  });

  it("stays as it was when the person keeps the unsaved work it would discard", async () => {
    agrees = false;
    await chooseLanguageForSettings("en_US");
    expect(order).toEqual(["ask", "settings: language-kept"]);
    expect(storedLanguage()).toBe("ja_JP");
  });

  it("reaches the core before any window starts over", async () => {
    agrees = true;
    await chooseLanguageForSettings("en_US");
    expect(order).toEqual(["ask", "set_core_langs en-US", "settings: language-changed", "add: language-changed", "reload"]);
    expect(storedLanguage()).toBe("en_US");
  });

  it("stays as it was when the core cannot switch", async () => {
    agrees = true;
    invoke.mockReset().mockRejectedValue("collection-in-use");
    await chooseLanguageForSettings("en_US");
    expect(order).toEqual(["ask", "settings: language-kept"]);
    expect(storedLanguage()).toBe("ja_JP");
    expect(error).toHaveBeenCalledWith(expect.any(String), { description: "collection-in-use" });
  });

  it("waits for a preference still being saved before the page starts over", async () => {
    agrees = true;
    let read!: (preferences: object) => void;
    core.getPreferences.mockReturnValueOnce(new Promise((resolve) => (read = resolve)));
    const saving = savePreference({ group: "scheduling", key: "learnAheadSecs", value: 600 });
    const choosing = chooseLanguageForSettings("en_US");
    await vi.waitFor(() => expect(order).toContain("add: language-changed"));
    expect(order).not.toContain("reload");
    read(create(PreferencesSchema));
    await Promise.all([saving, choosing]);
    expect(order.at(-1)).toBe("reload");
  });
});
