// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ updateNotes: vi.fn() }));
vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { BackendError_Kind, BackendErrorSchema } from "@/lib/anki/proto/anki/backend_pb";
import { NoteSchema } from "@/lib/anki/proto/anki/notes_pb";
import { CoreError } from "@/lib/anki/transport";

import { type Arrival, Arrivals, closeDrafts, discardUnsaved, openDraft, reopenDrafts, SAVE_DELAY, saveDrafts, type SaveState } from "./note-draft";

let nextId = 1n;
const note = (front: string, id = nextId++) => create(NoteSchema, { id, fields: [front, "back"], tags: [] });
const failure = (kind: BackendError_Kind) => new CoreError(create(BackendErrorSchema, { kind, message: "failed" }));

/** The front field of every save, in the order the core received them. */
const sent = () => core.updateNotes.mock.calls.map(([request]) => request.notes[0].fields[0]);

function open(of = note("old")) {
  const states: SaveState[] = [];
  const host = { composing: false };
  const draft = openDraft(of);
  const shown: { fields?: readonly string[] } = {};
  draft.attach({ onState: (s) => states.push(s), composing: () => host.composing, onAppend: (fields) => (shown.fields = fields) });
  return { draft, states, host, shown, type: (front: string) => draft.edit({ fields: [front, "back"] }) };
}

/** A picture pasted into the front field, whose input is gone by the time `store` has it stored. */
function paste({ draft }: ReturnType<typeof open>) {
  const { arrival, store } = file((names) => draft.append(0, `<${names.join()}>`));
  draft.arriving.track(arrival);
  return () => store(["img"]);
}

/** A file on its way into a field, until `store` says what came of it. */
function file(place: (names: string[]) => void = () => undefined) {
  let store!: (files: string[], failed?: string[]) => void;
  const stored: Arrival["stored"] = new Promise((resolve) => (store = (files, failed = []) => resolve({ files, failed })));
  return { arrival: { stored, place, spot: () => ({ index: 0, before: "", after: "" }) } satisfies Arrival, store };
}

beforeEach(() => {
  vi.useFakeTimers();
  core.updateNotes.mockReset().mockResolvedValue({});
});
afterEach(async () => {
  await closeDrafts("test");
  reopenDrafts();
  vi.useRealTimers();
});

describe("a Note's edits", () => {
  it("are saved once, shortly after typing stops", async () => {
    const { type, states, draft } = open();
    type("n");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY - 1);
    type("new");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    expect(sent()).toEqual(["new"]);
    expect(states).toEqual(["saving", "saved"]);
    expect(draft.unsaved).toBe(false);
  });

  it("survive a failed save: what the collection holds does not replace them, and the next try sends them", async () => {
    const { draft, type, states } = open();
    core.updateNotes.mockRejectedValueOnce(failure(BackendError_Kind.DB_ERROR));
    type("typed");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    expect(states.at(-1)).toBe("error");

    expect(draft.accept(note("old", draft.id), draft.version)).toBe(false);
    expect(draft.fields[0]).toBe("typed");
    await expect(draft.flush()).resolves.toBe(true);
    expect(sent()).toEqual(["typed", "typed"]);
    expect(states.at(-1)).toBe("saved");
  });

  it("are saved one at a time, so the newest text lands last", async () => {
    const { draft, type } = open();
    let finish!: () => void;
    core.updateNotes.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    type("first");
    void draft.flush();
    type("second");
    const done = draft.flush();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 3);
    expect(sent()).toEqual(["first"]);
    finish();
    await expect(done).resolves.toBe(true);
    expect(sent()).toEqual(["first", "second"]);
  });

  it("are not replaced by a Note read before they were saved", async () => {
    const { draft, type } = open();
    const readAt = draft.version;
    type("typed");
    await draft.flush();
    expect(draft.unsaved).toBe(false);
    expect(draft.accept(note("old", draft.id), readAt)).toBe(false);
    expect(draft.accept(note("changed elsewhere", draft.id), draft.version)).toBe(true);
    expect(draft.fields[0]).toBe("changed elsewhere");
  });

  it("wait for the input method, but not when the Note is left", async () => {
    const { draft, type, host } = open();
    host.composing = true;
    type("かんじ");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    expect(sent()).toEqual([]);
    await draft.leave();
    expect(sent()).toEqual(["かんじ"]);
    expect(core.updateNotes.mock.calls[0][0].notes[0].id).toBe(draft.id);
  });

  it("are still there when a Note left with a failed save is opened again", async () => {
    const original = note("old");
    const { draft, type } = open(original);
    core.updateNotes.mockRejectedValue(failure(BackendError_Kind.DB_ERROR));
    type("typed");
    await expect(draft.leave()).resolves.toBe(false);
    expect(openDraft(original).fields[0]).toBe("typed");

    core.updateNotes.mockResolvedValue({});
    await draft.leave();
    expect(openDraft(note("read again", original.id)).fields[0]).toBe("read again");
  });

  it("are all saved before the profile closes", async () => {
    const one = open();
    const two = open();
    one.type("one");
    two.type("two");
    await expect(saveDrafts()).resolves.toBe(true);
    expect(sent().sort()).toEqual(["one", "two"]);
  });

  it("are reported when they cannot be saved, so closing can ask first", async () => {
    const { type } = open();
    type("typed");
    core.updateNotes.mockRejectedValueOnce(failure(BackendError_Kind.DB_ERROR));
    await expect(saveDrafts()).resolves.toBe(false);
    await expect(saveDrafts()).resolves.toBe(true);
  });

  it("keep saving and reporting when the close was cancelled", async () => {
    const { type, states } = open();
    type("one");
    await saveDrafts();
    type("two");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    type("three");
    await saveDrafts();
    expect(sent()).toEqual(["one", "two", "three"]);
    expect(states).toEqual(["saving", "saved", "saving", "saved", "saving", "saved"]);
  });

  it("are never saved into another profile", async () => {
    const { draft, type } = open();
    core.updateNotes.mockRejectedValueOnce(failure(BackendError_Kind.DB_ERROR));
    type("could not be saved");
    await closeDrafts("test");
    core.updateNotes.mockClear();
    type("typed while the next one opens");
    const another = open();
    another.type("typed in a Note opened meanwhile");
    reopenDrafts();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    await Promise.all([saveDrafts(), draft.leave(), another.draft.leave()]);
    expect(sent()).toEqual([]);
    expect(openDraft(note("the other profile's", draft.id)).fields[0]).toBe("the other profile's");
  });

  it("go to the profile that closes when they were typed while its last save was running", async () => {
    let finish!: () => void;
    core.updateNotes.mockImplementationOnce(() => new Promise<object>((resolve) => (finish = () => resolve({}))));
    const { type } = open();
    type("typed");
    const closed = closeDrafts("test");
    type("typed more");
    finish();
    await closed;
    expect(sent()).toEqual(["typed", "typed more"]);
    type("too late");
    reopenDrafts();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    expect(sent()).toEqual(["typed", "typed more"]);
  });

  it("typed after a discard are looked after as before, for the profile may stay open", async () => {
    const { draft, type, states } = open();
    core.updateNotes.mockRejectedValueOnce(failure(BackendError_Kind.DB_ERROR));
    type("typed");
    await expect(saveDrafts()).resolves.toBe(false);
    discardUnsaved();
    core.updateNotes.mockClear();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    await draft.flush();
    expect(sent()).toEqual([]);

    type("typed later");
    await expect(saveDrafts()).resolves.toBe(true);
    expect(sent()).toEqual(["typed later"]);
    expect(states.at(-1)).toBe("saved");
  });

  it("are not carried over to another Note Type's fields", async () => {
    const { draft, type } = open();
    core.updateNotes.mockRejectedValue(failure(BackendError_Kind.DB_ERROR));
    type("typed");
    await draft.leave();
    const changed = create(NoteSchema, { id: draft.id, notetypeId: 9n, fields: ["a", "b", "c"], tags: [] });
    expect(openDraft(changed).fields).toEqual(["a", "b", "c"]);
  });

  it("are let go when the Note was deleted", async () => {
    const { draft, type } = open();
    core.updateNotes.mockRejectedValue(failure(BackendError_Kind.NOT_FOUND_ERROR));
    type("typed");
    await expect(draft.leave()).resolves.toBe(true);
    expect(draft.unsaved).toBe(false);
  });
});

describe("a picture still being stored", () => {
  it("goes into the Note it was pasted into when that is left meanwhile", async () => {
    const one = open();
    one.type("typed");
    const store = paste(one);
    const left = one.draft.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent()).toEqual(["typed"]);
    store();
    await expect(left).resolves.toBe(true);
    expect(sent()).toEqual(["typed", "typed<img>"]);
  });

  it("joins what was typed since, in the editor too, when the Note is opened again", async () => {
    const one = open();
    const store = paste(one);
    const left = one.draft.leave();
    const again = open(note("old", one.draft.id));
    again.type("typed since");
    store();
    await left;
    await saveDrafts();
    expect(again.shown.fields).toEqual(["typed since<img>", "back"]);
    expect(sent().at(-1)).toBe("typed since<img>");
  });

  it("does not hide what changed elsewhere before the Note was opened again", async () => {
    const one = open();
    const store = paste(one);
    const left = one.draft.leave();
    expect(openDraft(note("changed elsewhere", one.draft.id)).fields[0]).toBe("changed elsewhere");
    store();
    await left;
    expect(sent()).toEqual(["changed elsewhere<img>"]);
  });

  it("is never saved into another profile", async () => {
    const one = open();
    const store = paste(one);
    const left = one.draft.leave();
    await closeDrafts("test");
    reopenDrafts();
    store();
    await left;
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    expect(sent()).toEqual([]);
  });

  it("is waited for together with one pasted while waiting", async () => {
    const arriving = new Arrivals();
    const placed: string[] = [];
    const [one, two] = [file((names) => placed.push(...names)), file((names) => placed.push(...names))];
    arriving.track(one.arrival);
    const settled = arriving.settled().then(() => [...placed]);
    arriving.track(two.arrival);
    one.store(["a.png"]);
    await vi.advanceTimersByTimeAsync(0);
    two.store(["b.png"]);
    await expect(settled).resolves.toEqual(["a.png", "b.png"]);
  });

  it("is not put on screen once it was handed over", async () => {
    const arriving = new Arrivals();
    const place = vi.fn();
    const { arrival, store } = file(place);
    arriving.track(arrival);
    expect(arriving.take()).toEqual({ arrivals: [arrival], failed: [] });
    store(["a.png"], ["b.png"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(place).not.toHaveBeenCalled();
    expect(arriving.pending).toBe(false);
    expect(arriving.take()).toEqual({ arrivals: [], failed: [] });
  });

  it("is named when it failed, until the person goes on without it", async () => {
    const arriving = new Arrivals();
    // A file that lands changes the field, as typing does, and that must not hide the one that failed.
    const landing = file(() => arriving.acknowledge());
    const failing = file();
    arriving.track(failing.arrival);
    arriving.track(landing.arrival);
    failing.store([], ["a.png"]);
    await vi.advanceTimersByTimeAsync(0);
    landing.store(["b.png"], ["c.png"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(arriving.take().failed).toEqual(["a.png", "c.png"]);

    const again = file();
    arriving.track(again.arrival);
    again.store([], ["a.png"]);
    await vi.advanceTimersByTimeAsync(0);
    arriving.acknowledge();
    expect(arriving.take().failed).toEqual([]);
  });
});
