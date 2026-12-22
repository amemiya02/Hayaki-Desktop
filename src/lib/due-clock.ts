// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Keeps what is due true while Hayaki stays open. Cards become due by the
 * clock, with no change to the collection to announce it: learning Cards
 * through the day, and everything else when Anki's next day begins.
 */
import * as core from "./anki/generated/core";
import { useNav } from "./nav";
import { keys, queryClient, refreshCounts, refreshEverything } from "./queries";
import { useSession } from "./study/session";

/** Short, because timers stop while the computer sleeps: the first tick after it wakes notices the new day. */
const TICK_MS = 60_000;
/** How often Anki Desktop counts again (`aqt/main.py`, `setup_timers`). */
const COUNTS_MAX_AGE_MS = 10 * 60_000;
/** Someone returning to the window is about to read the counts. */
const RETURN_MAX_AGE_MS = 60_000;

/** Runs until the returned function is called. Only the main window shows counts, so only it needs this. */
export function startDueClock(target: EventTarget = window): () => void {
  /** When Anki's next day begins, in milliseconds; null until the core has said. */
  let nextDayAt: number | null = null;

  const readDay = () =>
    void core.schedTimingToday().then(
      (timing) => (nextDayAt = Number(timing.nextDayAt) * 1000),
      // No collection is open yet, or a long operation holds it: the next tick asks again.
      () => undefined,
    );

  const check = (maxAge: number) => {
    const now = Date.now();
    // A Card is on screen: the counts are read when Study is left. The Finished screen offers the next Deck, so it needs them.
    const later = useNav.getState().route.name === "study" && useSession.getState().phase !== "finished";
    const readAt = queryClient.getQueryState(keys.deckTree)?.dataUpdatedAt ?? now;
    if (nextDayAt !== null && now >= nextDayAt) {
      nextDayAt = null;
      refreshEverything(later);
    } else if (now - readAt >= maxAge) {
      refreshCounts(later);
    } else if (nextDayAt !== null) {
      return;
    }
    // Read again each time: the hour the next day starts at is a preference.
    readDay();
  };

  readDay();
  const timer = setInterval(() => check(COUNTS_MAX_AGE_MS), TICK_MS);
  const onFocus = () => check(RETURN_MAX_AGE_MS);
  target.addEventListener("focus", onFocus);
  return () => {
    clearInterval(timer);
    target.removeEventListener("focus", onFocus);
  };
}
