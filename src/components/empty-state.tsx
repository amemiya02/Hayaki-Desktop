// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * What stands where there is nothing to show (DESIGN.md › Empty States). It
 * fills its place and stands at 44% of the height, where the eye rests.
 * `small`, for panes and popovers, is one quiet line.
 */
export function EmptyState(
  props: { small: true; title: string } | { small?: false; icon: LucideIcon; title: string; text?: ReactNode; actions?: ReactNode },
) {
  return (
    // The pseudo-element keeps the last 12%, so that the middle of the rest is at 44%. Short of room, it gives way.
    <div className="flex h-full flex-col items-center px-6 text-center after:h-[12%] after:shrink-[99]">
      {props.small ? (
        <p className="my-auto max-w-[24em] text-balance text-control text-ink-3">{props.title}</p>
      ) : (
        <div className="my-auto flex flex-col items-center py-6">
          <props.icon aria-hidden className="size-6 text-ink-3" />
          <h2 className="mt-3 max-w-[360px] text-balance text-title font-semibold text-ink">{props.title}</h2>
          {props.text && <p className="mt-1.5 max-w-[360px] text-balance text-control leading-5 text-ink-2">{props.text}</p>}
          {props.actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{props.actions}</div>}
        </div>
      )}
    </div>
  );
}
