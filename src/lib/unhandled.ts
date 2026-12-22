// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { toast } from "sonner";

import { CoreError } from "./anki/transport";

/** Says so when a change to the collection fails and the code that asked for it did not wait to hear. Returns the way to stop. */
export function reportUnhandled(target: EventTarget = window): () => void {
  const listener = (event: Event) => {
    const { reason } = event as PromiseRejectionEvent;
    // The same failure repeated (a full disk, say) is one notice.
    if (reason instanceof CoreError && !reason.isInterrupted) toast.error(reason.message, { id: `unhandled-${reason.kind}` });
  };
  target.addEventListener("unhandledrejection", listener);
  return () => target.removeEventListener("unhandledrejection", listener);
}
