// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ schedTimingToday: vi.fn() }));
vi.mock("./anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { startDueClock } from "./due-clock";
import { useNav } from "./nav";
import { keys, queryClient } from "./queries";
import { useSession } from "./study/session";

const MINUTE = 60_000;
const EVENING = Date.UTC(2026, 11, 22, 22, 0, 0);
const ROLLOVER = Date.UTC(2026, 11, 23, 4, 0, 0);
const STATS = ["stats", "graphs"];

const stale = (key: readonly unknown[]) => !!queryClient.getQueryState(key)?.isInvalidated;
let stop: () => void;
let focus: () => void;

beforeEach(async () => {
  vi.useFakeTimers({ now: EVENING });
  core.schedTimingToday.mockReset().mockResolvedValue({ daysElapsed: 1, nextDayAt: BigInt(ROLLOVER / 1000) });
  queryClient.clear();
  useNav.setState({ route: { name: "decks" } });
  queryClient.setQueryData(keys.deckTree, "tree");
  queryClient.setQueryData(STATS, "graphs");
  const target = new EventTarget();
  focus = () => target.dispatchEvent(new Event("focus"));
  stop = startDueClock(target);
  await vi.advanceTimersByTimeAsync(0);
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("the due clock", () => {
  it("counts again every ten minutes, as Anki does, and reads nothing else", async () => {
    await vi.advanceTimersByTimeAsync(9 * MINUTE);
    expect(stale(keys.deckTree)).toBe(false);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(stale(keys.deckTree)).toBe(true);
    expect(stale(STATS)).toBe(false);
  });

  it("refreshes everything when Anki's next day begins, even after the computer slept through it", async () => {
    vi.setSystemTime(ROLLOVER + 3 * 60 * MINUTE);
    core.schedTimingToday.mockResolvedValue({ daysElapsed: 2, nextDayAt: BigInt(ROLLOVER / 1000 + 86_400) });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(stale(keys.deckTree)).toBe(true);
    expect(stale(STATS)).toBe(true);

    // Once: the following day is what it waits for now.
    queryClient.setQueryData(STATS, "graphs");
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(stale(STATS)).toBe(false);
  });

  it("counts again when the window comes back, unless it was read a moment ago", async () => {
    await vi.advanceTimersByTimeAsync(30_000);
    focus();
    expect(stale(keys.deckTree)).toBe(false);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    focus();
    expect(stale(keys.deckTree)).toBe(true);
  });

  it("reads nothing while a Card is being studied, and catches up afterwards", async () => {
    const read = vi.fn(() => Promise.resolve("tree"));
    const unsubscribe = new QueryObserver(queryClient, { queryKey: keys.deckTree, queryFn: read, staleTime: Infinity }).subscribe(() => undefined);
    useNav.setState({ route: { name: "study", deckId: null } });
    useSession.setState({ phase: "question" });
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(read).not.toHaveBeenCalled();
    useNav.setState({ route: { name: "decks" } });
    expect(read).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("does count again on the Finished screen, which offers the next Deck", async () => {
    const read = vi.fn(() => Promise.resolve("tree"));
    const unsubscribe = new QueryObserver(queryClient, { queryKey: keys.deckTree, queryFn: read, staleTime: Infinity }).subscribe(() => undefined);
    useNav.setState({ route: { name: "study", deckId: null } });
    useSession.setState({ phase: "finished" });
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(read).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("keeps trying when the day could not be read", async () => {
    stop();
    core.schedTimingToday.mockRejectedValueOnce(new Error("CollectionNotOpen"));
    stop = startDueClock(new EventTarget());
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(core.schedTimingToday.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
