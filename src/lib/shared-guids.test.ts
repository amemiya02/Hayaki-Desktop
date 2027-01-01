// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create, toBinary } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, core } = vi.hoisted(() => ({
  invoke: vi.fn(),
  core: {
    syncCollection: vi.fn(),
    fullUploadOrDownload: vi.fn(() => Promise.resolve()),
    updateNotes: vi.fn(() => Promise.resolve()),
    syncMedia: vi.fn(() => Promise.resolve()),
    mediaSyncStatus: vi.fn(() => Promise.resolve({ active: false })),
    latestProgress: vi.fn((): Promise<unknown> => Promise.resolve({ value: { case: "none" } })),
  },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./anki/generated/core", () => core);
vi.mock("./i18n", async (original) => ({
  ...(await original<typeof import("./i18n")>()),
  tr: (key: string) => key,
}));

import { OpChangesWithCountSchema } from "./anki/proto/anki/collection_pb";
import { SyncCollectionResponse_ChangesRequired as Required, SyncCollectionResponseSchema } from "./anki/proto/anki/sync_pb";
import { giveOwnGuids } from "./shared-guids";
import { useSync, type SyncAccount } from "./sync";

const alice: SyncAccount = { hkey: "a", username: "alice", endpoint: null, currentEndpoint: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const repaired = (count: number) => toBinary(OpChangesWithCountSchema, create(OpChangesWithCountSchema, { count, changes: { note: true } })).slice().buffer;

beforeEach(async () => {
  useSync.getState().unload();
  invoke.mockReset();
  for (const call of Object.values(core)) call.mockReset();
  core.latestProgress.mockResolvedValue({ value: { case: "none" } });
  core.syncMedia.mockResolvedValue(undefined);
  core.mediaSyncStatus.mockResolvedValue({ active: false });
  core.updateNotes.mockResolvedValue(undefined);
  invoke.mockImplementation((command: string) => {
    if (command === "sync_account_get") return Promise.resolve(alice);
    if (command === "sync_prefs_get") return Promise.resolve({ autoSync: false, syncMedia: false });
    if (command === "backup_restored") return Promise.resolve(false);
    if (command === "shared_guids_repair") return Promise.resolve(repaired(2));
    return Promise.reject(new Error(`unexpected ${command}`));
  });
  await useSync.getState().load("a");
});

describe("shared-GUID repair and collection sync never overlap", () => {
  it("refuses to run while a collection sync is in progress", async () => {
    const syncGate = deferred<unknown>();
    core.syncCollection.mockReturnValueOnce(syncGate.promise);
    const syncing = useSync.getState().sync(async () => "cancel");
    await vi.waitFor(() => expect(useSync.getState().phase).toBe("syncing"));

    await expect(giveOwnGuids()).rejects.toThrow("sync-must-wait-for-end");
    expect(invoke.mock.calls.filter(([cmd]) => cmd === "shared_guids_repair")).toEqual([]);

    syncGate.resolve(create(SyncCollectionResponseSchema, { required: Required.NO_CHANGES }));
    await syncing;
  });

  it("holds a collection sync until an in-flight repair has finished", async () => {
    const repairGate = deferred<ArrayBuffer>();
    const order: string[] = [];
    const base = invoke.getMockImplementation()!;
    invoke.mockImplementation((command: string) => {
      if (command !== "shared_guids_repair") return base(command);
      order.push("repair:start");
      return repairGate.promise.then((res) => {
        order.push("repair:done");
        return res;
      });
    });
    core.syncCollection.mockImplementationOnce(async () => {
      order.push("sync:start");
      return create(SyncCollectionResponseSchema, { required: Required.NO_CHANGES });
    });

    const repairing = giveOwnGuids();
    await vi.waitFor(() => expect(order).toEqual(["repair:start"]));

    const syncing = useSync.getState().sync(async () => "cancel");
    await new Promise((resolve) => setTimeout(resolve, 10));
    // Sync must not touch the collection while repair is still between GET_NOTE and UPDATE_NOTES.
    expect(core.syncCollection).not.toHaveBeenCalled();

    repairGate.resolve(repaired(3));
    expect(await repairing).toBe(3);
    expect(await syncing).toBe("media-disabled");
    expect(order).toEqual(["repair:start", "repair:done", "sync:start"]);
  });

  it("still runs during a background media sync, which does not touch Notes", async () => {
    useSync.setState({ phase: "media" });
    expect(await giveOwnGuids()).toBe(2);
    useSync.setState({ phase: "idle" });
  });
});
