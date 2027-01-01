// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useLayoutEffect, useRef, type ReactNode } from "react";

import { plainText } from "@/lib/i18n";

/** Where each letter of the name ends. */
function letterEnds(box: HTMLElement): number[] {
  const text = box.firstChild as Text | null;
  const range = document.createRange();
  let at = 0;
  return [...(text?.data ?? "")].map((letter) => {
    range.setStart(text!, at);
    range.setEnd(text!, (at += letter.length));
    return range.getBoundingClientRect().right;
  });
}

/** What `text-overflow` leaves free behind its ellipsis: less than the first letter that did not fit. */
function roomBehindEllipsis(box: HTMLElement): number {
  const { left, right } = box.getBoundingClientRect();
  // WebKit puts the letters that did not fit at the cut, Chromium where they would be if the name were whole.
  // Without the ellipsis both do the latter.
  const shown = letterEnds(box);
  box.style.textOverflow = "clip";
  const ends = letterEnds(box);
  box.style.textOverflow = "";
  if (Math.max(...ends) < right + 0.5) return 0;
  // The shorthand `font` is empty where one of its parts has no place in it, such as a variant of the digits.
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(box);
  const canvas = document.createElement("canvas").getContext("2d")!;
  canvas.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  const limit = right - canvas.measureText("…").width;
  const last = shown.find((end, i) => end !== ends[i]) ?? Math.max(...ends.filter((end) => end <= limit));
  // WebKit lets the ellipsis of a name that reads right to left run past the edge, so there may be no room at all.
  return last > left ? Math.max(0, limit - last) : 0;
}

/**
 * A button's words around a Deck's name, on one line. `text` still holds its
 * `{deck}`. A long name is cut; the words stay whole, for in Japanese the verb
 * comes last, and close up to its ellipsis. `children` follow them. Hayaki's own
 * strings all read left to right.
 */
export function DeckPhrase({ text, deck, children }: { text: string; deck: string; children?: ReactNode }) {
  const [before, after] = plainText(text).split("{deck}");
  const name = useRef<HTMLSpanElement>(null);
  const rest = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    // The two margins make up for each other, so the name keeps its width.
    const observer = new ResizeObserver(() => {
      const room = roomBehindEllipsis(name.current!);
      Object.assign(rest.current!.style, { marginInlineStart: `${-room}px`, marginInlineEnd: `${room}px` });
    });
    observer.observe(name.current!);
    return () => observer.disconnect();
  }, [deck]);
  return (
    <span dir="ltr" className="flex min-w-0 whitespace-pre">
      <span className="shrink-0">{before}</span>
      <span ref={name} className="truncate">
        {deck}
      </span>
      <span ref={rest} className="shrink-0">
        {after}
        {children}
      </span>
    </span>
  );
}
