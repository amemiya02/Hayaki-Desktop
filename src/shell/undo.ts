// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Undo and Redo for the whole collection, with the action's name as Anki's Edit menu shows it, and notices that offer Undo. */
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import * as core from "@/lib/anki/generated/core";
import { BackendError_Kind } from "@/lib/anki/proto/anki/backend_pb";
import type { UndoStatus } from "@/lib/anki/proto/anki/collection_pb";
import { CoreError, onCollectionChange } from "@/lib/anki/transport";
import { errorMessage } from "@/lib/dom";
import { tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { useSession } from "@/lib/study/session";

/** "Undo Answer Card", or "Undo" when there is nothing to name. */
export function undoLabel(status: UndoStatus | undefined): string {
  return status?.undo ? tr("undo-undo-action", { val: status.undo }) : tr("undo-undo");
}

/** "Redo Answer Card", or "Redo". */
export function redoLabel(status: UndoStatus | undefined): string {
  return status?.redo ? tr("undo-redo-action", { action: status.redo }) : tr("undo-redo");
}

/** The current undo and redo names, read afresh each time `enabled` turns on. */
export function useUndoStatus(enabled: boolean) {
  return useQuery({
    queryKey: ["undoStatus"],
    queryFn: () => core.getUndoStatus(),
    enabled,
    gcTime: 0,
    staleTime: 0,
  });
}

function isUndoEmpty(error: unknown): boolean {
  return error instanceof CoreError && error.kind === BackendError_Kind.UNDO_EMPTY;
}

export async function runUndo(): Promise<void> {
  // In Study the session undoes, so an undone answer leaves its count and time too
  // (it says itself when there is nothing to undo).
  if (useNav.getState().route.name === "study") {
    const { lastAnswer, lastNotice, undo } = useSession.getState();
    const operation = await undo();
    if (operation !== null && !lastAnswer && !lastNotice) toast(tr("undo-action-undone", { action: operation }));
    return;
  }
  try {
    const out = await core.undo();
    toast(tr("undo-action-undone", { action: out.operation }));
  } catch (error) {
    if (isUndoEmpty(error)) toast(tr("actions-nothing-to-undo"));
    else toast.error(errorMessage(error));
  }
}

/**
 * Says what was just done, with an Undo button for that step alone. The core
 * only undoes its last step, so once another one follows the notice goes:
 * its button would revert something else, such as the answer given since.
 */
export async function undoableToast(text: string, undo: () => Promise<void> = runUndo): Promise<void> {
  const done = await core.getUndoStatus().catch(() => null);
  if (!done?.undo) {
    toast(text);
    return;
  }
  const isLast = async () => {
    const now = await core.getUndoStatus();
    return !!now.undo && now.lastStep === done.lastStep;
  };
  const id = toast(text, {
    action: {
      label: tr("undo-undo"),
      onClick: () => void isLast().then((last) => (last ? undo() : undefined)).catch((error: unknown) => toast.error(errorMessage(error))),
    },
    onDismiss: () => stop(),
    onAutoClose: () => stop(),
  });
  const stop = onCollectionChange(() => {
    void isLast().then(
      (last) => {
        if (last) return;
        stop();
        toast.dismiss(id);
      },
      () => undefined,
    );
  });
}

export async function runRedo(): Promise<void> {
  let operation: string;
  try {
    operation = (await core.redo()).operation;
  } catch (error) {
    toast(isUndoEmpty(error) ? tr("actions-nothing-to-redo") : errorMessage(error) || tr("actions-nothing-to-redo"));
    return;
  }
  // The review queue was built before the step came back; a redone answer counts again.
  if (useNav.getState().route.name === "study") await useSession.getState().redone(operation);
  toast(tr("undo-action-redone", { action: operation }));
}
