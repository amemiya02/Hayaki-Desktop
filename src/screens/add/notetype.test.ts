// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { clone, create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ getNotetype: vi.fn(), newNote: vi.fn(), updateNotetype: vi.fn() }));
vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { OpChangesSchema } from "@/lib/anki/proto/anki/collection_pb";
import { NoteSchema } from "@/lib/anki/proto/anki/notes_pb";
import { NotetypeSchema, type Notetype } from "@/lib/anki/proto/anki/notetypes_pb";
import { announceRemoteChanges } from "@/lib/anki/transport";

import { onNotetypeChange, pinField, readNotetype, type Shown } from "./notetype";

const field = (name: string, id?: bigint) => ({ name, config: { id } });
const basic = (fields: ReturnType<typeof field>[], qFormat = "{{Front}}") =>
  create(NotetypeSchema, { id: 1n, name: "Basic", fields, templates: [{ name: "Card 1", config: { qFormat } }] });

/** The Note Type as the collection has it, whatever the window shows. */
let stored: Notetype;
beforeEach(() => {
  stored = basic([field("Front"), field("Back")]);
  core.getNotetype.mockReset().mockImplementation(async () => clone(NotetypeSchema, stored));
  core.newNote.mockReset().mockImplementation(async () => create(NoteSchema, { notetypeId: 1n, fields: stored.fields.map(() => "") }));
  core.updateNotetype.mockReset().mockImplementation(async (next: Notetype) => void (stored = clone(NotetypeSchema, next)));
});
const names = () => stored.fields.map((f) => f.name);
const pinned = () => stored.fields.filter((f) => f.config?.sticky).map((f) => f.name);

describe("pinning a field", () => {
  it("keeps a field and a template edit the window has not seen", async () => {
    const shown = stored;
    stored = basic([field("Front"), field("Back"), field("Extra")], "{{Front}} edited");
    await pinField(shown, 0, true);
    expect(names()).toEqual(["Front", "Back", "Extra"]);
    expect(stored.templates[0].config?.qFormat).toBe("{{Front}} edited");
    expect(pinned()).toEqual(["Front"]);
  });

  it("finds the field where it is now, by its id after a rename and by name without one", async () => {
    const shown = basic([field("Front", 7n), field("Back")]);
    stored = basic([field("Back"), field("Question", 7n)]);
    await pinField(shown, 0, true);
    expect(pinned()).toEqual(["Question"]);
    await pinField(shown, 1, true);
    expect(pinned()).toEqual(["Back", "Question"]);
  });

  it("writes nothing when the field is gone", async () => {
    const shown = stored;
    stored = basic([field("Front")]);
    await pinField(shown, 1, true);
    expect(core.updateNotetype).not.toHaveBeenCalled();
  });

  it("does not undo the pin set just before it", async () => {
    const shown = stored;
    await Promise.all([pinField(shown, 0, true), pinField(shown, 1, true)]);
    expect(pinned()).toEqual(["Front", "Back"]);
  });

  it("works again after one that failed", async () => {
    core.updateNotetype.mockRejectedValueOnce(new Error("busy"));
    const failed = pinField(stored, 0, true);
    const next = pinField(stored, 1, true);
    await expect(failed).rejects.toThrow("busy");
    await next;
    expect(pinned()).toEqual(["Back"]);
  });
});

describe("a Note Type changed in another window", () => {
  it("is shown with its new fields, and what was typed stays in the field of that name", async () => {
    let shown: Shown = await readNotetype(1n, () => ({ notetype: null, fields: [] }));
    const stop = onNotetypeChange(() => void readNotetype(1n, () => shown).then((next) => (shown = next)));
    // Typed while the Note Type is on its way, so it is carried over too.
    stored = basic([field("Hint"), field("Front"), field("Back")]);
    announceRemoteChanges(create(OpChangesSchema, { notetype: true }));
    shown.fields = ["typed", ""];
    await vi.waitFor(() => expect(shown.fields).toEqual(["", "typed", ""]));
    expect(shown.notetype?.fields).toHaveLength(3);

    core.getNotetype.mockClear();
    announceRemoteChanges(create(OpChangesSchema, { note: true, card: true }));
    stop();
    announceRemoteChanges(create(OpChangesSchema, { notetype: true }));
    expect(core.getNotetype).not.toHaveBeenCalled();
  });
});
