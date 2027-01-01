// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * One Add, from the press to the Note in the collection. The core can keep it
 * waiting for as long as a sync or a database check runs, and the person goes
 * on meanwhile. So the Note is what the window showed when Add was pressed: a
 * second press must not add it twice, and what is typed, chosen or pasted
 * later belongs to the next one. A picture still being stored then belongs to
 * this one, and joins it without going through the fields on screen.
 */
import { mediaReference } from "@/components/editor/media-src";
import * as core from "@/lib/anki/generated/core";
import { NoteFieldsCheckResponse_State as CheckState, type Note } from "@/lib/anki/proto/anki/notes_pb";
import type { Arrivals, Spot } from "@/lib/note-draft";

import { ORIGIN } from "./notetype";

/** What Add was pressed for. */
export interface Pressed {
  /** With the fields as they were on screen, so without the files still being stored. */
  note: Note;
  deckId: bigint;
}

export type AddOutcome =
  /** `note` is what the collection has now. */
  | { kind: "added"; pressed: Pressed; note: Note; noteId: bigint }
  /** Pictures or sounds of this Note, by name, could not be stored. */
  | { kind: "filesFailed"; names: string[] }
  /** The fields cannot make a Note as they are. */
  | { kind: "refused"; state: CheckState }
  /** The person took the Add back when asked. */
  | { kind: "declined" }
  | { kind: "failed"; pressed: Pressed; error: unknown };

/** What the step needs from the screen, asked at the moment it is needed. */
export interface AddForm {
  /** The files still being stored for a field. */
  readonly arriving: Arrivals;
  /** What there is to add now, or null when there is nothing. */
  press(): Pressed | null;
  /** Whether a field keeps its text for the next Note. */
  pinned(index: number): boolean;
  /** A cloze Note Type without a cloze deletion: Anki asks first. */
  addWithoutCloze(): Promise<boolean>;
  onRunning(running: boolean): void;
  /** The next Add can start once this is done. */
  onOutcome(outcome: AddOutcome): void | Promise<void>;
}

export class AddStep {
  private running = false;

  constructor(private readonly form: () => AddForm) {}

  /** Adds the Note in the fields. Another press before it is done is the same press. */
  async add(): Promise<void> {
    if (this.running) return;
    const pressed = this.form().press();
    if (!pressed) return;
    const { arrivals, failed } = this.form().arriving.take();
    const spots = arrivals.map((arrival) => arrival.spot());
    this.running = true;
    this.form().onRunning(true);
    try {
      const stored = await Promise.all(arrivals.map((arrival) => arrival.stored));
      const names = [...failed, ...stored.flatMap((one) => one.failed)];
      const outcome: AddOutcome = names.length
        ? { kind: "filesFailed", names }
        : await this.send(pressed, withFiles(pressed.note, spots, stored.map((one) => one.files))).catch((error: unknown) => ({ kind: "failed", pressed, error }));
      const told = this.form().onOutcome(outcome);
      // A Note that was not added gets its files on screen after all, and so does a field that keeps its text.
      stored.forEach(({ files }, i) => {
        if (files.length && (outcome.kind !== "added" || this.form().pinned(spots[i].index))) arrivals[i].place(files);
      });
      await told;
    } finally {
      this.running = false;
      this.form().onRunning(false);
    }
  }

  private async send(pressed: Pressed, note: Note): Promise<AddOutcome> {
    const { state } = await core.noteFieldsCheck(note).catch(() => ({ state: CheckState.NORMAL }));
    switch (state) {
      case CheckState.EMPTY:
      case CheckState.NOTETYPE_NOT_CLOZE:
      case CheckState.FIELD_NOT_CLOZE:
        return { kind: "refused", state };
      case CheckState.MISSING_CLOZE:
        if (!(await this.form().addWithoutCloze())) return { kind: "declined" };
    }
    // The core keeps the GUID it is given, and Anki tells Notes apart by it on import.
    const { guid } = await core.newNote({ ntid: note.notetypeId });
    const added = { ...note, guid };
    const { noteId } = await core.addNote({ note: added, deckId: pressed.deckId }, { origin: ORIGIN });
    return { kind: "added", pressed, note: added, noteId };
  }
}

/** The Note with each file in its place. Those for one field go side by side, in the order they were put there. */
function withFiles(note: Note, spots: readonly Spot[], stored: string[][]): Note {
  const fields = [...note.fields];
  for (const { index, before, after } of spots) {
    const names = stored.filter((_, i) => spots[i].index === index).flat();
    fields[index] = before + names.map((name) => mediaReference(name)).join("") + after;
  }
  return { ...note, fields };
}

/** The fields after an Add: empty again, except those to `keep` and those that no longer hold what they held at the press. */
export function fieldsAfterAdd(current: readonly string[], pressed: readonly string[], keep: readonly boolean[], empty: readonly string[]): string[] {
  return current.map((value, i) => (keep[i] || value !== pressed[i] ? value : (empty[i] ?? "")));
}

/** Whether any field was edited while an Add was still in flight. */
export function fieldsEditedSince(current: readonly string[], pressed: readonly string[]): boolean {
  return current.some((value, i) => value !== pressed[i]);
}

/** Minimum height (px) for each field in the Add window (DESIGN.md › Layout). */
export function addFieldMinHeight(index: number, count: number, windowHeight: number): number {
  if (windowHeight > 0 && windowHeight < 560) return 46;
  if (index === 0) return 64;
  if (index === count - 1) {
    const spare = windowHeight - 460 - Math.max(0, count - 2) * 128;
    return Math.min(200, Math.max(96, spare));
  }
  return 96;
}
