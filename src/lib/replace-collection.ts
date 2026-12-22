// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { confirmDiscard } from "@/components/confirm";

import { askToLeave } from "./nav";
import { closeDrafts, discardUnsaved, reopenDrafts, saveDrafts } from "./note-draft";
import { resetQueries } from "./queries";
import { te } from "./strings/editor";

/**
 * Asks about work that would be lost with the open collection: what the screen
 * holds, and Note text the core would not take. False: the person keeps it.
 */
export async function askAboutOpenWork(): Promise<boolean> {
  if (!(await askToLeave())) return false;
  if (await saveDrafts()) return true;
  const discard = await confirmDiscard(te("discardLead"));
  // An editor still open must not save it later.
  if (discard) discardUnsaved();
  return discard;
}

/**
 * Runs `replace`, which opens another collection in place of this one: another
 * profile, a backup, an imported or a downloaded collection. Ask with
 * `askAboutOpenWork` first. Meanwhile a dialog says `what` is going on and
 * keeps all input from the screens: the core would carry it out on the new
 * collection. They start over afterwards, also when `replace` failed, for the
 * collection may have been replaced all the same.
 */
export async function replaceCollection<T>(what: string, replace: () => Promise<T>): Promise<T> {
  await closeDrafts(what);
  try {
    return await replace();
  } finally {
    reopenDrafts();
    resetQueries();
  }
}
