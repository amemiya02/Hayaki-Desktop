// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Shared DOM, formatting, and search-quoting helpers used across screens. */

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether an IME has this key, such as the Enter that confirms a Chinese or Japanese candidate.
 * WKWebView ends the composition before it sends the key, and then only keyCode 229 tells.
 */
export function isComposing(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return !!event.isComposing || event.keyCode === 229;
}

/** True when `target` is an editable control or an IME composition is active. */
export function isTyping(target: EventTarget | null, event?: { isComposing?: boolean; keyCode?: number }): boolean {
  if (event && isComposing(event)) return true;
  const el = target as HTMLElement | null;
  return (
    !!el &&
    (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)
  );
}

/** For the keys of a dialog itself: whether another one has opened over it and is the one asking. */
export function dialogCovered(): boolean {
  return document.querySelectorAll("[role=dialog]").length > 1;
}

/**
 * For the keys of the page: whether a dialog, menu, list or pop-up is open over it. A `letter` is
 * also left to a closed pop-up field that has the focus, as all of these find an item by its
 * letters. A list that is part of the page, such as the Fields of a Note Type, has no state.
 */
export function popupOpen({ letter = true } = {}): boolean {
  return !!document.querySelector(`[role=dialog], [role=menu], [role=listbox][data-state=open]${letter ? ", [role=combobox]:focus" : ""}`);
}

/** A Deck search clause that matches `name` literally (escaping Anki search metacharacters). */
export function deckSearch(name: string): string {
  return `deck:"${name.replace(/[\\"*_]/g, (c) => `\\${c}`)}"`;
}
