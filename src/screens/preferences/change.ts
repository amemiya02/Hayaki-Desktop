// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Changing a preference in Settings: shown at once, then handed to the main
 * window, which writes it (`save.ts`) and answers.
 */
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import * as core from "@/lib/anki/generated/core";
import type { Preferences } from "@/lib/anki/proto/anki/config_pb";
import { errorMessage } from "@/lib/dom";
import { tp } from "@/lib/strings/preferences";
import { sendToMain } from "@/shell/window-bridge";

import { withPreference, type PreferenceChange } from "./model";

const KEY = ["preferences"] as const;

/** Changes the main window has not answered for yet. */
let unanswered = 0;
let sent: Promise<void> = Promise.resolve();

/** The collection's preferences; what is on screen while it is newer than what the collection holds. */
export const preferencesQuery = {
  queryKey: KEY,
  queryFn: async ({ client }: { client: QueryClient }): Promise<Preferences> => {
    const read = await core.getPreferences();
    return (unanswered > 0 && client.getQueryData<Preferences>(KEY)) || read;
  },
};

export function changePreference(client: QueryClient, change: PreferenceChange): void {
  const current = client.getQueryData<Preferences>(KEY);
  if (!current) return;
  client.setQueryData(KEY, withPreference(current, change));
  unanswered++;
  // One after the other: of two values for one preference the later must arrive last.
  sent = sent.then(() => sendToMain({ kind: "set-preference", change })).catch((error: unknown) => preferenceAnswered(client, errorMessage(error)));
}

/** The main window has put another collection in place, or started over: answers may never come. */
export function forgetUnanswered(client: QueryClient): void {
  unanswered = 0;
  void client.invalidateQueries({ queryKey: KEY });
}

/** The collection took a change, or refused it with `error`. After the last answer, what it holds shows. */
export function preferenceAnswered(client: QueryClient, error: string | null): void {
  // An answer may be for a change made before Settings was closed and opened again.
  unanswered = Math.max(0, unanswered - 1);
  if (error !== null) toast.error(tp("saveError"), { description: error });
  if (unanswered === 0) void client.invalidateQueries({ queryKey: KEY });
}
