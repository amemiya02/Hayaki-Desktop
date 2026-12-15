// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { toast } from "sonner";

import { errorMessage } from "@/lib/dom";
import { sendToMain, type MainMessage } from "@/shell/window-bridge";

/**
 * Hands an action to the main window, which runs it and comes forward:
 * syncing, switching profile, the Tools dialogs, showing one of its screens.
 * Settings cannot run these itself (REDESIGN-DESKTOP.md §7.6, §10.4).
 */
export function toMain(message: MainMessage): void {
  sendToMain(message).catch((error: unknown) => toast.error(errorMessage(error)));
}
