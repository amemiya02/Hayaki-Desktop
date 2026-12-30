// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { toast } from "sonner";

import * as core from "@/lib/anki/generated/core";
import { SetDeckCollapsedRequest_Scope, type DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";
import { errorMessage } from "@/lib/dom";
import { keys, queryClient } from "@/lib/queries";

function withCollapsed(node: DeckTreeNode, deckId: bigint, collapsed: boolean): DeckTreeNode {
  if (node.deckId === deckId) return { ...node, collapsed };
  return { ...node, children: node.children.map((child) => withCollapsed(child, deckId, collapsed)) };
}

/** Closes or opens a Deck in the list. No count depends on it, so the list shows it at once and the Decks are not counted again. */
export async function setCollapsed(deckId: bigint, collapsed: boolean): Promise<void> {
  const show = (value: boolean) =>
    queryClient.setQueryData<DeckTreeNode>(keys.deckTree, (tree) => tree && withCollapsed(tree, deckId, value), {
      // The counts are as old as before: due-clock.ts goes by their age.
      updatedAt: queryClient.getQueryState(keys.deckTree)?.dataUpdatedAt,
    });
  // A count under way may still return the old state, so it starts over once the core has the new one.
  const counting = queryClient.isFetching({ queryKey: keys.deckTree }) > 0;
  await queryClient.cancelQueries({ queryKey: keys.deckTree });
  show(collapsed);
  try {
    await core.setDeckCollapsed({ deckId, collapsed, scope: SetDeckCollapsedRequest_Scope.REVIEWER }, { quiet: true });
    // Nothing to undo, but the core forgets what Redo would do. And saving a description writes the whole Deck back.
    void queryClient.invalidateQueries({ queryKey: ["undoStatus"] });
    void queryClient.invalidateQueries({ queryKey: ["deck", String(deckId)] });
  } catch (error) {
    show(!collapsed);
    toast.error(errorMessage(error));
  }
  if (counting) void queryClient.invalidateQueries({ queryKey: keys.deckTree });
}
