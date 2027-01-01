// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Which Note the inspector shows. The one in view stays until the next has been
 * read, so a step to another row swaps the two with nothing in between.
 */
import { loadNote, type OpenNote } from "@/components/editor/NoteEditor";
import { openDraft, type DraftHost } from "@/lib/note-draft";

import type { ActionId } from "./keys";

/**
 * Multi-selection actions in Browse's inspector (DESIGN.md › Layout), grouped
 * in row-menu order after the seven flags row. Every id here is one of the row
 * menu's commands and shares its label, key and rules.
 */
export const MULTI_INSPECTOR_GROUPS: readonly (readonly ActionId[])[] = [
  ["toggleMark", "toggleSuspend", "toggleBury"],
  ["changeDeck", "changeNotetype", "setDue", "forget", "gradeNow", "reposition"],
  ["addTags", "removeTags", "findReplace", "exportNotes"],
  ["delete"],
];

/**
 * Steps closer together than this are one run, such as a held arrow key: the
 * first is read at once, and after it only the row the run ends on. A Mac
 * repeats a key every 83 ms unless told otherwise, Windows every 33.
 */
export const RUN = 120;

/** The Note in view. One that could not be read has nothing opened: its editor tries again and says why. */
export interface Shown {
  noteId: bigint;
  opened?: OpenNote;
}

/**
 * Holds a draft until its editor is drawn. The editor that had it before may
 * still be waiting for a picture, and would let go of a draft that nobody has.
 */
const editorToCome: DraftHost = { onState: () => undefined, composing: () => false, onAppend: () => undefined };

export class NoteReader {
  private shown: bigint | null = null;
  private row: bigint | null = null;
  private steppedAt = -Infinity;
  /** When the selected row's Note may be read. */
  private due = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Counts what was asked for, to tell a read that was overtaken. */
  private asked = 0;

  constructor(private readonly show: (shown: Shown | null) => void) {}

  /** Follows the selection to a row. Its Note is undefined until it is known, and null when there is none to show. */
  follow(row: bigint | null, noteId: bigint | null | undefined): void {
    this.stop();
    const now = performance.now();
    if (row !== this.row) {
      this.due = now - this.steppedAt < RUN ? now + RUN : now;
      this.steppedAt = now;
      this.row = row;
    }
    if (noteId === undefined || noteId === this.shown) return;
    if (noteId === null) this.put(null);
    else if (this.due > now) this.timer = setTimeout(() => void this.read(noteId), this.due - now);
    else void this.read(noteId);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.asked++;
  }

  private async read(noteId: bigint): Promise<void> {
    const { asked } = this;
    const note = await loadNote(noteId).catch(() => null);
    if (asked !== this.asked) return;
    if (!note) return this.put({ noteId });
    const draft = openDraft(note.note);
    draft.attach(editorToCome);
    this.put({ noteId, opened: { ...note, draft } });
  }

  private put(shown: Shown | null): void {
    this.shown = shown?.noteId ?? null;
    this.show(shown);
  }
}

/**
 * Enter puts the caret in the Note. While the Note is loading, or the inspector
 * is still to open, that waits until the Note is there. It is dropped when
 * anything else is done first, so that the caret never leaves a place the person
 * has moved it to: what they type there would be saved into the Note.
 */
export class CaretRequest {
  private noteReady = false;
  private waiting: { selection: unknown; from: Element | null } | null = null;

  /** @param place Puts the caret in the Note in view. */
  constructor(private readonly place: () => void) {}

  ask(selection: unknown): void {
    if (this.noteReady) this.place();
    else this.waiting = { selection, from: document.activeElement };
  }

  /** Whether the inspector shows the Note of the selected row. */
  onReady(ready: boolean, selection: unknown): void {
    this.noteReady = ready;
    if (!ready) return;
    const { waiting } = this;
    this.waiting = null;
    if (!waiting || waiting.selection !== selection) return;
    const { activeElement, body } = document;
    // The body has the focus when what had it is gone, such as a field of the Note before.
    if (activeElement === waiting.from || activeElement === body) this.place();
  }

  drop(): void {
    this.waiting = null;
  }
}
