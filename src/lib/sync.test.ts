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
  latestProgress: vi.fn((): Promise<unknown> => Promise.resolve({ value: { case: "none" } })),
}));
vi.mock("./anki/generated/core", () => core);
vi.mock("./i18n", async (original) => ({
  ...(await original<typeof import("./i18n")>()),
  tr: (key: string, args?: { reason?: string }) => (args?.reason ? `${key}: ${args.reason}` : key),
}));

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
    if (command === "collection_backup") return Promise.resolve(true);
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

describe("a full sync", () => {
  /** What the shell and the core were asked, in order. */
  let order: string[];
  let backup: () => Promise<boolean>;

  beforeEach(async () => {
    invoke.mockReset();
    for (const call of Object.values(core)) call.mockReset();
    core.latestProgress.mockResolvedValue({ value: { case: undefined } });
    core.syncMedia.mockResolvedValue(undefined);
    core.mediaSyncStatus.mockResolvedValue({ active: false });
    core.syncCollection.mockResolvedValue({ required: Required.FULL_SYNC, serverMediaUsn: 7 });
    order = [];
    backup = () => Promise.resolve(true);
    core.fullUploadOrDownload.mockImplementation(async () => void order.push("transfer"));
    profile(Promise.resolve(alice));
    const shell = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string, args: unknown) => {
      if (command !== "collection_backup") return shell(command, args);
      order.push("backup");
      return backup();
    });
    await useSync.getState().load("a");
  });

  const run = (choice: "upload" | "download") => useSync.getState().sync(() => Promise.resolve(choice));

  it("backs the collection up before a download replaces it", async () => {
    expect(await run("download")).toBe("done");
    expect(order).toEqual(["backup", "transfer"]);
  });

  it("downloads when nothing changed since the last backup, so none was needed", async () => {
    backup = () => Promise.resolve(false);
    expect(await run("download")).toBe("done");
    expect(order).toEqual(["backup", "transfer"]);
  });

  it("leaves the collection as it is when the backup fails, and says that it was the backup", async () => {
    backup = () => Promise.reject("No space left on device (os error 28)");
    expect(await run("download")).toBe("error");
    expect(order).toEqual(["backup"]);
    expect(useSync.getState().lastError).toBe("profiles-backup-creation-failed: No space left on device (os error 28)");
  });

  it.each(["upload", "download"] as const)("leaves audio and images out of the %s when they are not synced", async (choice) => {
    useSync.setState({ prefs: { autoSync: false, syncMedia: false } });
    expect(await run(choice)).toBe("media-disabled");
    // The core starts a media sync of its own after the transfer whenever it is given the server's count.
    expect(core.fullUploadOrDownload.mock.lastCall).toEqual([expect.objectContaining({ upload: choice === "upload", serverUsn: undefined })]);
    expect(core.syncMedia).not.toHaveBeenCalled();
  });

  it("hands the core the server's media count when they are synced", async () => {
    await run("download");
    expect(core.fullUploadOrDownload.mock.lastCall).toEqual([expect.objectContaining({ upload: false, serverUsn: 7 })]);
  });

  it("makes no backup for an upload, which leaves the collection here alone", async () => {
    expect(await run("upload")).toBe("done");
    expect(order).toEqual(["transfer"]);
  });
});

describe("the collection is locked while it syncs", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    useSync.getState().unload();
    invoke.mockReset();
    for (const call of Object.values(core)) call.mockReset();
    core.updateNotes.mockResolvedValue(undefined);
    core.latestProgress.mockResolvedValue({ value: { case: undefined } });
    core.syncMedia.mockResolvedValue(undefined);
    core.mediaSyncStatus.mockResolvedValue({ active: false });
    profile(Promise.resolve(alice));
    await useSync.getState().load("a");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const locked = () => useSync.getState().locked;
  /** The core's next polled progress. */
  const reports = async (kind: string, value: unknown) => {
    core.latestProgress.mockResolvedValue({ value: { case: kind, value } });
    await vi.advanceTimersByTimeAsync(250);
  };

  it("does not lock while it waits for another operation to end", async () => {
    const collection = deferred<unknown>();
    core.syncCollection.mockReturnValue(collection.promise);
    const syncing = useSync.getState().sync(async () => "cancel");
    await reports("importing", "Processed 100 notes");
    await reports("importing", "Processed 200 notes");
    expect(locked()).toBe(false);

    await reports("normalSync", { stage: "Syncing", added: "", removed: "" });
    expect(locked()).toBe(true);
    collection.reject(new Error("offline"));
    await syncing;
  });

  it("locks when a media sync in the background overwrites the progress", async () => {
    const collection = deferred<unknown>();
    core.syncCollection.mockReturnValue(collection.promise);
    const syncing = useSync.getState().sync(async () => "cancel");
    await reports("mediaSync", { added: "", removed: "", checked: "" });
    expect(locked()).toBe(true);
    collection.reject(new Error("offline"));
    await syncing;
  });

  it("ignores progress that arrives after the sync ended", async () => {
    const late = deferred<unknown>();
    const collection = deferred<unknown>();
    core.syncCollection.mockReturnValue(collection.promise);
    core.latestProgress.mockReturnValue(late.promise);
    const syncing = useSync.getState().sync(async () => "cancel");
    await vi.advanceTimersByTimeAsync(250);
    collection.reject(new Error("offline"));
    await syncing;

    late.resolve({ value: { case: "normalSync", value: { stage: "Syncing", added: "", removed: "" } } });
    await vi.advanceTimersByTimeAsync(0);
    expect(useSync.getState()).toMatchObject({ locked: false, progress: [], share: null });
  });

  it("locks for the collection sync and unlocks before media", async () => {
    const collection = deferred<unknown>();
    const media = deferred<void>();
    core.syncCollection.mockReturnValue(collection.promise);
    core.syncMedia.mockReturnValue(media.promise);
    expect(locked()).toBe(false);

    const syncing = useSync.getState().sync(async () => "cancel");
    await reports("normalSync", { stage: "Syncing", added: "", removed: "" });
    expect(locked()).toBe(true);

    collection.resolve({ required: Required.NO_CHANGES });
    await vi.waitFor(() => expect(useSync.getState().phase).toBe("media"));
    expect(locked()).toBe(false);

    media.resolve();
    expect(await syncing).toBe("done");
    expect(locked()).toBe(false);
  });

  it("unlocks while it asks which collection to keep, then locks for the transfer", async () => {
    const choice = deferred<"upload">();
    const transfer = deferred<void>();
    core.syncCollection.mockResolvedValue({ required: Required.FULL_SYNC });
    core.fullUploadOrDownload.mockReturnValue(transfer.promise);
    const ask = vi.fn(() => choice.promise);

    const syncing = useSync.getState().sync(ask);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledWith("either"));
    expect(locked()).toBe(false);

    choice.resolve("upload");
    await vi.waitFor(() => expect(core.fullUploadOrDownload).toHaveBeenCalled());
    // An upload tidies the collection before it reports progress of its own.
    await reports("normalSync", { stage: "Syncing", added: "", removed: "" });
    expect(locked()).toBe(true);

    transfer.resolve();
    await syncing;
    expect(locked()).toBe(false);
  });

  it("unlocks when the sync fails", async () => {
    const collection = deferred<unknown>();
    core.syncCollection.mockReturnValue(collection.promise);
    const syncing = useSync.getState().sync(async () => "cancel");
    await reports("normalSync", { stage: "Syncing", added: "", removed: "" });
    expect(locked()).toBe(true);
    collection.reject(new Error("offline"));
    expect(await syncing).toBe("error");
    expect(locked()).toBe(false);
  });

  it("unlocks when the transfer fails", async () => {
    core.syncCollection.mockResolvedValue({ required: Required.FULL_UPLOAD });
    const transfer = deferred<void>();
    core.fullUploadOrDownload.mockReturnValue(transfer.promise);
    const syncing = useSync.getState().sync(async () => "upload");
    await reports("fullSync", { transferred: 21, total: 50 });
    expect(useSync.getState()).toMatchObject({ locked: true, share: 0.42 });
    transfer.reject(new Error("offline"));
    expect(await syncing).toBe("error");
    expect(useSync.getState()).toMatchObject({ locked: false, share: null });
  });

  it("reports the transferred share of a full sync, and none for a normal one", async () => {
    const collection = deferred<unknown>();
    core.syncCollection.mockReturnValue(collection.promise);
    const syncing = useSync.getState().sync(async () => "cancel");

    await reports("fullSync", { transferred: 21, total: 50 });
    expect(useSync.getState()).toMatchObject({ share: 0.42, progress: ["42%"] });

    await reports("normalSync", { stage: "Syncing", added: "", removed: "" });
    expect(useSync.getState()).toMatchObject({ share: null, progress: ["Syncing"] });

    collection.reject(new Error("offline"));
    await syncing;
    expect(useSync.getState().share).toBeNull();
  });
});
