// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * One Add, from the press to the Note in the collection. The core can keep it
 * waiting for as long as a sync or a database check runs, and the person goes
 * on: a second press must not add the Note twice, and what is typed meanwhile
 * belongs to the next Note. A picture still being stored belongs to this one.
 */
import * as core from "@/lib/anki/generated/core";
import { NoteFieldsCheckResponse_State as CheckState, type Note } from "@/lib/anki/proto/anki/notes_pb";
import type { Arrivals } from "@/lib/note-draft";

import { ORIGIN } from "./notetype";

export type AddOutcome =
  | { kind: "added"; note: Note; deckId: bigint; noteId: bigint }
  /** Pictures or sounds of this Note, by name, could not be stored. */
  | { kind: "filesFailed"; names: string[] }
  /** The fields cannot make a Note as they are. */
  | { kind: "refused"; state: CheckState }
  /** A cloze Note Type without a cloze deletion: Anki asks first. */
  | { kind: "noCloze"; note: Note }
  | { kind: "failed"; error: unknown };

/** What the step needs from the screen, asked at the moment it is needed. */
export interface AddForm {
  /** The files still being stored for a field. */
  readonly arriving: Arrivals;
  /** The Note as it is typed now, or null when there is none to add. */
  note(): Note | null;
  deckId(): bigint | null;
  onRunning(running: boolean): void;
  /** The next Add can start once this is done. */
  onOutcome(outcome: AddOutcome): void | Promise<void>;
}

export class AddStep {
  private running = false;

  constructor(private readonly form: () => AddForm) {}

  /** Adds the Note in the fields. Another press before it is done is the same press. */
  add(): Promise<void> {
    return this.run(async () => {
      const names = await this.form().arriving.settled();
      if (names.length) return { kind: "filesFailed", names };
      const note = this.form().note();
      if (!note) return null;
      const { state } = await core.noteFieldsCheck(note).catch(() => ({ state: CheckState.NORMAL }));
      switch (state) {
        case CheckState.EMPTY:
        case CheckState.NOTETYPE_NOT_CLOZE:
        case CheckState.FIELD_NOT_CLOZE:
          return { kind: "refused", state };
        case CheckState.MISSING_CLOZE:
          return { kind: "noCloze", note };
        default:
          return this.store(note);
      }
    });
  }

  /** Adds a Note the person was asked about. */
  addAnyway(note: Note): Promise<void> {
    return this.run(() => this.store(note));
  }

  private async store(note: Note): Promise<AddOutcome | null> {
    const deckId = this.form().deckId();
    if (deckId === null) return null;
    const { noteId } = await core.addNote({ note, deckId }, { origin: ORIGIN });
    return { kind: "added", note, deckId, noteId };
  }

  private async run(step: () => Promise<AddOutcome | null>): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.form().onRunning(true);
    try {
      const outcome = await step().catch((error: unknown): AddOutcome => ({ kind: "failed", error }));
      if (outcome) await this.form().onOutcome(outcome);
    } finally {
      this.running = false;
      this.form().onRunning(false);
    }
  }
}

/** The fields after an Add: empty again, except those to `keep` and those that no longer hold what was sent. */
export function fieldsAfterAdd(current: readonly string[], sent: readonly string[], keep: readonly boolean[], empty: readonly string[]): string[] {
  return current.map((value, i) => (keep[i] || value !== sent[i] ? value : (empty[i] ?? "")));
}
