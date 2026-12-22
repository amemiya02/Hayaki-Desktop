// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const core = vi.hoisted(() => ({
  syncCollection: vi.fn(),
  fullUploadOrDownload: vi.fn(() => Promise.resolve()),
  updateNotes: vi.fn(),
  syncMedia: vi.fn(() => Promise.resolve()),
  mediaSyncStatus: vi.fn(() => Promise.resolve({ active: false })),
  latestProgress: vi.fn(() => Promise.resolve({ value: { case: "none" } })),
}));
vi.mock("./anki/generated/core", () => core);

import { create } from "@bufbuild/protobuf";
import { QueryObserver } from "@tanstack/react-query";

import { NoteSchema } from "./anki/proto/anki/notes_pb";
import { SyncCollectionResponse_ChangesRequired as Required, SyncCollectionResponseSchema } from "./anki/proto/anki/sync_pb";
import { onCollectionChange } from "./anki/transport";
import { closeDrafts, openDraft, reopenDrafts } from "./note-draft";
import { keys, onQueriesReset, queryClient } from "./queries";
import { useSync, type SyncAccount } from "./sync";

const alice: SyncAccount = { hkey: "a", username: "alice", endpoint: null, currentEndpoint: null };
const bob: SyncAccount = { hkey: "b", username: "bob", endpoint: null, currentEndpoint: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Answers the shell's commands for one profile. */
function profile(account: Promise<SyncAccount | null>, restored = false) {
  invoke.mockImplementation((command: string) => {
    if (command === "sync_account_get") return account;
    if (command === "sync_prefs_get") return Promise.resolve({ autoSync: false, syncMedia: true });
    if (command === "backup_restored") return Promise.resolve(restored);
    return Promise.reject(new Error(`unexpected ${command}`));
  });
}

describe("the sync store across profiles", () => {
  beforeEach(() => {
    useSync.getState().unload();
    invoke.mockReset();
  });

  it("loads the open profile's account, preferences and restore state", async () => {
    profile(Promise.resolve(alice), true);
    await useSync.getState().load("a");
    const s = useSync.getState();
    expect(s.account).toEqual(alice);
    expect(s.prefs.autoSync).toBe(false);
    expect(s.restored).toBe(true);
    expect(s.loaded).toBe(true);
  });

  it("forgets the previous profile's account as soon as another loads", async () => {
    profile(Promise.resolve(alice));
    await useSync.getState().load("a");

    const pending = deferred<SyncAccount | null>();
    profile(pending.promise);
    const loading = useSync.getState().load("b");
    expect(useSync.getState().account).toBeNull();
    expect(useSync.getState().loaded).toBe(false);

    pending.reject(new Error("no-profile"));
    await expect(loading).rejects.toThrow("no-profile");
    expect(useSync.getState().account).toBeNull();
  });

  it("drops a load that finishes after the profile changed again", async () => {
    const first = deferred<SyncAccount | null>();
    profile(first.promise);
    const stale = useSync.getState().load("a");
    profile(Promise.resolve(bob));
    await useSync.getState().load("b");

    first.resolve(alice);
    await stale;
    expect(useSync.getState().account).toEqual(bob);
  });

  it("forgets the account when the profile closes", async () => {
    profile(Promise.resolve(alice));
    await useSync.getState().load("a");
    useSync.getState().unload();
    expect(useSync.getState().account).toBeNull();
  });

  it("writes the account to the profile it was loaded for", async () => {
    profile(Promise.resolve(alice));
    await useSync.getState().load("a");
    const fallback = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args: unknown) =>
      command === "sync_account_set" ? Promise.resolve() : fallback(command, args),
    );
    await useSync.getState().signOut();
    expect(invoke).toHaveBeenCalledWith("sync_account_set", { profile: "a", account: null });
  });
});

describe("what a sync leaves on screen", () => {
  const answer = (required: Required) => core.syncCollection.mockResolvedValueOnce(create(SyncCollectionResponseSchema, { required }));
  let read: ReturnType<typeof vi.fn<() => Promise<string>>>;
  let hide: () => void;
  const resets = vi.fn();
  let stopResets: () => void;

  beforeEach(async () => {
    profile(Promise.resolve(alice));
    await useSync.getState().load("a");
    useSync.setState({ prefs: { autoSync: false, syncMedia: false } });
    queryClient.clear();
    resets.mockClear();
    stopResets = onQueriesReset(resets);
    read = vi.fn(() => Promise.resolve("tree"));
    hide = new QueryObserver(queryClient, { queryKey: keys.deckTree, queryFn: read, staleTime: Infinity }).subscribe(() => undefined);
    await vi.waitFor(() => expect(queryClient.getQueryData(keys.deckTree)).toBe("tree"));
  });
  afterEach(async () => {
    hide();
    stopResets();
    await closeDrafts("test");
    reopenDrafts();
  });

  it("reads it again after a merge, keeping what is shown until the new answer is there", async () => {
    const changed = vi.fn();
    const stop = onCollectionChange(changed);
    answer(Required.NO_CHANGES);
    await useSync.getState().sync(() => Promise.resolve("cancel"));
    stop();
    expect(read).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(keys.deckTree)).toBe("tree");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0][0]).toMatchObject({ changes: { studyQueues: true, noteText: true, browserTable: true, browserSidebar: true } });
    // Nothing was replaced: the Add window stays as it is.
    expect(resets).not.toHaveBeenCalled();
  });

  it("starts over after a download replaced the collection", async () => {
    answer(Required.FULL_DOWNLOAD);
    await useSync.getState().sync(() => Promise.resolve("download"));
    expect(resets).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("sends typed text that was not saved yet", async () => {
    const order: string[] = [];
    core.updateNotes.mockImplementationOnce(() => Promise.resolve(void order.push("save")));
    core.syncCollection.mockImplementationOnce(() => {
      order.push("sync");
      return Promise.resolve(create(SyncCollectionResponseSchema, { required: Required.NO_CHANGES }));
    });
    openDraft(create(NoteSchema, { id: 1n, fields: ["old"] })).edit({ fields: ["typed"] });
    await useSync.getState().sync(() => Promise.resolve("cancel"));
    expect(order).toEqual(["save", "sync"]);
  });
});
