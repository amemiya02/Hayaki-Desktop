// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Shared DOM, formatting, and search-quoting helpers used across screens. */

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** True when `target` is an editable control or an IME composition is active. */
export function isTyping(target: EventTarget | null, event?: { isComposing?: boolean; keyCode?: number }): boolean {
  if (event?.isComposing || event?.keyCode === 229) return true;
  const el = target as HTMLElement | null;
  return (
    !!el &&
    (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)
  );
}

/** A Deck search clause that matches `name` literally (escaping Anki search metacharacters). */
export function deckSearch(name: string): string {
  return `deck:"${name.replace(/[\\"*_]/g, (c) => `\\${c}`)}"`;
}

/**
 * Extracts the first non-negative integer from a localized Anki summary string
 * (e.g. "Studied 1,234 cards in 12.5 minutes today" -> 1234), tolerating Bidi
 * controls and narrow no-break space thousands separators.
 */
export function parseLeadingInteger(text: string | undefined | null): number | null {
  if (!text) return null;
  const cleaned = text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");
  const match = /\d+(?:[,\u00a0\u202f]\d{3})*/.exec(cleaned);
  if (!match) return null;
  const digits = match[0].replace(/[,\u00a0\u202f]/g, "");
  const n = Number.parseInt(digits, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
