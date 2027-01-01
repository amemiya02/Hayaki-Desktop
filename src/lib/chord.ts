// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Keyboard chords as the user reads them: `Ctrl` is the primary modifier, shown as Command on macOS. */
import { leftToRight, tr } from "@/lib/i18n";
import { platformOf } from "@/lib/useAppearance";

/** The keys of one chord, such as `Ctrl+Shift+D` → `Ctrl`, `Shift`, `D` (a lone `+` survives). */
export function splitChord(chord: string): string[] {
  if (chord === "+") return ["+"];
  const parts = chord.split("+");
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === "" && i === parts.length - 1) out.push("+");
    else if (parts[i] !== "") out.push(parts[i]);
  }
  return out;
}

const MAC_GLYPH: Record<string, string> = { Cmd: "\u2318", Shift: "\u21E7", Alt: "\u2325", Control: "\u2303" };
/** Apple's modifier order: Control, Option, Shift, Command. */
const MAC_MOD_ORDER = ["Control", "Alt", "Shift", "Cmd"];

/** The keys with a name: macOS's sign for each, the word on a PC keyboard, and the name a screen reader knows. */
const NAMED: Record<string, [mac: string, pc: string, aria: string]> = {
  Up: ["\u2191", "Up", "ArrowUp"],
  Down: ["\u2193", "Down", "ArrowDown"],
  Left: ["\u2190", "Left", "ArrowLeft"],
  Right: ["\u2192", "Right", "ArrowRight"],
  Enter: ["\u21A9", "Enter", "Enter"],
  Tab: ["\u21E5", "Tab", "Tab"],
  Space: ["Space", "Space", "Space"],
  Esc: ["\u238B", "Esc", "Escape"],
  Del: ["\u2326", "Del", "Delete"],
  Home: ["\u2196", "Home", "Home"],
  End: ["\u2198", "End", "End"],
  PageUp: ["\u21DE", "PgUp", "PageUp"],
  PageDown: ["\u21DF", "PgDn", "PageDown"],
};
NAMED.Escape = NAMED.Esc;
NAMED.Delete = NAMED.Del;

/**
 * The keys of a chord as this platform writes them. Chords are written with
 * `Ctrl` meaning the primary modifier, so macOS shows it as Command. A chord
 * that also names `Cmd` uses `Ctrl` for the real Control key.
 */
function displayKeys(chord: string, mac: boolean = isMacPlatform()): string[] {
  const keys = splitChord(chord);
  // Anki's own word for the one key that has no lettering.
  const name = (k: string, column: 0 | 1) => (k === "Space" ? tr("studying-space") : (NAMED[k]?.[column] ?? k));
  if (!mac) return keys.map((k) => name(k, 1));
  const hasCmd = keys.includes("Cmd");
  const norm = keys.map((k) => (k === "Ctrl" ? (hasCmd ? "Control" : "Cmd") : k));
  const mods = MAC_MOD_ORDER.filter((m) => norm.includes(m));
  const rest = norm.filter((k) => !MAC_MOD_ORDER.includes(k));
  // With Command it is the Delete every Mac keyboard has, above Return; the other one deletes forwards.
  const written = (k: string) => (NAMED[k] === NAMED.Del && norm.includes("Cmd") ? "\u232B" : name(k, 0));
  return [...mods.map((m) => MAC_GLYPH[m]), ...rest.map(written)];
}

/** A chord as this platform writes it: `Ctrl+Shift+I` is `\u21E7\u2318I` on macOS. */
export function displayChord(chord: string, mac: boolean = isMacPlatform()): string {
  return leftToRight(displayKeys(chord, mac).join(mac ? "" : "+"));
}

/** A chord for `aria-keyshortcuts`, or nothing for one of two strokes, which that cannot say. */
export function ariaChord(chord: string | undefined, mac: boolean = isMacPlatform()): string | undefined {
  if (!chord || chord.includes(", ")) return undefined;
  const keys = splitChord(chord);
  const primary = mac && !keys.includes("Cmd") ? "Meta" : "Control";
  return keys.map((k) => (k === "Ctrl" ? primary : k === "Cmd" ? "Meta" : (NAMED[k]?.[2] ?? k))).join("+");
}

/** A label with its chord in parentheses, such as `Bold (Ctrl+B)`, for a `title`. A `Tooltip` takes its `keys` apart. */
export function withChord(label: string, chord: string | undefined, mac: boolean = isMacPlatform()): string {
  return chord ? `${label} (${displayChord(chord, mac)})` : label;
}

export function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && platformOf(navigator.userAgent) === "mac";
}
