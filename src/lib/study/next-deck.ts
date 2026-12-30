// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Deck the Finished screen offers next (DESIGN.md › Finished): the
 * first Deck after the finished one, in the Deck list's order and wrapping
 * around, that still has Cards today. The finished Deck's subdecks are
 * skipped: they are done with it. A Deck above it is offered only when it
 * counts more Cards than the finished Deck does (Cards of its own, or of
 * other subdecks), and only after every other Deck; the nearest such Deck
 * comes first. A parent counting no more than the finished Deck would only
 * show the rest of the same Cards.
 */
import type { DeckTreeNode } from "../anki/proto/anki/decks_pb";
import { findDeck, leafName } from "../queries";

export interface NextDeck {
  id: bigint;
  /** The Deck's own name, the last part of its path. */
  name: string;
  /** The full path, `A::B::C`. */
  fullName: string;
  /** New, Learning and Due Cards together. */
  count: number;
}

interface Entry {
  node: DeckTreeNode;
  /** Ids of the Decks above this one, outermost first. */
  ancestors: bigint[];
}

/** Every Deck below the root, parents before their children (pre-order). */
function flatten(root: DeckTreeNode): Entry[] {
  const out: Entry[] = [];
  const walk = (node: DeckTreeNode, ancestors: bigint[]) => {
    for (const child of node.children) {
      out.push({ node: child, ancestors });
      walk(child, [...ancestors, child.deckId]);
    }
  };
  walk(root, []);
  return out;
}

const total = (node: DeckTreeNode): number => node.newCount + node.learnCount + node.reviewCount;

const offer = (node: DeckTreeNode): NextDeck => ({ id: node.deckId, name: leafName(node.name), fullName: node.name, count: total(node) });

export function nextDeckWithCards(root: DeckTreeNode | undefined, currentId: bigint | null | undefined): NextDeck | null {
  if (!root) return null;
  const order = flatten(root);
  const n = order.length;
  // A Deck missing from the tree (or none) starts the walk at the top.
  const at = currentId == null ? -1 : order.findIndex((e) => e.node.deckId === currentId);
  const current = at >= 0 ? order[at] : null;
  for (let i = 1; i <= n; i++) {
    const entry = order[(at + i) % n];
    const id = entry.node.deckId;
    if (id === currentId) continue;
    if (current && (current.ancestors.includes(id) || entry.ancestors.includes(current.node.deckId))) continue;
    if (total(entry.node) > 0) return offer(entry.node);
  }
  if (!current) return null;
  // Nothing else is due: a Deck above with Cards beyond the finished branch, nearest first.
  const finished = total(current.node);
  for (let i = at - 1; i >= 0; i--) {
    const entry = order[i];
    if (current.ancestors.includes(entry.node.deckId) && total(entry.node) > finished) return offer(entry.node);
  }
  return null;
}

/** The core never says that a learning Card is due in less than a minute, even when it is due already. */
const SHORTEST_WAIT_SECS = 60;

/**
 * What Continue on the Finished screen studies: the finished Deck again when
 * the learning Card it waited for is due, or else the next Deck. The core said
 * `secsUntilLearning` when it was asked, `waitedSecs` ago.
 */
export function deckToContinue(
  root: DeckTreeNode | undefined,
  currentId: bigint | null | undefined,
  secsUntilLearning: number,
  waitedSecs: number,
): NextDeck | null {
  const current = currentId == null ? undefined : findDeck(root, currentId);
  if (current && current.learnCount > 0 && secsUntilLearning - waitedSecs <= SHORTEST_WAIT_SECS) return offer(current);
  return nextDeckWithCards(root, currentId);
}
