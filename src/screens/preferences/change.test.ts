// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { clone, create } from "@bufbuild/protobuf";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getPreferences, sendToMain, toastError } = vi.hoisted(() => ({ getPreferences: vi.fn(), sendToMain: vi.fn(), toastError: vi.fn() }));
vi.mock("@/lib/anki/generated/core", () => ({ getPreferences }));
vi.mock("@/shell/window-bridge", () => ({ sendToMain }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { PreferencesSchema, type Preferences } from "@/lib/anki/proto/anki/config_pb";

import { changePreference, forgetUnanswered, preferenceAnswered, preferencesQuery } from "./change";

/** What the collection holds. */
let stored: Preferences;
let client: QueryClient;
let close: () => void;

const settled = () => new Promise((resolve) => setTimeout(resolve));
const shown = () => client.getQueryData<Preferences>(preferencesQuery.queryKey)?.scheduling?.rollover;
const change = (value: number) => changePreference(client, { group: "scheduling", key: "rollover", value });
const sent = () => sendToMain.mock.calls.map(([message]) => message.change.value);

beforeEach(async () => {
  stored = create(PreferencesSchema, { scheduling: { rollover: 4 } });
  getPreferences.mockReset().mockImplementation(async () => clone(PreferencesSchema, stored));
  sendToMain.mockReset().mockResolvedValue(undefined);
  toastError.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  close = new QueryObserver(client, preferencesQuery).subscribe(() => undefined);
  await settled();
});
afterEach(() => close());

describe("changing a preference in Settings", () => {
  it("shows it at once, and keeps it while an older one is read again", async () => {
    change(5);
    change(6);
    expect(shown()).toBe(6);
    // The first is saved, which makes every window read the preferences again.
    stored.scheduling!.rollover = 5;
    preferenceAnswered(client, null);
    await client.invalidateQueries();
    expect(shown()).toBe(6);
    stored.scheduling!.rollover = 6;
    preferenceAnswered(client, null);
    await settled();
    expect(shown()).toBe(6);
  });

  it("sends one after the other, so the last one chosen arrives last", async () => {
    let arrived = () => undefined as void;
    sendToMain.mockImplementationOnce(() => new Promise<void>((resolve) => (arrived = resolve)));
    change(5);
    change(6);
    await settled();
    expect(sent()).toEqual([5]);
    arrived();
    await settled();
    expect(sent()).toEqual([5, 6]);
    preferenceAnswered(client, null);
    preferenceAnswered(client, null);
  });

  it("goes back to what the collection holds when it was refused", async () => {
    change(5);
    preferenceAnswered(client, "disk full");
    await settled();
    expect(shown()).toBe(4);
    expect(toastError).toHaveBeenCalledOnce();
  });

  it("goes back too when it could not even be handed over", async () => {
    sendToMain.mockRejectedValueOnce(new Error("no window"));
    change(5);
    await settled();
    await settled();
    expect(shown()).toBe(4);
    expect(toastError).toHaveBeenCalledOnce();
  });

  it("shows what the collection holds once the main window has started over, though no answer came", async () => {
    change(5);
    forgetUnanswered(client);
    await settled();
    expect(shown()).toBe(4);
  });

  it("is not confused by an answer to a change made before Settings was opened again", async () => {
    preferenceAnswered(client, null);
    await settled();
    change(5);
    await client.invalidateQueries();
    expect(shown()).toBe(5);
    preferenceAnswered(client, null);
  });
});
