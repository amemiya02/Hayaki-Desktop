// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import * as core from "@/lib/anki/generated/core";
import { isGone, type CallOptions } from "@/lib/anki/transport";
import { tr } from "@/lib/i18n";

/** Whether the step Undo reverts next is the choice of a Deck. */
export function isDeckChoice(step: string): boolean {
  return step === tr("browsing-select-deck");
}

/** Whether the Deck does not exist. The core lets one be chosen all the same, and then studies Default. */
export function deckIsGone(did: bigint): Promise<boolean> {
  return core.getDeck({ did }).then(() => false, isGone);
}

/**
 * Makes a Deck the current one. The core records that as an undo step of its
 * own, which is not what somebody who just deleted a Deck means to undo when
 * the next one in the list takes its place. So it joins the step before it when
 * that added, deleted or chose a Deck.
 *
 * It joins no other step. Undoing a joined step does what its first part calls
 * for, and undoing a flag, for one, keeps the study queue: the Deck would
 * change back while Study still served the other Deck's Cards.
 */
export async function makeCurrent(did: bigint, options?: CallOptions): Promise<void> {
  const before = await core.getUndoStatus();
  await core.setCurrentDeck({ did }, options);
  if (!isDeckChoice(before.undo) && before.undo !== tr("actions-add-deck") && before.undo !== tr("decks-delete-deck")) return;
  const after = await core.getUndoStatus();
  // Another step landed in between, and must not go along.
  if (after.lastStep !== before.lastStep + 1) return;
  // Refused when the step before is not on the queue any more; the choice then stays a step of its own.
  await core.mergeUndoEntries({ val: before.lastStep }, options).catch(() => undefined);
}
