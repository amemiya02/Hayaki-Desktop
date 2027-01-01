// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The Decks area's outline as rows: what shows, in order, and type-ahead over it. */
import type { DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";
import { localizedNumber } from "@/lib/i18n";
import { leafName } from "@/lib/queries";
import { td } from "@/lib/strings/decks";

/** Accessible name of the Day bar: studied, new, learning and due in the app's language. */
export function dayBarName(studied: number, left: { newCount: number; learnCount: number; reviewCount: number }): string {
  return td("dayBar", {
    studied: localizedNumber(studied),
    new: localizedNumber(left.newCount),
    learn: localizedNumber(left.learnCount),
    due: localizedNumber(left.reviewCount),
  });
}

export interface VisibleRow {
  node: DeckTreeNode;
  depth: number;
  parent: bigint | null;
}

/** The outline's rows in display order, skipping the children of collapsed Decks. */
export function visibleRows(root: DeckTreeNode | undefined): VisibleRow[] {
  const out: VisibleRow[] = [];
  const walk = (node: DeckTreeNode, depth: number, parent: bigint | null) => {
    for (const child of node.children) {
      out.push({ node: child, depth, parent });
      if (!child.collapsed) walk(child, depth + 1, child.deckId);
    }
  };
  if (root) walk(root, 0, null);
  return out;
}

/**
 * The next row whose name starts with `text` (type-ahead, as in Finder). A
 * single letter moves past the selection, so repeating it cycles; a longer
 * prefix may stay on the selection.
 */
export function typeaheadMatch(rows: VisibleRow[], from: number, text: string): VisibleRow | undefined {
  const needle = text.toLocaleLowerCase();
  const start = Math.max(0, text.length > 1 ? from : from + 1);
  const ordered = [...rows.slice(start), ...rows.slice(0, start)];
  return ordered.find((r) => leafName(r.node.name).toLocaleLowerCase().startsWith(needle));
}
