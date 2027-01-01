// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ newNote: vi.fn(), noteFieldsCheck: vi.fn(), addNote: vi.fn() }));
vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { NoteFieldsCheckResponse_State as CheckState, NoteSchema } from "@/lib/anki/proto/anki/notes_pb";
import { Arrivals } from "@/lib/note-draft";

import { addFieldMinHeight, AddStep, fieldsAfterAdd, fieldsEditedSince, type AddForm, type AddOutcome } from "./add-step";

/** A promise the test settles itself: the collection is busy until then. */
function held<T>() {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (release = resolve));
  return { promise, release };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The Add window's side: two fields, the second one pinned. */
function open(fields = ["cat", "pinned"]) {
  const screen = {
    fields,
    notetypeId: 1n,
    deckId: 1n,
    /** An input method is at work: Add has nothing to take. */
    composing: false,
    addsWithoutCloze: true,
    arriving: new Arrivals(),
    running: [] as boolean[],
    outcomes: [] as AddOutcome[],
    /** A file pasted into a field, where `|` is in it or at its end. `store` says what came of it. */
    paste(index: number) {
      const file = held<{ files: string[]; failed: string[] }>();
      screen.arriving.track({
        stored: file.promise,
        spot: () => {
          const [before, after = ""] = screen.fields[index].split("|");
          return { index, before, after };
        },
        place: (files) => {
          screen.fields = screen.fields.map((text, i) => (i === index ? text + files.map((name) => `<img src="${name}">`).join("") : text));
        },
      });
      return (files: string[], failed: string[] = []) => file.release({ files, failed });
    },
  };
  const form: AddForm = {
    arriving: screen.arriving,
    press: () =>
      screen.composing
        ? null
        : { note: create(NoteSchema, { guid: "read-once", notetypeId: screen.notetypeId, fields: screen.fields.map((text) => text.replace("|", "")) }), deckId: screen.deckId },
    pinned: (index) => index === 1,
    addWithoutCloze: async () => screen.addsWithoutCloze,
    onRunning: (running) => screen.running.push(running),
    onOutcome: (outcome) => {
      screen.outcomes.push(outcome);
      if (outcome.kind === "added") screen.fields = fieldsAfterAdd(screen.fields, outcome.pressed.note.fields, [false, true], ["", ""]);
    },
  };
  return { screen, step: new AddStep(() => form) };
}
/** The fields of every Note the core was given. */
const sent = () => core.addNote.mock.calls.map(([request]) => request.note.fields);
const kinds = ({ outcomes }: { outcomes: AddOutcome[] }) => outcomes.map(({ kind }) => kind);

let nextId = 1n;
beforeEach(() => {
  core.newNote.mockReset().mockImplementation(async ({ ntid }) => create(NoteSchema, { notetypeId: ntid, guid: `guid-${nextId++}` }));
  core.noteFieldsCheck.mockReset().mockResolvedValue({ state: CheckState.NORMAL });
  core.addNote.mockReset().mockImplementation(async () => ({ noteId: nextId++ }));
});

describe("adding while the collection is busy", () => {
  it("adds one Note however often Add is pressed, and shows that it is waiting", async () => {
    const { screen, step } = open();
    const check = held<{ state: CheckState }>();
    core.noteFieldsCheck.mockReturnValue(check.promise);
    const presses = [step.add(), step.add()];
    await settle();
    const whileWaiting = [...screen.running];
    check.release({ state: CheckState.NORMAL });
    await Promise.all(presses);
    expect(sent()).toEqual([["cat", "pinned"]]);
    expect(whileWaiting).toEqual([true]);
    expect(screen.running).toEqual([true, false]);
  });

  it("keeps what was typed for the next Note, and empties the rest", async () => {
    const { screen, step } = open(["cat", "pinned"]);
    const add = held<{ noteId: bigint }>();
    core.addNote.mockReturnValue(add.promise);
    const added = step.add();
    await settle();
    screen.fields = ["dog", "pinned"];
    add.release({ noteId: 5n });
    await added;
    expect(sent()).toEqual([["cat", "pinned"]]);
    expect(screen.fields).toEqual(["dog", "pinned"]);

    await step.add();
    expect(screen.fields).toEqual(["", "pinned"]);
  });
});

describe("a picture still being stored when Add is pressed", () => {
  it("is waited for and goes with its own Note, where it was pasted", async () => {
    const { screen, step } = open(["a cat| on a mat", "pinned"]);
    const [one, two] = [screen.paste(0), screen.paste(0)];
    const added = step.add();
    await settle();
    const whileStoring = sent();
    // Side by side as they were pasted, whichever is stored first.
    two(["two.png"]);
    one(["one.png", "one.mp3"]);
    await added;
    expect(whileStoring).toEqual([]);
    expect(sent()).toEqual([['a cat<img src="one.png">[sound:one.mp3]<img src="two.png"> on a mat', "pinned"]]);
  });

  it("does not make what is typed, chosen or pasted meanwhile part of the Note", async () => {
    const { screen, step } = open(["cat", "pinned"]);
    const store = screen.paste(0);
    const added = step.add();
    await settle();
    Object.assign(screen, { fields: ["dog", "pinned"], notetypeId: 2n, deckId: 2n });
    screen.paste(0)(["dog.png"]);
    await settle();
    store(["cat.png"]);
    await added;
    expect(core.addNote.mock.calls.map(([{ note, deckId }]) => [note.notetypeId, deckId, note.fields])).toEqual([[1n, 1n, ['cat<img src="cat.png">', "pinned"]]]);
    expect(screen.fields).toEqual(['dog<img src="dog.png">', "pinned"]);
  });

  it("empties the field it was pasted into", async () => {
    const { screen, step } = open();
    const store = screen.paste(0);
    const added = step.add();
    store(["cat.png"]);
    await added;
    expect(screen.fields).toEqual(["", "pinned"]);
  });

  it("does not drop the Add when an input method is at work by the time it is stored", async () => {
    const { screen, step } = open();
    const store = screen.paste(0);
    const added = step.add();
    screen.composing = true;
    store(["cat.png"]);
    await added;
    expect(sent()).toEqual([['cat<img src="cat.png">', "pinned"]]);
    expect(kinds(screen)).toEqual(["added"]);
  });

  it("stays in a pinned field for the next Note", async () => {
    const { screen, step } = open();
    const store = screen.paste(1);
    const added = step.add();
    screen.fields = ["dog", "pinned"];
    store(["map.png"]);
    await added;
    expect(sent()).toEqual([["cat", 'pinned<img src="map.png">']]);
    expect(screen.fields).toEqual(["dog", 'pinned<img src="map.png">']);
  });

  it("stops the Add when it cannot be stored, and the next press adds the Note without it", async () => {
    const { screen, step } = open();
    screen.paste(0)(["cat.png"]);
    screen.paste(0)([], ["diagram.png"]);
    await step.add();
    expect(sent()).toEqual([]);
    expect(screen.outcomes).toEqual([{ kind: "filesFailed", names: ["diagram.png"] }]);
    // The other one is on screen, as if Add had not been pressed.
    expect(screen.fields).toEqual(['cat<img src="cat.png">', "pinned"]);
    await step.add();
    expect(sent()).toEqual([['cat<img src="cat.png">', "pinned"]]);
  });

  it("stops the Add when it failed just before the press, but not once the person has gone on typing", async () => {
    const { screen, step } = open();
    screen.paste(0)([], ["diagram.png"]);
    await settle();
    await step.add();
    expect(kinds(screen)).toEqual(["filesFailed"]);

    screen.paste(0)([], ["again.png"]);
    await settle();
    screen.arriving.acknowledge();
    await step.add();
    expect(sent()).toEqual([["cat", "pinned"]]);
  });
});

describe("the next Add", () => {
  it("adds a Note with a GUID of its own, by which Anki tells Notes apart on import", async () => {
    const { step } = open();
    await step.add();
    await step.add();
    expect(new Set(core.addNote.mock.calls.map(([{ note }]) => note.guid)).size).toBe(2);
  });

  it("can start after one that had nothing to take, or was refused or failed, and the fields stay", async () => {
    const { screen, step } = open();
    screen.composing = true;
    await step.add();
    expect(screen.running).toEqual([]);
    screen.composing = false;
    core.noteFieldsCheck.mockResolvedValueOnce({ state: CheckState.EMPTY });
    await step.add();
    expect(sent()).toEqual([]);
    core.addNote.mockRejectedValueOnce(new Error("no such Deck"));
    await step.add();
    expect(screen.fields).toEqual(["cat", "pinned"]);
    // The check is a courtesy: the core checks again.
    core.noteFieldsCheck.mockRejectedValueOnce(new Error("busy"));
    await step.add();
    expect(kinds(screen)).toEqual(["refused", "failed", "added"]);
  });

  it("asks about a missing cloze deletion, and gives the picture back when the answer is no", async () => {
    const { screen, step } = open();
    core.noteFieldsCheck.mockResolvedValue({ state: CheckState.MISSING_CLOZE });
    screen.addsWithoutCloze = false;
    screen.paste(0)(["cat.png"]);
    await step.add();
    expect(sent()).toEqual([]);
    expect(screen.fields).toEqual(['cat<img src="cat.png">', "pinned"]);
    screen.addsWithoutCloze = true;
    await step.add();
    expect(sent()).toEqual([['cat<img src="cat.png">', "pinned"]]);
    expect(screen.fields).toEqual(["", "pinned"]);
    expect(kinds(screen)).toEqual(["declined", "added"]);
  });

  it("reports whether fields changed while a failed Add was in flight", async () => {
    const { screen, step } = open(["first", "pinned"]);
    const add = held<{ noteId: bigint }>();
    core.addNote.mockImplementationOnce(() => add.promise.then(() => { throw new Error("db locked"); }));
    const pending = step.add();
    await settle();
    screen.fields = ["second", "pinned"];
    add.release({ noteId: 0n });
    await pending;
    const failed = screen.outcomes[0];
    expect(failed.kind).toBe("failed");
    if (failed.kind === "failed") {
      expect(fieldsEditedSince(screen.fields, failed.pressed.note.fields)).toBe(true);
      expect(fieldsEditedSince(["first", "pinned"], failed.pressed.note.fields)).toBe(false);
    }
  });
});

describe("Add window field heights (B-09)", () => {
  it("gives 64px to the first field, 96px to others, grows the last up to 200px, and drops all to 46px under 560px height", () => {
    expect(addFieldMinHeight(0, 2, 520)).toBe(46);
    expect(addFieldMinHeight(1, 2, 520)).toBe(46);
    expect(addFieldMinHeight(0, 2, 640)).toBe(64);
    expect(addFieldMinHeight(1, 2, 640)).toBeGreaterThanOrEqual(96);
    expect(addFieldMinHeight(1, 2, 640)).toBeLessThanOrEqual(200);
    expect(addFieldMinHeight(0, 2, 840)).toBe(64);
    expect(addFieldMinHeight(1, 2, 840)).toBe(200);
    expect(addFieldMinHeight(0, 4, 640)).toBe(64);
    expect(addFieldMinHeight(1, 4, 640)).toBe(96);
    expect(addFieldMinHeight(2, 4, 640)).toBe(96);
    expect(addFieldMinHeight(3, 4, 640)).toBe(96);
  });
});
