// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The Settings window's panes and size, as pure rules (REDESIGN-DESKTOP.md §3.2, §7.6). */
import type { SettingsPane } from "@/shell/window-bridge";

export const PANE_ORDER: readonly SettingsPane[] = ["general", "study", "editing", "sync", "backups", "profiles", "advanced"];

/** The window is 680 wide; its height follows the pane. */
export const SETTINGS_WIDTH = 680;
export const SETTINGS_MIN_HEIGHT = 360;
/** The tallest the window grows, as a share of its screen; a taller pane scrolls. */
export const SETTINGS_MAX_SHARE = 0.85;

export function isSettingsPane(value: unknown): value is SettingsPane {
  return PANE_ORDER.includes(value as SettingsPane);
}

/** The pane to open with: the one asked for (`?pane=`), else the last one shown, else General. */
export function initialPane(asked: string | null, last: string | null): SettingsPane {
  if (isSettingsPane(asked)) return asked;
  if (isSettingsPane(last)) return last;
  return "general";
}

/** The window height for content this tall, on a screen this tall (logical pixels; null when unknown). */
export function fitHeight(content: number, screen: number | null): number {
  const max = screen && screen > 0 ? Math.max(SETTINGS_MIN_HEIGHT, Math.floor(screen * SETTINGS_MAX_SHARE)) : Number.POSITIVE_INFINITY;
  return Math.min(max, Math.max(SETTINGS_MIN_HEIGHT, Math.ceil(content)));
}

/** The pane an arrow, Home or End key moves to in the pane toolbar; null for any other key. */
export function paneAfterKey(current: SettingsPane, key: string, rtl = false): SettingsPane | null {
  const index = PANE_ORDER.indexOf(current);
  const last = PANE_ORDER.length - 1;
  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const back = rtl ? "ArrowRight" : "ArrowLeft";
  if (key === forward) return PANE_ORDER[index === last ? 0 : index + 1];
  if (key === back) return PANE_ORDER[index === 0 ? last : index - 1];
  if (key === "Home") return PANE_ORDER[0];
  if (key === "End") return PANE_ORDER[last];
  return null;
}
