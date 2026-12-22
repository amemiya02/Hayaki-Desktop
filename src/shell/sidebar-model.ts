// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The searches the sidebar's rows stand for. */

/** Anki's search for each fixed row (the browser sidebar's own searches). */
export const FIXED_SEARCHES = {
  // Due now, overdue included, as the Decks area counts it (learning Cards too).
  dueToday: "is:due",
  addedToday: "added:1",
  flagged: "-flag:0",
  suspended: "is:suspended",
} as const;

/** Quotes a name for Anki's search syntax. */
export function searchTerm(field: "tag" | "note", name: string): string {
  const escaped = name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return /[\s"():]/.test(name) || name.includes("*") ? `"${field}:${escaped}"` : `${field}:${escaped}`;
}

/** What is left of a search without the parts the core may write differently. */
const bare = (search: string) => search.replace(/[\s"\\()]/g, "").toLowerCase();

/**
 * The row whose search Browse shows, or null. Browse shows a search the way
 * the core writes it, which can quote and escape it differently from the row.
 * Asking the core about every row would cost a call for each tag, so of the
 * searches this file writes (`ours`) only those that read the same are asked
 * about. A saved search is in the person's own words, so all of those are.
 */
export async function rowShown(
  shown: string,
  saved: string[],
  ours: string[],
  normalize: (search: string) => Promise<string>,
): Promise<string | null> {
  if (ours.includes(shown) || saved.includes(shown)) return shown;
  const text = bare(shown);
  const candidates = [...ours.filter((search) => bare(search) === text), ...saved];
  // A search the core cannot read is one Browse cannot show.
  const written = await Promise.all(candidates.map((search) => normalize(search).catch(() => null)));
  return candidates[written.indexOf(shown)] ?? null;
}
