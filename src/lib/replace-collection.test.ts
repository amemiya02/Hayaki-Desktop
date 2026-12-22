// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Every way another collection takes the open one's place, with a Note still being typed in. */
import { create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, core } = vi.hoisted(() => ({
  invoke: vi.fn(),
  core: { updateNotes: vi.fn(), syncCollection: vi.fn(), fullUploadOrDownload: vi.fn(), syncMedia: vi.fn(), mediaSyncStatus: vi.fn(), latestProgress: vi.fn() },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/lib/anki/generated/core", () => core);
const confirmDiscard = vi.hoisted(() => vi.fn());
vi.mock("@/components/confirm", () => ({ confirm: () => Promise.resolve(true), confirmDiscard }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("./i18n")>()), tr: (key: string) => key }));

import { NoteSchema } from "@/lib/anki/proto/anki/notes_pb";
import { SyncCollectionResponse_ChangesRequired } from "@/lib/anki/proto/anki/sync_pb";
import { restoreBackup } from "@/shell/Backups";

import { importPackage } from "./import";
import { beforeProfileCloseFirst, onProfileClose } from "./lifecycle";
import { setLeaveGuard } from "./nav";
import { openDraft } from "./note-draft";
import type { OpenProfile } from "./profiles";
import { onQueriesReset } from "./queries";
import { askAboutOpenWork } from "./replace-collection";
import { useApp } from "./session-store";
import { useSync } from "./sync";

const profile = (id: string): OpenProfile => ({ id, name: id, folder: id, collectionPath: id, mediaFolder: id, backupFolder: id });
const type = (id: bigint, front: string, draft = openDraft(create(NoteSchema, { id, fields: ["old"], tags: [] }))) => {
  draft.edit({ fields: [front] });
  return draft;
};
/** The text of every save, in the order the core received them. */
const sent = () => core.updateNotes.mock.calls.map(([request]) => request.notes[0].fields[0]);

/** Ends the replacement now running; null while none is. */
let end: { finish(): void; fail(): void } | null;
const replacement = (reply: unknown) =>
  new Promise((resolve, reject) => {
    end = { finish: () => resolve(reply), fail: () => reject(new Error("disk full")) };
  });

const ways: [string, () => Promise<unknown>][] = [
  ["another profile", () => useApp.getState().open("b")],
  ["a restored backup", () => restoreBackup("/backup.colpkg")],
  ["an imported collection", () => importPackage("/other.colpkg")],
  ["a downloaded collection", () => useSync.getState().sync(() => Promise.resolve("download"))],
];

// As the main window does.
beforeProfileCloseFirst(askAboutOpenWork);

beforeEach(() => {
  end = null;
  confirmDiscard.mockReset().mockResolvedValue(false);
  for (const fn of [invoke, ...Object.values(core)]) fn.mockReset().mockResolvedValue({});
  invoke.mockImplementation((command: string, args?: { id?: string }) =>
    ["profile_open", "profile_close", "backup_restore", "collection_import_colpkg"].includes(command)
      ? replacement(profile(args?.id ?? ""))
      : Promise.resolve(command === "profiles_list" ? { profiles: [], lastOpened: null, current: null } : null),
  );
  core.syncCollection.mockResolvedValue({ required: SyncCollectionResponse_ChangesRequired.FULL_DOWNLOAD });
  core.fullUploadOrDownload.mockImplementation(() => replacement({}));
  useApp.setState({ status: "ready", profile: profile("a"), error: null });
  useSync.setState({
    profile: "a",
    phase: "idle",
    account: { hkey: "key", username: "a", endpoint: null, currentEndpoint: null },
    prefs: { autoSync: false, syncMedia: false },
  });
});

describe.each(ways)("text typed when %s takes the place of the collection", (_, replace) => {
  it("is saved before, and never into the new one", async () => {
    const editor = type(1n, "typed before");
    const replacing = replace();
    await vi.waitFor(() => expect(end).not.toBeNull());
    expect(sent()).toEqual(["typed before"]);

    type(1n, "typed meanwhile", editor);
    const another = type(2n, "typed in a Note opened meanwhile");
    end!.finish();
    await replacing;
    // The screens start over, which closes their editors.
    await Promise.all([editor.leave(), another.leave()]);
    expect(sent()).toEqual(["typed before"]);

    await type(1n, "typed after").leave();
    expect(sent()).toEqual(["typed before", "typed after"]);
  });

  it("goes on being saved after a failure, in editors opened anew", async () => {
    const reset = vi.fn();
    const stop = onQueriesReset(reset);
    const replacing = replace();
    await vi.waitFor(() => expect(end).not.toBeNull());
    end!.fail();
    await replacing;
    stop();
    expect(reset).toHaveBeenCalled();
    await type(1n, "typed after").leave();
    expect(sent()).toEqual(["typed after"]);
  });
});

describe.each(ways)("work that %s would take away", (_, replace) => {
  it("is asked about first, and kept", async () => {
    const remove = setLeaveGuard(() => Promise.resolve(false));
    await replace();
    remove();
    expect(end).toBeNull();
  });

  it("is asked about first when it is Note text the core refused", async () => {
    core.updateNotes.mockRejectedValue(new Error("disk full"));
    const editor = type(1n, "refused");
    await replace();
    expect(confirmDiscard).toHaveBeenCalledTimes(1);
    expect(end).toBeNull();

    core.updateNotes.mockReset().mockResolvedValue({});
    await editor.leave();
    expect(sent()).toEqual(["refused"]);
  });
});

describe("a download the sync on close leads to", () => {
  it("does not ask again about work already given up", async () => {
    const asked = vi.fn(() => Promise.resolve(true));
    const removeGuard = setLeaveGuard(asked);
    const removeSync = onProfileClose(async () => void (await useSync.getState().sync(() => Promise.resolve("download"))));
    const closing = useApp.getState().switchProfile();
    await vi.waitFor(() => expect(end).not.toBeNull());
    end!.finish();
    end = null;
    await vi.waitFor(() => expect(end).not.toBeNull());
    end!.finish();
    await closing;
    removeSync();
    removeGuard();
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe("an import during a download", () => {
  it("still saves nothing typed when the download has ended", async () => {
    const downloading = useSync.getState().sync(() => Promise.resolve("download"));
    await vi.waitFor(() => expect(end).not.toBeNull());
    const download = end!;
    end = null;
    const importing = importPackage("/other.colpkg");
    await vi.waitFor(() => expect(end).not.toBeNull());
    download.finish();
    await downloading;
    const editor = type(1n, "typed meanwhile");
    end!.finish();
    await importing;
    await editor.leave();
    expect(sent()).toEqual([]);
  });
});

describe("text typed while the profile closes", () => {
  it("is not kept for the one that is chosen next", async () => {
    const editor = type(1n, "typed before");
    const closing = useApp.getState().switchProfile();
    await vi.waitFor(() => expect(end).not.toBeNull());
    type(1n, "typed meanwhile", editor);
    end!.finish();
    await closing;
    expect(useApp.getState().status).toBe("choose-profile");
    await editor.leave();
    expect(sent()).toEqual(["typed before"]);
  });
});
