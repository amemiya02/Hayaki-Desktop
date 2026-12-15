// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Menu commands that belong to a screen's own keys (Study's 1–4, Browse's
 * Ctrl+J) are sent as the key itself, so each screen keeps one place where a
 * command is decided. Chords are written as elsewhere: `Ctrl` is the primary
 * modifier, Command on macOS.
 */
import { isMacPlatform, splitChord } from "@/lib/chord";

export interface SyntheticKey {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const NAMED: Record<string, { key: string; code: string }> = {
  Del: { key: "Delete", code: "Delete" },
  Delete: { key: "Delete", code: "Delete" },
  Esc: { key: "Escape", code: "Escape" },
  Escape: { key: "Escape", code: "Escape" },
  Space: { key: " ", code: "Space" },
  " ": { key: " ", code: "Space" },
  Enter: { key: "Enter", code: "Enter" },
  Home: { key: "Home", code: "Home" },
  End: { key: "End", code: "End" },
};

/** The key event a chord such as `Ctrl+Shift+D` or `@` stands for. */
export function keyForChord(chord: string, mac: boolean = isMacPlatform()): SyntheticKey {
  const parts = chord === " " ? [" "] : splitChord(chord);
  const last = parts[parts.length - 1] ?? "";
  const mods = new Set(parts.slice(0, -1));
  const primary = mods.has("Ctrl");
  let key: string;
  let code: string;
  if (NAMED[last]) ({ key, code } = NAMED[last]);
  else if (/^[A-Za-z]$/.test(last)) {
    key = mods.has("Shift") ? last.toUpperCase() : last.toLowerCase();
    code = `Key${last.toUpperCase()}`;
  } else if (/^\d$/.test(last)) {
    key = last;
    code = `Digit${last}`;
  } else {
    key = last;
    code = "";
  }
  return {
    key,
    code,
    ctrlKey: primary && !mac,
    metaKey: primary && mac,
    altKey: mods.has("Alt"),
    shiftKey: mods.has("Shift"),
  };
}

/**
 * Sends the chord to whatever has focus, as if it were typed. A command chosen
 * from a menu is not typing, so with a text field focused it goes to the page
 * instead, where the screen's shortcuts (which skip typing) still see it.
 */
export function pressChord(chord: string): void {
  const active = document.activeElement as HTMLElement | null;
  const target = active && !isEditable(active) ? active : document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", { ...keyForChord(chord), bubbles: true, cancelable: true }));
}

/** Whether an element takes text, where Undo and Find mean the text's own. */
export function isEditable(element: Element | null): boolean {
  if (!element) return false;
  const el = element as HTMLElement;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName === "INPUT") {
    const type = (el as HTMLInputElement).type;
    return !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "image"].includes(type);
  }
  return false;
}

/** The focused element, looking inside same-origin frames (the Card and the editor). */
export function deepActiveElement(root: Document = document): Element | null {
  let active = root.activeElement;
  while (active instanceof HTMLIFrameElement) {
    let inner: Document | null = null;
    try {
      inner = active.contentDocument;
    } catch {
      break;
    }
    if (!inner?.activeElement || inner.activeElement === inner.body) break;
    active = inner.activeElement;
  }
  return active;
}

/** Runs a text-editing command (undo, redo) in the focused field. Returns whether there was one. */
export function editInFocusedField(command: "undo" | "redo"): boolean {
  const active = deepActiveElement();
  if (!isEditable(active)) return false;
  active!.ownerDocument.execCommand(command);
  return true;
}
