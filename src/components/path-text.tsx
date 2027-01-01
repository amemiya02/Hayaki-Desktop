// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { Fragment } from "react";

import { cn } from "./ui";

/** Room on both sides, without a space that would end up in a copy. */
const separator = <span className="mx-[0.18em]">::</span>;

/**
 * The name of a nested Deck or tag, written as Anki writes it (the Path Rule,
 * DESIGN.md › Typography): `日本語::文法::N3`, the parents quiet. When it is
 * too long the parents give way first, down to a few letters, then they go;
 * the last name is cut only when it stands alone.
 *
 * The box is one line high and wraps upwards. Without room for both, the last
 * name takes the line that shows, and the parents the one that does not.
 */
export function PathText({ name, title = name, className }: { name: string; title?: string; className?: string }) {
  const parents = name.split("::");
  const leaf = parents.pop();
  return (
    <span
      // Empty where the place has a tooltip of its own.
      title={title}
      // The parts are boxes, and a copy would have each on a line of its own.
      onCopy={(e) => {
        e.preventDefault();
        e.clipboardData.setData("text/plain", getSelection()!.toString().replace(/\n/g, ""));
      }}
      className={cn("flex h-[1lh] min-w-0 flex-wrap-reverse content-end overflow-hidden whitespace-nowrap", className)}
    >
      {parents.length > 0 && (
        <span className="flex min-w-0 max-w-max flex-[1_1_3em] text-ink-3 in-data-highlighted:text-ink-2 in-data-[selected=true]:text-ink-2 in-aria-selected:text-ink-2">
          <span className="truncate">
            {parents.map((parent, i) => (
              <Fragment key={i}>
                {i > 0 && separator}
                {parent}
              </Fragment>
            ))}
          </span>
          {separator}
        </span>
      )}
      <span className="max-w-full shrink-0 truncate">{leaf}</span>
    </span>
  );
}
