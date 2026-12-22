// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Shared reads from the core, refreshed whenever the collection changes. */
import { QueryClient, useQuery, type QueryKey } from "@tanstack/react-query";

import * as core from "./anki/generated/core";
import type { OpChanges } from "./anki/proto/anki/collection_pb";
import type { DeckTreeNode } from "./anki/proto/anki/decks_pb";
import { useNav } from "./nav";
import { readDueDeckTree } from "./rwkv";
import { onCollectionChange } from "./anki/transport";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      retry: false,
    },
  },
});

type DependsOn = (changes: OpChanges) => boolean;
const counts: DependsOn = (c) => c.studyQueues || c.deck || c.config;
const sources: DependsOn = (c) => c.browserSidebar;
const never: DependsOn = () => false;

/**
 * What the costly reads, and those always on screen, depend on, in the flags
 * the core sets on every change (rslib `ops.rs`), which Anki Desktop's own
 * screens follow. A read that is not listed refreshes after every change, so
 * leaving one out costs time but never shows something old.
 */
const DEPENDS_ON: [prefix: readonly string[], dependsOn: DependsOn][] = [
  [["deckTree"], counts],
  [["congrats"], counts],
  [["studiedCount"], (c) => c.card],
  [["sidebar", "tags"], sources],
  [["sidebar", "notetypes"], sources],
  [["sidebar", "shown"], never],
  [["browse", "row"], (c) => c.browserTable],
  [["browse", "allColumns"], never],
];

function affects(changes: OpChanges, queryKey: QueryKey): boolean {
  const dependsOn = DEPENDS_ON.find(([prefix]) => prefix.every((part, i) => queryKey[i] === part))?.[1];
  if (!dependsOn) return true;
  // A change that names nothing may have touched anything.
  const named = Object.values(changes).some((flag) => flag === true);
  return named ? dependsOn(changes) : dependsOn !== never;
}

/**
 * Marks reads as old, and reads again those on screen. With `later` they are
 * read once Study is left: nothing on the study screen shows them, and
 * counting Decks holds the core while the next Card is waiting for it.
 */
function refresh(predicate: (queryKey: QueryKey) => boolean, later: boolean): void {
  void queryClient.invalidateQueries({ predicate: ({ queryKey }) => predicate(queryKey), refetchType: later ? "none" : "active" });
}

onCollectionChange(({ changes, origin }) => {
  refresh((queryKey) => affects(changes, queryKey), origin === "study" && useNav.getState().route.name === "study");
});
useNav.subscribe((state, prev) => {
  if (prev.route.name === "study" && state.route.name !== "study") {
    void queryClient.refetchQueries({ type: "active", predicate: ({ state }) => state.isInvalidated });
  }
});

/** What is due changed with the clock, not with the collection (see due-clock.ts). */
export function refreshCounts(later: boolean): void {
  refresh(([first]) => first === "deckTree" || first === "congrats", later);
}

/** Anki's next day began: due dates, statistics and "today" all moved. */
export function refreshEverything(later: boolean): void {
  refresh(() => true, later);
}

export const keys = {
  deckTree: ["deckTree"] as const,
  currentDeck: ["currentDeck"] as const,
};

export function useDeckTree() {
  return useQuery({
    queryKey: keys.deckTree,
    queryFn: ({ signal }) => readDueDeckTree(signal),
  });
}

/** The cached Deck tree, for handlers that must read the latest one (a drag that ends after a refresh). */
export function getDeckTree(): DeckTreeNode | undefined {
  return queryClient.getQueryData<DeckTreeNode>(keys.deckTree);
}

export function useCurrentDeck() {
  return useQuery({ queryKey: keys.currentDeck, queryFn: () => core.getCurrentDeck() });
}

/** Totals across the top-level Decks, which already include their children. */
export function totals(root: DeckTreeNode | undefined) {
  let newCount = 0;
  let learnCount = 0;
  let reviewCount = 0;
  for (const child of root?.children ?? []) {
    newCount += child.newCount;
    learnCount += child.learnCount;
    reviewCount += child.reviewCount;
  }
  return { newCount, learnCount, reviewCount, total: newCount + learnCount + reviewCount };
}

/** The last path component of a Deck name (`A::B::C` becomes `C`). */
export function leafName(name: string): string {
  const parts = name.split("::");
  return parts[parts.length - 1];
}

export function findDeck(root: DeckTreeNode | undefined, id: bigint): DeckTreeNode | undefined {
  if (!root) return undefined;
  if (root.deckId === id) return root;
  for (const child of root.children) {
    const found = findDeck(child, id);
    if (found) return found;
  }
  return undefined;
}

const resetListeners = new Set<() => void>();

/** Forgets everything read, and reads what is on screen from the collection that is open now. */
export function rereadCollection(): void {
  queryClient.removeQueries({ type: "inactive" });
  void queryClient.resetQueries({ type: "active" });
}

/** The collection was replaced (another profile, a full download, a .colpkg import, a restore): nothing read before holds, in any window. */
export function resetQueries(): void {
  rereadCollection();
  for (const listener of resetListeners) listener();
}

/** Called after `resetQueries`; returns the unsubscribe function. */
export function onQueriesReset(listener: () => void): () => void {
  resetListeners.add(listener);
  return () => resetListeners.delete(listener);
}
