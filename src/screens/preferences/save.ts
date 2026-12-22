// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Writes the preferences changed in Settings. The main window does it: it
 * outlives Settings, which may close while a sync still holds the collection.
 */
import { toast } from "sonner";

import * as core from "@/lib/anki/generated/core";
import { errorMessage } from "@/lib/dom";
import { tp } from "@/lib/strings/preferences";
import { sendToWindow } from "@/shell/window-bridge";

import { withPreference, type PreferenceChange } from "./model";

let last: Promise<void> = Promise.resolve();

/**
 * Changes one preference and leaves the others as the collection holds them
 * now. A full download or a restored backup may have put another collection in
 * place since Settings read them, and the core writes every field it is sent.
 */
export function savePreference(change: PreferenceChange): Promise<void> {
  const saved = last.then(async () => {
    const next = withPreference(await core.getPreferences(), change);
    await core.setPreferences({ [change.group]: next[change.group] });
  });
  last = saved.catch(() => undefined);
  return saved;
}

/** Resolves once the collection has taken, or refused, every change so far. */
export function preferencesSaved(): Promise<void> {
  return last;
}

/** Saves a change and tells Settings how it went, or the person here once Settings has closed. */
export async function savePreferenceForSettings(change: PreferenceChange): Promise<void> {
  const error = await savePreference(change).then(() => null, errorMessage);
  const told = await sendToWindow("settings", { kind: "preference-saved", error }).catch(() => false);
  if (error !== null && !told) toast.error(tp("saveError"), { description: error });
}
