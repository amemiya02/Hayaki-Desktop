// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ noteFieldsCheck: vi.fn(), addNote: vi.fn() }));
vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { NoteFieldsCheckResponse_State as CheckState, NoteSchema } from "@/lib/anki/proto/anki/notes_pb";
import { Arrivals } from "@/lib/note-draft";

import { AddStep, fieldsAfterAdd, type AddForm, type AddOutcome } from "./add-step";

/** A promise the test settles itself: the collection is busy until then. */
function held<T>() {
  let release!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => ([release, fail] = [resolve, reject]));
  return { promise, release, fail };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The Add window's side: two fields, the second one pinned. */
function open(fields = ["cat", "pinned"]) {
  const screen = { fields, arriving: new Arrivals(), running: [] as boolean[], outcomes: [] as AddOutcome[] };
  const form: AddForm = {
    arriving: screen.arriving,
    note: () => create(NoteSchema, { notetypeId: 1n, fields: [...screen.fields] }),
    deckId: () => 1n,
    onRunning: (running) => screen.running.push(running),
    onOutcome: (outcome) => {
      screen.outcomes.push(outcome);
      if (outcome.kind === "added") screen.fields = fieldsAfterAdd(screen.fields, outcome.note.fields, [false, true], ["", ""]);
    },
  };
  return { screen, step: new AddStep(() => form) };
}
/** The fields of every Note the core was given. */
const sent = () => core.addNote.mock.calls.map(([request]) => request.note.fields);

let nextId = 1n;
beforeEach(() => {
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
  it("is waited for and goes with its own Note", async () => {
    const { screen, step } = open();
    const store = held<void>();
    screen.arriving.track(store.promise.then(() => ((screen.fields = ["cat<img>", "pinned"]), [])));
    const added = step.add();
    await settle();
    const whileStoring = sent();
    store.release();
    await added;
    expect(sent()).toEqual([["cat<img>", "pinned"]]);
    expect(whileStoring).toEqual([]);
    expect(screen.fields).toEqual(["", "pinned"]);
  });

  it("stops the Add when it cannot be stored, and the next press adds the Note without it", async () => {
    const { screen, step } = open();
    screen.arriving.track(Promise.resolve(["diagram.png"]));
    await step.add();
    expect(sent()).toEqual([]);
    expect(screen.outcomes).toEqual([{ kind: "filesFailed", names: ["diagram.png"] }]);
    expect(screen.fields).toEqual(["cat", "pinned"]);
    await step.add();
    expect(sent()).toEqual([["cat", "pinned"]]);
  });

  it("stops the Add when it failed just before the press, but not once the person has gone on typing", async () => {
    const { screen, step } = open();
    screen.arriving.track(Promise.resolve(["diagram.png"]));
    await settle();
    await step.add();
    expect(screen.outcomes.map(({ kind }) => kind)).toEqual(["filesFailed"]);

    screen.arriving.track(Promise.resolve(["again.png"]));
    await settle();
    screen.arriving.acknowledge();
    await step.add();
    expect(sent()).toEqual([["cat", "pinned"]]);
  });
});

describe("the next Add", () => {
  it("can start after one that was refused, asked about or failed", async () => {
    const { screen, step } = open();
    core.noteFieldsCheck.mockResolvedValueOnce({ state: CheckState.EMPTY });
    await step.add();
    core.noteFieldsCheck.mockResolvedValueOnce({ state: CheckState.MISSING_CLOZE });
    await step.add();
    expect(sent()).toEqual([]);
    core.addNote.mockRejectedValueOnce(new Error("no such Deck"));
    await step.add();
    expect(screen.fields).toEqual(["cat", "pinned"]);
    await step.add();
    expect(screen.outcomes.map(({ kind }) => kind)).toEqual(["refused", "noCloze", "failed", "added"]);
  });

  it("goes ahead when the check itself fails, and with a Note that was asked about", async () => {
    const { step } = open();
    core.noteFieldsCheck.mockRejectedValueOnce(new Error("busy"));
    await step.add();
    await step.addAnyway(create(NoteSchema, { fields: ["no cloze"] }));
    expect(sent()).toEqual([["cat", "pinned"], ["no cloze"]]);
  });
});
