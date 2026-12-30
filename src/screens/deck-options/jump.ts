// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** A jump to a section: how far down it ends, and the least that was left to go so far, in pixels. */
export interface Jump {
  end: number;
  left: number;
}

/** A section this near to where a jump puts it counts as there. */
export const NEAR = 24;

/** Counts from the page's next step, which may still belong to a jump the other way that this one cuts short. */
export const jumpTo = (end: number): Jump => ({ end, left: Infinity });

export const arrived = (jump: Jump) => jump.left <= NEAR;

/** The jump once the page has scrolled to `top`, or null when that leads away from its end: someone scrolls by hand. */
export function follow(jump: Jump, top: number): Jump | null {
  const left = Math.abs(jump.end - top);
  return left > jump.left + NEAR ? null : { end: jump.end, left: Math.min(left, jump.left) };
}
