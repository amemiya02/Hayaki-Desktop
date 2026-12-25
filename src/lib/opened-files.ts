// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Packages opened from outside the app, such as a double-clicked `.apkg`
 * (`src-tauri/src/opened.rs`). They are imported one after another, once a
 * profile is open.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";

import { errorMessage } from "./dom";
import { t, tr } from "./i18n";
import { importPackage } from "./import";
import { useApp } from "./session-store";

const waiting: string[] = [];
let last: Promise<void> = Promise.resolve();

function importWaiting(): void {
  const { status } = useApp.getState();
  if (status === "choose-profile" && waiting.length > 0) toast(tr("qt-misc-deck-will-be-imported-when-a"), { id: "opened-files" });
  if (status !== "ready") return;
  for (const path of waiting.splice(0)) {
    last = last
      .then(() => importPackage(path))
      .catch((error: unknown) => void toast.error(t("import.failed"), { description: errorMessage(error) }));
  }
}

async function take(): Promise<void> {
  try {
    waiting.push(...(await invoke<string[]>("opened_files_take")));
    importWaiting();
  } catch (error) {
    console.error("opened files", error);
  }
}

/** Imports the files the app is opened with, now and from here on; returns what ends it. */
export function receiveOpenedFiles(): () => void {
  const unlisten = listen("opened-files://received", () => void take());
  // Asked only once it listens, so no file falls in between.
  void unlisten.then(take);
  const stop = useApp.subscribe((state, before) => {
    if (state.status !== before.status) importWaiting();
  });
  return () => {
    stop();
    void unlisten.then((off) => off());
  };
}
