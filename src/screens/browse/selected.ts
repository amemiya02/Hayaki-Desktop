// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** What the selected rows come to, for the dialogs that act on them. */
import * as core from "@/lib/anki/generated/core";
import { tb } from "@/lib/strings/browse";

import type { Mode } from "./config";

/**
 * Names what a dialog acts on: `count` Cards or Notes, whichever `unit` it
 * changes. Where the rows are the other kind and not as many, both are named.
 */
export function selectionLine(unit: Mode, count: number, mode: Mode, rows: number): string {
  if (mode === unit || count === rows) {
    if (unit === "cards") return tb(count === 1 ? "cardsSelectedOne" : "cardsSelected", { count });
    return tb(count === 1 ? "notesSelectedOne" : "notesSelected", { count });
  }
  const [cards, notes] = unit === "cards" ? [count, rows] : [rows, count];
  return tb(notes === 1 ? "cardsOfNote" : "cardsOfNotes", { cards, notes });
}

const CHUNK = 100;
/** The most Notes read for their tags. All of a large collection would take the core many seconds. */
export const MOST_READ = 500;

/**
 * Adds the tags on these Notes to `tags`, in lower case, as it reads them: the
 * core has no call for the tags of many Notes. `isCancelled` stops early.
 * It reads none of more than `MOST_READ` Notes.
 */
export async function readTags(noteIds: readonly bigint[], tags: Set<string>, isCancelled: () => boolean): Promise<void> {
  if (noteIds.length > MOST_READ) return;
  for (let start = 0; start < noteIds.length && !isCancelled(); start += CHUNK) {
    const notes = await Promise.all(noteIds.slice(start, start + CHUNK).map((nid) => core.getNote({ nid })));
    for (const note of notes) for (const tag of note.tags) tags.add(tag.toLowerCase());
  }
}
