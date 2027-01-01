// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { clsx } from "clsx";
import type { ComponentProps } from "react";

import { displayChord } from "@/lib/chord";

/**
 * How a shortcut looks, everywhere. A cap holds a whole chord, and a command
 * with two of them has two caps. Menus and the actions of the Inspector, whose
 * keys stand in a column, have it as plain text.
 */
export function Keys({
  keys,
  form = "cap",
  onAccent,
  className,
  ...props
}: Omit<ComponentProps<"span">, "children"> & {
  /** A chord such as `Ctrl+Shift+N`, or several that do the same. */
  keys: string | readonly string[];
  form?: "cap" | "text";
  /** In a primary button. */
  onAccent?: boolean;
}) {
  const chords = typeof keys === "string" ? [keys] : keys;
  if (form === "text") {
    return (
      <span {...props} className={clsx("tabular shrink-0 text-caption font-normal text-ink-3", className)}>
        {chords.map((chord) => displayChord(chord)).join(" ")}
      </span>
    );
  }
  return (
    <span {...props} className={clsx("inline-flex shrink-0 items-center gap-1.5", className)}>
      {chords.map((chord) => (
        <kbd
          key={chord}
          className={clsx(
            "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] px-[5px] font-sans text-micro font-medium",
            onAccent ? "bg-[color-mix(in_oklab,var(--on-accent)_18%,transparent)] text-on-accent" : "border border-line bg-surface-2 px-1 text-ink-3",
          )}
        >
          {displayChord(chord)}
        </kbd>
      ))}
    </span>
  );
}
