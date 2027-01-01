// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * When a tooltip comes and goes: half a second after the pointer, at once where
 * the keys brought the focus, and not at all over what a key has just done.
 * There is one for the whole window. Radix would count the time itself, but it
 * takes an opening that the app refuses, or a closing that the app makes, for a
 * tooltip that is still open, and then opens the next one without a wait.
 */

/** Shows or hides one tooltip, and says whether it had to wait, and so comes with a motion. */
export type Tip = (shown: false | "waited" | "at once") => void;

const DELAY = 500;
/** So soon after one has gone, the pointer is on its way along a row of buttons, and the next does not wait. */
const ON_THE_WAY = 200;

const MODIFIER = /^(?:Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn)$/;
/** These lead to the next control, which then says its name. */
const MOVES = /^(?:Tab|Arrow\w+|Home|End)$/;

let shown: Tip | null = null;
let waiting: { tip: Tip; timer: ReturnType<typeof setTimeout> } | null = null;
let goneAt = -Infinity;
/** When the last key did something: the focus it gives back to a control has nothing to say. */
let keyAt = -Infinity;

function show(tip: Tip, how: "waited" | "at once"): void {
  if (shown && shown !== tip) shown(false);
  shown = tip;
  tip(how);
}

function stopWaiting(): void {
  clearTimeout(waiting?.timer);
  waiting = null;
}

export const tooltipClock = {
  pointerCame(tip: Tip): void {
    stopWaiting();
    if (shown || performance.now() - goneAt < ON_THE_WAY) return show(tip, "at once");
    waiting = {
      tip,
      timer: setTimeout(() => {
        waiting = null;
        show(tip, "waited");
      }, DELAY),
    };
  },

  focusCame(tip: Tip): void {
    if (performance.now() - keyAt < DELAY) return;
    stopWaiting();
    show(tip, "at once");
  },

  /** The pointer has left the control before its tooltip was there. */
  pointerWent(tip: Tip): void {
    if (waiting?.tip === tip) stopWaiting();
  },

  /** The control was pressed. Radix closes the tooltip itself, but not where the press opens a menu. */
  pressed(tip: Tip): void {
    tooltipClock.pointerWent(tip);
    tooltipClock.close(tip);
  },

  /** An open tooltip is to close: the pointer or the focus has moved on. */
  close(tip: Tip): void {
    if (shown !== tip) return;
    shown = null;
    goneAt = performance.now();
    tip(false);
  },

  /** The control is no longer on the page. */
  removed(tip: Tip): void {
    if (waiting?.tip === tip) stopWaiting();
    if (shown === tip) shown = null;
  },

  /** A tooltip goes at the first key. One that was on its way stays away until the pointer comes again. */
  key(name: string): void {
    if (MODIFIER.test(name)) return;
    keyAt = MOVES.test(name) ? -Infinity : performance.now();
    stopWaiting();
    goneAt = -Infinity;
    shown?.(false);
    shown = null;
  },
};
