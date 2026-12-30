// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The dialogs a Deck's menu opens, shown once by `DeckDialogsHost`, and
 * deleting a Deck.
 */
import { toast } from "sonner";
import { create } from "zustand";

import { PromptDialog } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";
import { errorMessage } from "@/lib/dom";
import { t, tr } from "@/lib/i18n";
import { leafName, useDeckTree } from "@/lib/queries";
import { undoableToast } from "@/shell/undo";
import { DeckDescriptionDialog } from "@/screens/decks/DeckDescriptionDialog";
import { MoveDeckDialog } from "@/screens/decks/MoveDeckDialog";

interface DeckDialogs {
  renaming: DeckTreeNode | null;
  moving: DeckTreeNode | null;
  describing: bigint | null;
  rename(node: DeckTreeNode | null): void;
  move(node: DeckTreeNode | null): void;
  describe(deckId: bigint | null): void;
}

export const useDeckDialogs = create<DeckDialogs>((set) => ({
  renaming: null,
  moving: null,
  describing: null,
  rename: (renaming) => set({ renaming }),
  move: (moving) => set({ moving }),
  describe: (describing) => set({ describing }),
}));

/** Deletes the Deck, its subdecks and their cards, with Undo in the notice, as Anki does. */
export async function removeDeck(node: DeckTreeNode, origin: string): Promise<void> {
  try {
    const result = await core.removeDecks({ dids: [node.deckId] }, { origin });
    await undoableToast(tr("browsing-cards-deleted", { count: result.count }));
  } catch (error) {
    toast.error(errorMessage(error));
  }
}

/** The rename, move and description dialogs the Deck menus open. Mounted once. */
export function DeckDialogsHost() {
  const { renaming, moving, describing, rename, move, describe } = useDeckDialogs();
  const { data: tree } = useDeckTree();
  const name = renaming?.name ?? "";
  return (
    <>
      <MoveDeckDialog key={moving ? String(moving.deckId) : "none"} deck={moving} root={tree} onClose={() => move(null)} />
      <DeckDescriptionDialog deckId={describing} onClose={() => describe(null)} />
      <PromptDialog
        open={!!renaming}
        title={tr("actions-rename-deck")}
        initial={name}
        // Typing replaces the Deck's own part of the path, so it stays in its parent.
        selectFrom={name.length - leafName(name).length}
        confirm={tr("actions-rename")}
        label={tr("decks-new-deck-name")}
        hint={t("decks.nameHint")}
        onClose={() => rename(null)}
        onSubmit={(newName) => core.renameDeck({ deckId: renaming!.deckId, newName }, { origin: "decks" }).then(() => undefined)}
      />
    </>
  );
}
