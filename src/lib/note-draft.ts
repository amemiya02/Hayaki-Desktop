// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * A Note's edits on their way to the collection. Three rules keep typed text
 * from being lost:
 *
 * - An edit counts as saved only once the core has taken it. After a failure
 *   it stays here, and the next edit, blur or close tries again.
 * - One save runs at a time, so an older text never lands on a newer one.
 * - What the collection holds replaces the text here only when nothing here is
 *   unsaved, and nothing was typed since it was read.
 */
import { create } from "zustand";

import * as core from "@/lib/anki/generated/core";
import type { Note } from "@/lib/anki/proto/anki/notes_pb";
import { isGone } from "@/lib/anki/transport";

/** Changes from the editor carry this origin. */
export const EDITOR_ORIGIN = "editor";

/** How long after the last edit it is saved. */
export const SAVE_DELAY = 600;

export type SaveState = "idle" | "saving" | "saved" | "error";

export interface DraftHost {
  onState(state: SaveState): void;
  /** Whether an input method is composing: its unfinished text waits. */
  composing(): boolean;
  /** The fields changed other than by typing in them. */
  onAppend(fields: readonly string[]): void;
}

const nobody: DraftHost = { onState: () => undefined, composing: () => false, onAppend: () => undefined };

/** A place in a field: its text on both sides of it, as it is stored. */
export interface Spot {
  index: number;
  before: string;
  after: string;
}

/** Pictures or sounds on their way into a field: each is stored first, and only then is there something to insert. */
export interface Arrival {
  /** Ends, and never rejects, once each file has a name in the media folder or could not be stored. */
  readonly stored: Promise<{ files: string[]; failed: string[] }>;
  /** Where they would go now. */
  spot(): Spot;
  /** Puts them there on screen. */
  place(files: string[]): void;
}

/** The files on their way into one Note. */
export class Arrivals {
  private readonly running = new Map<Arrival, Promise<void>>();
  /** The names of those that could not be stored, until the person goes on without them. */
  private failed: string[] = [];

  get pending(): boolean {
    return this.running.size > 0;
  }

  track(arrival: Arrival): void {
    const done = arrival.stored.then(({ files, failed }) => {
      // Handed over meanwhile.
      if (!this.running.delete(arrival)) return;
      const { failed: before } = this;
      if (files.length) arrival.place(files);
      // Only now: placing them changes the field, as typing in it does.
      this.failed = [...before, ...failed];
    });
    this.running.set(arrival, done);
  }

  /** The person went on after what has failed so far. */
  acknowledge(): void {
    this.failed = [];
  }

  /** Resolves when nothing is on its way any more. */
  async settled(): Promise<void> {
    while (this.pending) await Promise.all(this.running.values());
  }

  /** Hands over what is on its way, which is then not put on screen, and the names of those that failed before. */
  take(): { arrivals: Arrival[]; failed: string[] } {
    const taken = { arrivals: [...this.running.keys()], failed: this.failed };
    this.running.clear();
    this.failed = [];
    return taken;
  }
}

/** Drafts being edited, and those left with text the core has not taken. */
const drafts = new Map<bigint, NoteDraft>();

/**
 * How many times another collection is taking the open one's place just now (an
 * import may run into a download), and what the last one says it is doing.
 * Nothing typed meanwhile is saved.
 */
export const useReplacing = create(() => ({ running: 0, what: "" }));

export class NoteDraft {
  fields: readonly string[];
  tags: readonly string[];
  /** The files still being stored for this Note. */
  readonly arriving = new Arrivals();
  /** Counts edits; compare it to tell whether anything was typed in between. */
  version = 0;
  private savedVersion = 0;
  private running: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private host: DraftHost = nobody;
  private closed = false;

  constructor(private note: Note) {
    this.fields = [...note.fields];
    this.tags = [...note.tags];
  }

  get id(): bigint {
    return this.note.id;
  }

  get notetypeId(): bigint {
    return this.note.notetypeId;
  }

  /** Text here is newer than the collection's, or is just being saved. */
  get unsaved(): boolean {
    return this.version !== this.savedVersion || this.running !== null;
  }

  attach(host: DraftHost): void {
    this.host = host;
  }

  edit(change: { fields?: readonly string[]; tags?: readonly string[] }): void {
    if (this.closed) return;
    if (change.fields) this.fields = change.fields;
    if (change.tags) this.tags = change.tags;
    this.version++;
    this.schedule();
  }

  /** Adds to a field whose input is not on screen any more. */
  append(index: number, html: string): void {
    this.edit({ fields: this.fields.map((text, i) => (i === index ? text + html : text)) });
    this.host.onAppend(this.fields);
  }

  /** Takes the Note as read when the draft was at `version`; false when the text here is newer. */
  accept(note: Note, version: number): boolean {
    if (this.unsaved || this.version !== version) return false;
    this.note = note;
    this.fields = [...note.fields];
    this.tags = [...note.tags];
    return true;
  }

  /** Saves now, unless an input method is composing. Resolves true once the core has everything typed so far. */
  flush(): Promise<boolean> {
    if (this.unsaved && this.running === null && this.host.composing()) {
      this.schedule();
      return Promise.resolve(false);
    }
    return this.save();
  }

  /** The editor is done with this Note. Text that cannot be saved is kept for when it is opened again. */
  async leave(): Promise<boolean> {
    this.host = nobody;
    let stored = await this.save();
    // A picture still being stored belongs to this Note all the same, and `closeDrafts` must find the draft until then.
    while (this.arriving.pending) {
      await this.arriving.settled();
      stored = await this.save();
    }
    if (stored && this.host === nobody && drafts.get(this.id) === this) drafts.delete(this.id);
    return stored;
  }

  /** What was typed so far is not to be saved any more. */
  discard(): void {
    clearTimeout(this.timer);
    this.savedVersion = this.version;
  }

  /** Nothing typed here, now or later, is to be saved any more. */
  close(): void {
    this.discard();
    this.closed = true;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /** Saves now, unfinished input method text included. */
  save(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.version === this.savedVersion && this.running === null) return Promise.resolve(true);
    this.running ??= this.run().then((state) => {
      this.running = null;
      // Told last, so a host that asks finds nothing on its way any more.
      this.host.onState(state);
      return state === "saved";
    });
    return this.running;
  }

  private async run(): Promise<"saved" | "error"> {
    // Whatever is typed while a save runs goes with the next one.
    while (this.version !== this.savedVersion) {
      const version = this.version;
      this.host.onState("saving");
      try {
        await core.updateNotes(
          { notes: [{ ...this.note, fields: [...this.fields], tags: [...this.tags] }], skipUndoEntry: false },
          { origin: EDITOR_ORIGIN },
        );
      } catch (error) {
        if (!isGone(error)) return "error";
        // A deleted Note has nowhere to save to.
        this.savedVersion = this.version;
        return "saved";
      }
      // Never back: what was discarded meanwhile stays discarded.
      this.savedVersion = Math.max(this.savedVersion, version);
    }
    return "saved";
  }
}

/** The draft of a Note just read: the one left behind with unsaved text or a file on its way if there is one, or a new one. */
export function openDraft(note: Note): NoteDraft {
  const kept = drafts.get(note.id);
  // Under another Note Type its fields are other fields, and could not be saved.
  if (kept && (kept.unsaved || kept.arriving.pending) && kept.notetypeId === note.notetypeId) {
    kept.accept(note, kept.version);
    return kept;
  }
  const draft = new NoteDraft(note);
  if (useReplacing.getState().running > 0) draft.close();
  else drafts.set(note.id, draft);
  return draft;
}

/**
 * Saves everything typed anywhere in this window, for when the profile is about
 * to close or sync. Editors stay attached: the person may cancel. Resolves false
 * when the core did not take all of it.
 */
export async function saveDrafts(): Promise<boolean> {
  return (await Promise.all([...drafts.values()].map((draft) => draft.save()))).every(Boolean);
}

/** Gives up what the core would not take. Editors go on: the profile may stay open after all. */
export function discardUnsaved(): void {
  for (const draft of drafts.values()) draft.discard();
}

/**
 * Saves what the core will take and lets go of every draft: they belong to the
 * collection open now and must never be saved into another. The same goes for
 * Notes opened from here until the `reopenDrafts` that every call needs.
 */
export async function closeDrafts(what: string): Promise<void> {
  await saveDrafts();
  useReplacing.setState(({ running }) => ({ running: running + 1, what }));
  for (const draft of drafts.values()) draft.close();
  drafts.clear();
}

/** Another collection is open, or this one still is. Editors on screen need opening anew. */
export function reopenDrafts(): void {
  useReplacing.setState(({ running }) => ({ running: running - 1 }));
}
