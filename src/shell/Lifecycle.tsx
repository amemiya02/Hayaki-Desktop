// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Closing the window or quitting (`src-tauri/src/lifecycle.rs`). The shell
 * asks first, so the open profile can sync on close as in Anki; then the
 * shell backs up, closes the collection and exits. Asking to quit again during
 * the sync quits at once. Also reports a periodic backup that failed.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { toast } from "sonner";

import { tr } from "@/lib/i18n";
import { beforeProfileClose } from "@/lib/lifecycle";
import { useApp } from "@/lib/session-store";

let closing = false;

async function closeApp(): Promise<void> {
  await invoke("lifecycle_close_ack");
  if (closing) return;
  closing = true;
  let proceed = true;
  try {
    // Until told that nothing is left to ask, the shell takes no second request to quit.
    if (useApp.getState().status === "ready") proceed = await beforeProfileClose(() => void invoke("lifecycle_close_answered"));
  } catch (error) {
    // Quitting must not depend on the sync: it goes on as before.
    console.error(error);
  }
  if (!proceed) {
    // Unsaved work was kept: the app stays open, and the next request asks again.
    closing = false;
    await invoke("lifecycle_close_cancel");
    return;
  }
  toast.loading(tr("qt-misc-backing-up"), { id: "lifecycle-closing", duration: Infinity });
  await invoke("lifecycle_quit");
}

/** Answers the shell for as long as this page is there; returns what ends it. */
export function answerShell(): () => void {
  const requests = listen("lifecycle://close-requested", () => void closeApp());
  // The page may have started over (another language) while it asked about unsaved work: nobody
  // will answer that any more, and until then the shell takes no other request to quit.
  void requests.then(() => invoke("lifecycle_close_cancel"));
  const unlisten = [
    requests,
    listen<string>("lifecycle://backup-failed", (event) => toast.error(tr("profiles-backup-creation-failed", { reason: event.payload }))),
  ];
  return () => unlisten.forEach((p) => void p.then((off) => off()));
}

export function LifecycleHost() {
  useEffect(answerShell, []);
  return null;
}
