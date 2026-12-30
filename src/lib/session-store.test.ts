// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./i18n", async (original) => ({ ...(await original<typeof import("./i18n")>()), setupI18n: () => Promise.resolve() }));

import { beforeProfileCloseFirst, onProfileClose } from "./lifecycle";
import type { OpenProfile, ProfilesState } from "./profiles";
import { useApp } from "./session-store";
import { useSync } from "./sync";

function profile(id: string): OpenProfile {
  return { id, name: id, folder: id, collectionPath: id, mediaFolder: id, backupFolder: id };
}

const twoProfiles: ProfilesState = {
  profiles: [
    { id: "a", name: "a", created: 0 },
    { id: "b", name: "b", created: 0 },
  ],
  lastOpened: "a",
  current: null,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Answers the shell's commands; `open` answers `profile_open`. */
function shell(open: (id: string) => Promise<OpenProfile>) {
  invoke.mockImplementation((command: string, args?: { id?: string }) => {
    if (command === "app_info") return Promise.resolve({ version: "", ankiVersion: "", dataDir: "", langs: [], platform: "" });
    if (command === "profiles_list") return Promise.resolve(twoProfiles);
    if (command === "profile_open") return open(args!.id!);
    if (command === "sync_account_get") return Promise.resolve({ hkey: "key-of-a", username: "a", endpoint: null, currentEndpoint: null });
    if (command === "sync_prefs_get") return Promise.resolve({ autoSync: false, syncMedia: true });
    if (command === "backup_restored") return Promise.resolve(false);
    return Promise.reject(new Error(`unexpected ${command}`));
  });
}

const opened = () => invoke.mock.calls.filter(([command]) => command === "profile_open").map(([, args]) => args.id);

describe("starting the app", () => {
  beforeEach(() => {
    invoke.mockReset();
    useApp.setState({ status: "starting", profile: null, error: null });
  });

  it("opens the last profile once when started twice at the same time", async () => {
    shell((id) => Promise.resolve(profile(id)));
    const first = useApp.getState().boot();
    const second = useApp.getState().boot();
    await Promise.all([first, second]);
    expect(opened()).toEqual(["a"]);
    expect(useApp.getState().status).toBe("ready");
    expect(useApp.getState().profile?.id).toBe("a");
  });

  it("starts again after a start that failed", async () => {
    shell(() => Promise.reject(new Error("No such file or directory (os error 2)")));
    await useApp.getState().boot();
    expect(useApp.getState().status).toBe("error");

    shell((id) => Promise.resolve(profile(id)));
    await useApp.getState().boot();
    expect(useApp.getState().status).toBe("ready");
    expect(opened()).toEqual(["a", "a"]);
  });
});

describe("a collection another program has open", () => {
  it("says so in words", async () => {
    invoke.mockReset();
    shell(() => Promise.reject("collection-in-use"));
    useApp.setState({ status: "starting", profile: null, error: null });
    await useApp.getState().boot();
    expect(useApp.getState()).toMatchObject({ status: "error", error: expect.stringContaining("already open") });
  });
});

describe("a list of profiles that cannot be read", () => {
  const reason = "/data/profiles.json: expected value at line 1 column 1";

  /** Answers as `shell` does, with a `profiles_list` that fails for `why`. */
  function unlisted(why: string) {
    invoke.mockReset();
    shell((id) => Promise.resolve(profile(id)));
    const answer = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args?: { id?: string }) => {
      if (command === "profile_close") return Promise.resolve();
      return command === "profiles_list" ? Promise.reject(why) : answer(command, args);
    });
  }

  it("is reported as such, not taken for a first run", async () => {
    unlisted(reason);
    useApp.setState({ status: "starting", profile: null, profiles: [], firstRun: false, error: null });
    await useApp.getState().boot();
    const { status, firstRun, error } = useApp.getState();
    expect({ status, firstRun }).toEqual({ status: "error", firstRun: false });
    expect(error).toMatch(/list of profiles.*Nothing was changed/);
    expect(error).toContain(reason);
  });

  it("is not blamed when the data folder is not there", async () => {
    // Its drive is not connected: the shell cannot make the folder, and says so before it reads any file.
    unlisted("Permission denied (os error 13)");
    useApp.setState({ status: "starting", profile: null, profiles: [], firstRun: false, error: null });
    await useApp.getState().boot();
    expect(useApp.getState()).toMatchObject({ status: "error", firstRun: false, error: "Permission denied (os error 13)" });
  });

  it("leaves no workspace on screen when the open profile has closed already", async () => {
    unlisted(reason);
    useApp.setState({ status: "ready", profile: profile("a"), profiles: twoProfiles.profiles, firstRun: false, error: null });
    await useApp.getState().switchProfile();
    expect(invoke).toHaveBeenCalledWith("profile_close");
    expect(useApp.getState()).toMatchObject({ status: "error", profile: null, firstRun: false, error: expect.stringContaining(reason) });
  });
});

describe("a profile that does not open", () => {
  it("leaves the way to the other profiles, with nothing to close or sync", async () => {
    const closes = vi.fn(() => Promise.resolve());
    const stops = [beforeProfileCloseFirst(closes), onProfileClose(closes)];
    invoke.mockReset();
    shell((id) => (id === "a" ? Promise.reject("collection is corrupt") : Promise.resolve(profile(id))));
    useApp.setState({ status: "starting", profile: null, error: null });
    await useApp.getState().boot();
    expect(useApp.getState()).toMatchObject({ status: "error", error: "collection is corrupt" });

    useApp.getState().chooseProfile();
    expect(useApp.getState()).toMatchObject({ status: "choose-profile", profiles: twoProfiles.profiles, firstRun: false });
    await useApp.getState().open("b");
    expect(useApp.getState()).toMatchObject({ status: "ready", profile: { id: "b" } });
    expect(closes).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalledWith("profile_close");
    for (const stop of stops) stop();
  });

  it("shows the chooser, not the welcome, when it was the first one made", async () => {
    invoke.mockReset();
    shell(() => Promise.reject("collection is corrupt"));
    useApp.setState({ status: "choose-profile", profile: null, profiles: [], firstRun: true, error: null });
    await useApp.getState().refreshProfiles();
    await useApp.getState().open("a");
    useApp.getState().chooseProfile();
    expect(useApp.getState()).toMatchObject({ status: "choose-profile", firstRun: false });
  });
});

describe("switching profiles", () => {
  it("forgets the open profile's sync account before the next one opens", async () => {
    invoke.mockReset();
    shell((id) => Promise.resolve(profile(id)));
    useApp.setState({ status: "ready", profile: profile("a") });
    await useSync.getState().load("a");
    expect(useSync.getState().account?.hkey).toBe("key-of-a");

    const opening = deferred<OpenProfile>();
    shell(() => opening.promise);
    const switching = useApp.getState().open("b");
    await vi.waitFor(() => expect(opened()).toContain("b"));
    expect(useSync.getState().account).toBeNull();
    expect(useSync.getState().profile).toBeNull();
    opening.resolve(profile("b"));
    await switching;
    expect(useApp.getState().profile?.id).toBe("b");
  });
});
