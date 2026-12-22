// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { clone, create, type MessageInitShape } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getPreferences, setPreferences } = vi.hoisted(() => ({ getPreferences: vi.fn(), setPreferences: vi.fn() }));
vi.mock("@/lib/anki/generated/core", () => ({ getPreferences, setPreferences }));
const { sendToWindow, toastError } = vi.hoisted(() => ({ sendToWindow: vi.fn(), toastError: vi.fn() }));
vi.mock("@/shell/window-bridge", () => ({ sendToWindow }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { PreferencesSchema, type Preferences } from "@/lib/anki/proto/anki/config_pb";

import { preferencesSaved, savePreference, savePreferenceForSettings } from "./save";

/** The collection's preferences, written group by group as the core writes them. */
let stored: Preferences;

beforeEach(() => {
  sendToWindow.mockReset().mockResolvedValue(true);
  toastError.mockReset();
  stored = create(PreferencesSchema, { scheduling: { rollover: 4, learnAheadSecs: 1200 }, reviewing: { timeLimitSecs: 60 } });
  getPreferences.mockReset().mockImplementation(async () => clone(PreferencesSchema, stored));
  setPreferences.mockReset().mockImplementation(async (sent: MessageInitShape<typeof PreferencesSchema>) => {
    const next = create(PreferencesSchema, sent);
    stored.scheduling = next.scheduling ?? stored.scheduling;
    stored.reviewing = next.reviewing ?? stored.reviewing;
  });
});

describe("saving one preference", () => {
  it("keeps what the collection now holds, though it was replaced since Settings read it", async () => {
    stored = create(PreferencesSchema, { scheduling: { rollover: 2, learnAheadSecs: 600 }, reviewing: { timeLimitSecs: 30 } });
    await savePreference({ group: "scheduling", key: "rollover", value: 5 });
    expect(stored.scheduling).toMatchObject({ rollover: 5, learnAheadSecs: 600 });
    expect(stored.reviewing).toMatchObject({ timeLimitSecs: 30 });
  });

  it("sends only the group it belongs to", async () => {
    await savePreference({ group: "scheduling", key: "rollover", value: 5 });
    expect(setPreferences.mock.calls[0][0]).not.toHaveProperty("reviewing");
  });

  it("loses neither of two quick changes", async () => {
    await Promise.all([savePreference({ group: "scheduling", key: "rollover", value: 5 }), savePreference({ group: "scheduling", key: "learnAheadSecs", value: 300 })]);
    expect(stored.scheduling).toMatchObject({ rollover: 5, learnAheadSecs: 300 });
  });

  it("goes on after a change that failed", async () => {
    setPreferences.mockRejectedValueOnce(new Error("busy"));
    const failed = savePreference({ group: "scheduling", key: "rollover", value: 5 });
    const next = savePreference({ group: "scheduling", key: "learnAheadSecs", value: 300 });
    await expect(failed).rejects.toThrow("busy");
    await next;
    expect(stored.scheduling).toMatchObject({ rollover: 4, learnAheadSecs: 300 });
  });
});

describe("a preference changed in Settings", () => {
  const change = { group: "scheduling", key: "rollover", value: 5 } as const;

  it("is waited for before the profile closes, though a sync still holds the collection", async () => {
    let release = () => undefined as void;
    getPreferences.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(clone(PreferencesSchema, stored)))));
    void savePreferenceForSettings(change);
    let closed = false;
    const closing = preferencesSaved().then(() => (closed = true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(closed).toBe(false);
    release();
    await closing;
    expect(stored.scheduling).toMatchObject({ rollover: 5 });
  });

  it("is answered in Settings, where a failure is shown", async () => {
    await savePreferenceForSettings(change);
    expect(sendToWindow).toHaveBeenLastCalledWith("settings", { kind: "preference-saved", error: null });
    setPreferences.mockRejectedValueOnce(new Error("disk full"));
    await savePreferenceForSettings(change);
    expect(sendToWindow).toHaveBeenLastCalledWith("settings", { kind: "preference-saved", error: "disk full" });
    expect(toastError).not.toHaveBeenCalled();
  });

  it("says so here when it fails after Settings has closed", async () => {
    sendToWindow.mockResolvedValue(false);
    await savePreferenceForSettings(change);
    expect(toastError).not.toHaveBeenCalled();
    setPreferences.mockRejectedValueOnce(new Error("disk full"));
    await savePreferenceForSettings(change);
    expect(toastError).toHaveBeenCalledOnce();
  });
});
