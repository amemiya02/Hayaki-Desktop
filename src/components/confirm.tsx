// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * `await confirm({...})` from anywhere. In the app it is the system's alert
 * (REDESIGN-DESKTOP.md §8: NSAlert on macOS, a task dialog on Windows), so it
 * reads, sounds and answers to keys as the platform's own. Outside Tauri, or
 * when the caller may withdraw it (`signal`), the host renders it in the page
 * instead. Requests made while one is open wait their turn.
 */
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";

import { t, tr } from "@/lib/i18n";

import { Button, Dialog } from "./ui";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirm: string;
  danger?: boolean;
  /** Aborting closes the dialog, or takes it out of the queue, as Cancel. */
  signal?: AbortSignal;
}

interface Request extends Omit<ConfirmOptions, "signal"> {
  resolve: (ok: boolean) => void;
}

const useConfirm = create<{ queue: Request[] }>(() => ({ queue: [] }));

/** Whether a question drawn by the page waits for its answer. */
export const useAsking = () => useConfirm((s) => s.queue.length > 0);

let nativeQueue: Promise<unknown> = Promise.resolve();

/** The system alert: title as the message text, the message as its detail. */
function nativeConfirm(options: Omit<ConfirmOptions, "signal">): Promise<boolean> {
  const next = nativeQueue.then(() =>
    ask(options.message, {
      title: options.title,
      kind: options.danger ? "warning" : "info",
      okLabel: options.confirm,
      cancelLabel: t("common.cancel"),
    }),
  );
  nativeQueue = next.catch(() => undefined);
  return next;
}

export function confirm({ signal, ...options }: ConfirmOptions): Promise<boolean> {
  if (!signal && isTauri()) {
    // A system that cannot show its alert falls back to the page's.
    return nativeConfirm(options).catch(() => pageConfirm(options));
  }
  return pageConfirm({ ...options, signal });
}

/** Asks before unsaved work is given up; `message` says what is lost. */
export async function confirmDiscard(message: string): Promise<boolean> {
  if (isTauri()) {
    // Quitting may ask while the window is minimised or behind others.
    const window = getCurrentWindow();
    await window.unminimize().catch(() => undefined);
    await window.setFocus().catch(() => undefined);
  }
  return confirm({ title: tr("card-templates-discard-changes"), message, confirm: tr("actions-discard"), danger: true });
}

function pageConfirm({ signal, ...options }: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false);
    const abort = () => request.resolve(false);
    const request: Request = {
      ...options,
      resolve: (ok) => {
        signal?.removeEventListener("abort", abort);
        useConfirm.setState((s) => ({ queue: s.queue.filter((r) => r !== request) }));
        resolve(ok);
      },
    };
    signal?.addEventListener("abort", abort, { once: true });
    useConfirm.setState((s) => ({ queue: [...s.queue, request] }));
  });
}

export function ConfirmHost() {
  const request = useConfirm((s) => s.queue[0]);
  const close = (ok: boolean) => request?.resolve(ok);
  return (
    <Dialog
      open={!!request}
      onOpenChange={(open) => !open && close(false)}
      title={request?.title ?? ""}
      description={request?.message}
      footer={
        <>
          {/* The safe choice takes the initial focus. */}
          <Button autoFocus data-autofocus onClick={() => close(false)}>
            {t("common.cancel")}
          </Button>
          <Button variant={request?.danger ? "danger" : "primary"} onClick={() => close(true)}>
            {request?.confirm}
          </Button>
        </>
      }
    />
  );
}
