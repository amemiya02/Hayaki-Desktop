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

/** Settled once the core is done with the click before. */
let storing: Promise<unknown> = Promise.resolve();
/** Clicks the core is not done with, and whether the Decks are counted again after the last of them. */
let clicks = 0;
let countAgain = false;

/** Closes or opens a Deck in the list. No count depends on it, so the list shows it at once and the Decks are not counted again. */
export async function setCollapsed(deckId: bigint, collapsed: boolean): Promise<void> {
  const show = (value: boolean) =>
    queryClient.setQueryData<DeckTreeNode>(keys.deckTree, (tree) => tree && withCollapsed(tree, deckId, value), {
      // The counts are as old as before: due-clock.ts goes by their age.
      updatedAt: queryClient.getQueryState(keys.deckTree)?.dataUpdatedAt,
    });
  // A count under way may still return the old state, so it starts over once the core has the new one.
  countAgain ||= queryClient.isFetching({ queryKey: keys.deckTree }) > 0;
  clicks++;
  await queryClient.cancelQueries({ queryKey: keys.deckTree });
  show(collapsed);
  try {
    // One at a time: calls that wait for a busy core may run in any order, and the last click has to win.
    const stored = storing.then(() =>
      core.setDeckCollapsed({ deckId, collapsed, scope: SetDeckCollapsedRequest_Scope.REVIEWER }, { quiet: true }),
    );
    storing = stored.catch(() => undefined);
    await stored;
    // Nothing to undo, but the core forgets what Redo would do. And saving a description writes the whole Deck back.
    void queryClient.invalidateQueries({ queryKey: ["undoStatus"] });
    void queryClient.invalidateQueries({ queryKey: ["deck", String(deckId)] });
  } catch (error) {
    show(!collapsed);
    // With other clicks on their way that may not be what is stored.
    countAgain ||= clicks > 1;
    toast.error(errorMessage(error));
  }
  if (--clicks === 0 && countAgain) {
    countAgain = false;
    void queryClient.invalidateQueries({ queryKey: keys.deckTree });
  }
}
