// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Native menus from plain descriptions: context menus (`popupMenu`) and the
 * menu bar (shell/menubar.ts) are drawn by the system, not by the page
 * (DESIGN.md › Navigation).
 */
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { Menu, type MenuItemOptions, type PredefinedMenuItemOptions, type SubmenuOptions } from "@tauri-apps/api/menu";

import { useReplacing } from "@/lib/note-draft";
import { useSync } from "@/lib/sync";

import { useZoom } from "./zoom";

export type NativeItem =
  | "-"
  | {
      label: string;
      /** Disabled items stay in the menu (DESIGN.md › Navigation). */
      enabled?: boolean;
      /** A Tauri accelerator, such as `CmdOrCtrl+Shift+I`. Only chords with a modifier (see menubar.ts). */
      accelerator?: string;
      checked?: boolean;
      run?: () => void;
      items?: NativeItem[];
      id?: string;
      /** A system item (Copy, Hide, Minimize…) whose behaviour and default label the OS supplies. An empty label keeps the system's. */
      predefined?: Exclude<PredefinedMenuItemOptions["item"], "Separator" | { About: unknown }>;
    };

type Option = MenuItemOptions | PredefinedMenuItemOptions | SubmenuOptions;

/** Whether a dialog covers the window until something ends. A sync's shows only after a moment (shell/ReplacingDialog.tsx). */
function covered(): boolean {
  return useReplacing.getState().running > 0 || (useSync.getState().locked && !!document.querySelector("[role=dialog]"));
}

/** Converts descriptions into the options Tauri's menu API takes. */
export function toOptions(items: NativeItem[]): Option[] {
  const out: Option[] = [];
  for (const item of items) {
    if (item === "-") {
      // No separator first, last or twice in a row.
      const last = out[out.length - 1] as { item?: unknown } | undefined;
      if (out.length > 0 && last?.item !== "Separator") out.push({ item: "Separator" });
      continue;
    }
    if (item.predefined) {
      out.push(item.label ? { item: item.predefined, text: item.label } : { item: item.predefined });
      continue;
    }
    if (item.items) {
      out.push({ text: item.label, enabled: item.enabled ?? true, items: toOptions(item.items) } as SubmenuOptions);
      continue;
    }
    const run = item.run;
    out.push({
      id: item.id,
      text: item.label,
      enabled: item.enabled ?? true,
      accelerator: item.accelerator,
      // The menu bar is the system's: the dialog that covers the window meanwhile does not cover it.
      action: run ? () => (covered() ? undefined : run()) : undefined,
      // A `checked` value makes it a check item (Tauri's CheckMenuItem).
      ...(item.checked !== undefined ? { checked: item.checked } : {}),
    } as MenuItemOptions);
  }
  while ((out[out.length - 1] as { item?: unknown } | undefined)?.item === "Separator") out.pop();
  return out;
}

let turn: Promise<unknown> = Promise.resolve();

/**
 * Runs `job` once no native menu is open. Whatever makes, shows or frees one goes through here, and an open menu keeps
 * its turn until it has closed: Tauri holds the lock of its menus all that time, and the next command that wants it
 * waits on the main thread, without which the open menu cannot close. The app then hangs for good (tauri#16847).
 */
export function menuTurn<T>(job: () => Promise<T>): Promise<T> {
  const mine = turn.then(job);
  turn = mine.catch(() => undefined);
  return mine;
}

let asked = 0;

/**
 * Shows a native menu: at the pointer (a context menu), or under `anchor`
 * (a toolbar pull-down button). Resolves once it has closed, and false when
 * the system menu is unavailable, so the caller can fall back to its own.
 */
export async function popupMenu(items: NativeItem[], anchor?: HTMLElement | null): Promise<boolean> {
  const mine = ++asked;
  return menuTurn(async () => {
    // Asked for again while another menu was open: only the last one shows.
    if (mine !== asked) return true;
    let menu: Menu | undefined;
    try {
      menu = await Menu.new({ items: toOptions(items) });
      const rect = anchor?.getBoundingClientRect();
      // Page zoom scales CSS pixels; the menu takes the window's logical pixels. Only the main window zooms.
      const zoom = new URLSearchParams(window.location.search).has("window") ? 1 : useZoom.getState().factor;
      await menu.popup(rect ? new LogicalPosition(rect.left * zoom, (rect.bottom + 4) * zoom) : undefined);
      return true;
    } catch (error) {
      console.warn("native menu", error);
      return false;
    } finally {
      // Actions arrive just after the menu closes; release it a moment later, when no other is open.
      const closed = menu;
      if (closed) setTimeout(() => void menuTurn(() => closed.close()).catch(() => undefined), 3000);
    }
  });
}
