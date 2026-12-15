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
