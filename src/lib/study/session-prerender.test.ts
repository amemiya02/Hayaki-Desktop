// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The session against a scripted core: what the learner sees when calls overlap or fail. */
import { create } from "@bufbuild/protobuf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({
  addNoteTags: vi.fn(),
  answerCard: vi.fn(),
  buryOrSuspendCards: vi.fn(),
  describeNextStates: vi.fn(),
  extractAvTags: vi.fn(),
  getCard: vi.fn(),
  getCurrentDeck: vi.fn(),
  getDeck: vi.fn(),
  getNote: vi.fn(),
  getPreferences: vi.fn(),
  getQueuedCards: vi.fn(),
  getUndoStatus: vi.fn(),
  mergeUndoEntries: vi.fn(),
  removeNoteTags: vi.fn(),
  removeNotes: vi.fn(),
  scheduleCardsAsNew: vi.fn(),
  setDueDate: vi.fn(),
  setFlag: vi.fn(),
  undo: vi.fn(),
  renderExistingCard: vi.fn(),
  setCurrentDeck: vi.fn(),
  stateIsLeech: vi.fn(),
}));
vi.mock("../anki/generated/core", () => core);
vi.mock("../i18n", async (original) => ({ ...(await original<typeof import("../i18n")>()), tr: (key: string) => key }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { BackendError_Kind, BackendErrorSchema } from "../anki/proto/anki/backend_pb";
import { SchedulingStatesSchema, type SchedulingStates } from "../anki/proto/anki/scheduler_pb";
import { CoreError } from "../anki/transport";
import { Rating, useSession } from "./session";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Good schedules the Card this many days out. Every call makes a new message, as every reply does. */
const states = (days: number) => {
  const state = { kind: { case: "normal" as const, value: { kind: { case: "review" as const, value: { scheduledDays: days } } } } };
  return create(SchedulingStatesSchema, { current: state, again: state, hard: state, good: state, easy: state });
};
const goodDays = (s: SchedulingStates | undefined) =>
  s?.good?.kind.case === "normal" && s.good.kind.value.kind.case === "review" ? s.good.kind.value.kind.value.scheduledDays : null;
const queued = (id: bigint, days = 3) => ({
  card: { id, noteId: id, deckId: 1n, originalDeckId: 0n, templateIdx: 0, flags: 0 },
  states: states(days),
});
const queue = (...cards: ReturnType<typeof queued>[]) => ({ cards, newCount: cards.length, learningCount: 0, reviewCount: 0 });
const side = (text: string) => ({
  questionNodes: [{ value: { case: "text", value: text } }],
  answerNodes: [{ value: { case: "text", value: `${text} answer` } }],
  css: "",
});

/** The front of each Card's Note as the collection holds it now. */
let fronts: Record<string, string>;

const session = () => useSession.getState();
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  for (const fn of Object.values(core)) fn.mockReset();
  fronts = { "1": "first", "2": "second" };
  core.answerCard.mockResolvedValue({});
  core.buryOrSuspendCards.mockResolvedValue({ count: 1 });
  core.removeNotes.mockResolvedValue({ count: 1 });
  core.removeNoteTags.mockResolvedValue({});
  core.addNoteTags.mockResolvedValue({});
  core.scheduleCardsAsNew.mockResolvedValue({});
  core.setDueDate.mockResolvedValue({});
  core.setFlag.mockResolvedValue({ count: 1 });
  core.describeNextStates.mockImplementation((s: SchedulingStates) => Promise.resolve({ vals: [`${goodDays(s)}d`] }));
  core.extractAvTags.mockImplementation(({ text }: { text: string }) => Promise.resolve({ text, avTags: [] }));
  core.getCard.mockImplementation(({ cid }: { cid: bigint }) => Promise.resolve(queued(cid).card));
  core.getCurrentDeck.mockResolvedValue({ id: 1n, name: "Deck" });
  core.getDeck.mockResolvedValue({ kind: { case: "filtered" } });
  core.getNote.mockResolvedValue({ tags: [] });
  core.getPreferences.mockResolvedValue({});
  core.getUndoStatus.mockResolvedValue({ undo: "", lastStep: 0 });
  core.renderExistingCard.mockImplementation(({ cardId }: { cardId: bigint }) => Promise.resolve(side(fronts[String(cardId)])));
  core.setCurrentDeck.mockResolvedValue({});
  core.getQueuedCards.mockResolvedValue(queue(queued(1n), queued(2n)));
});

describe("the Card rendered ahead", () => {
  it("is not shown once its Note was edited, though its render was still running", async () => {
    const slow = deferred<ReturnType<typeof side>>();
    core.renderExistingCard.mockImplementation(({ cardId }: { cardId: bigint }) =>
      cardId === 2n ? slow.promise : Promise.resolve(side(fronts["1"])),
    );
    await session().start(null, false);
    expect(session().rendered?.question).toBe("first");

    // An edit made elsewhere changes the next Card's Note, and Study redraws.
    fronts["2"] = "second, edited";
    await session().redraw();
    core.renderExistingCard.mockImplementation(({ cardId }: { cardId: bigint }) => Promise.resolve(side(fronts[String(cardId)])));
    slow.resolve(side("second"));
    await settled();

    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    await session().reveal(null);
    await session().answer(Rating.GOOD);
    expect(session().rendered?.question).toBe("second, edited");
  });

  it("shows the intervals of the states it will be answered with", async () => {
    core.getQueuedCards.mockResolvedValue(queue(queued(1n), queued(2n, 10)));
    await session().start(null, false);
    await settled();

    // Answering the first Card moved the second one's next states (load balancing does this).
    core.getQueuedCards.mockResolvedValue(queue(queued(2n, 11)));
    await session().reveal(null);
    await session().answer(Rating.GOOD);
    expect(goodDays(session().queued?.states)).toBe(11);
    expect(session().intervals).toEqual(["11d"]);
  });

  it("is reused when nothing changed, so an answer renders nothing again", async () => {
    await session().start(null, false);
    await settled();
    core.renderExistingCard.mockClear();
    core.describeNextStates.mockClear();

    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    await session().reveal(null);
    await session().answer(Rating.GOOD);
    expect(session().rendered?.question).toBe("second");
    expect(core.renderExistingCard).not.toHaveBeenCalled();
    expect(core.describeNextStates).not.toHaveBeenCalled();
  });
});

describe("MathJax", () => {
  it("is asked for while the answer before a Card with maths is up, and never for Cards without", async () => {
    await session().start(null, false);
    await settled();
    await session().reveal(null);
    expect(session()).toMatchObject({ rendered: { hasMath: false }, mathNext: false });

    fronts["3"] = "third \\(x^2\\)";
    core.getQueuedCards.mockResolvedValue(queue(queued(2n), queued(3n)));
    await session().answer(Rating.GOOD);
    await settled();
    await session().reveal(null);
    expect(session()).toMatchObject({ rendered: { question: "second", hasMath: false }, mathNext: true });

    core.getQueuedCards.mockResolvedValue(queue(queued(3n), queued(1n)));
    await session().answer(Rating.GOOD);
    expect(session()).toMatchObject({ rendered: { hasMath: true }, mathNext: false });
  });

  it("is not waited for: a next Card still being rendered loads it itself", async () => {
    core.renderExistingCard.mockImplementation(({ cardId }: { cardId: bigint }) => (cardId === 2n ? new Promise(() => undefined) : Promise.resolve(side(fronts["1"]))));
    await session().start(null, false);
    await session().reveal(null);
    expect(session()).toMatchObject({ phase: "answer", mathNext: false });
  });
});

describe("starting a session", () => {
  it("reports a Deck that cannot be selected instead of loading for ever", async () => {
    core.setCurrentDeck.mockRejectedValue(new Error("No such deck"));
    await session().start(9n, false).catch(() => undefined);
    expect(session().phase).toBe("finished");
    expect(session().error).toBe("No such deck");
  });

  it("does not select its Deck once another session started", async () => {
    const slow = deferred<object>();
    core.getPreferences.mockReturnValueOnce(slow.promise);
    const first = session().start(1n, false);
    await session().start(2n, false);
    slow.resolve({});
    await first;
    expect(core.setCurrentDeck.mock.calls.at(-1)?.[0]).toEqual({ did: 2n });
    expect(session().deckId).toBe(2n);
  });
});

describe("a change made outside Study", () => {
  const reviewedElsewhere = () => core.getQueuedCards.mockResolvedValue(queue(queued(1n, 20), queued(2n)));

  it("reaches the Card on screen: it stays on its side and is answered with the new states", async () => {
    await session().start(null, false);
    await session().reveal("typed");
    const { shownAt, revealedAt } = session();
    fronts["1"] = "first, synced";
    reviewedElsewhere();
    await session().refresh();

    expect(session()).toMatchObject({ phase: "answer", typed: "typed", shownAt, revealedAt, intervals: ["20d"] });
    expect(session().rendered?.question).toBe("first, synced");
    expect(session().answerHtml).toContain("first, synced answer");
    await session().answer(Rating.GOOD);
    expect(goodDays({ ...states(0), good: core.answerCard.mock.calls[0][0].newState } as SchedulingStates)).toBe(20);
  });

  it("moves on when the Card on screen is no longer due", async () => {
    await session().start(null, false);
    await session().reveal(null);
    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    await session().refresh();
    expect(session()).toMatchObject({ phase: "question", answerHtml: null });
    expect(session().rendered?.question).toBe("second");
  });

  it("does not bring back a Card answered while the queue was being read", async () => {
    await session().start(null, false);
    await session().reveal(null);
    const slow = deferred<ReturnType<typeof queue>>();
    core.getQueuedCards.mockReturnValueOnce(slow.promise);
    const refreshing = session().refresh();
    const answering = deferred<object>();
    core.answerCard.mockReturnValue(answering.promise);
    const answered = session().answer(Rating.GOOD);
    slow.resolve(queue(queued(1n), queued(2n)));
    await refreshing;
    expect(session().phase).toBe("loading");
    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    answering.resolve({});
    await answered;
    expect(session()).toMatchObject({ phase: "question", queued: { card: { id: 2n } } });
  });

  it("reads the queue again when an answer is refused, so the next one goes to the right Card", async () => {
    await session().start(null, false);
    await session().reveal(null);
    // The Card was buried or changed elsewhere, and the queue is still being read.
    core.getQueuedCards.mockReturnValueOnce(new Promise(() => undefined));
    void session().refresh();
    core.answerCard.mockRejectedValueOnce(new Error("not at top of queue"));
    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    await expect(session().answer(Rating.GOOD)).rejects.toThrow("not at top of queue");
    expect(session()).toMatchObject({ phase: "question", queued: { card: { id: 2n } } });
  });

  it("keeps the answer up when an answer is refused and the Card is still the one due", async () => {
    await session().start(null, false);
    await session().reveal("typed");
    core.answerCard.mockRejectedValueOnce(new Error("card was modified"));
    core.getQueuedCards.mockResolvedValue(queue(queued(1n, 20), queued(2n)));
    await expect(session().answer(Rating.GOOD)).rejects.toThrow("card was modified");
    expect(session()).toMatchObject({ phase: "answer", typed: "typed", intervals: ["20d"] });
  });

  it("finishes the session when nothing is left", async () => {
    await session().start(null, false);
    core.getQueuedCards.mockResolvedValue(queue());
    await session().refresh();
    expect(session().phase).toBe("finished");
  });

  it("does not leave the finished screen", async () => {
    core.getQueuedCards.mockResolvedValue(queue());
    await session().start(null, false);
    core.getQueuedCards.mockResolvedValue(queue(queued(1n)));
    await session().refresh();
    expect(session().phase).toBe("finished");
  });
});

describe("undoing the Deck being studied", () => {
  /** The Decks there are, and the current one, as the core has them. */
  let decks: Record<string, string>;
  let current: bigint;

  /** Studies the new Deck 5, whose adding is the step Undo reverts and Redo brings back. */
  async function studyNewDeck() {
    decks = { "1": "Deck", "5": "New Deck" };
    current = 5n;
    core.getDeck.mockImplementation(({ did }: { did: bigint }) =>
      decks[String(did)]
        ? Promise.resolve({ kind: { case: "filtered" } })
        : Promise.reject(new CoreError(create(BackendErrorSchema, { kind: BackendError_Kind.NOT_FOUND_ERROR, message: "no such deck" }))),
    );
    // As in the core: any id can be chosen, and Default stands in for a Deck that is not there.
    core.setCurrentDeck.mockImplementation(({ did }: { did: bigint }) => Promise.resolve(void (current = did)));
    core.getCurrentDeck.mockImplementation(() => Promise.resolve(decks[String(current)] ? { id: current, name: decks[String(current)] } : { id: 1n, name: "Default" }));
    core.undo.mockImplementation(() => {
      delete decks["5"];
      current = 1n;
      return Promise.resolve({ operation: "actions-add-deck", changes: { config: true, studyQueues: true } });
    });
    await session().start(5n, false);
    core.getUndoStatus.mockResolvedValue({ undo: "actions-add-deck", lastStep: 4 });
    core.setCurrentDeck.mockClear();
  }

  it("goes on in the Deck that is current then, under its name", async () => {
    await studyNewDeck();
    await session().undo();
    expect(core.setCurrentDeck).not.toHaveBeenCalled();
    expect(session()).toMatchObject({ deckId: 1n, deck: { id: 1n, name: "Deck" }, phase: "question" });
  });

  it("goes back to the Deck that Redo brings back", async () => {
    await studyNewDeck();
    await session().undo();
    decks["5"] = "New Deck";
    current = 5n;
    await session().redone("actions-add-deck");
    // Choosing a Deck would empty the redo queue.
    expect(core.setCurrentDeck).not.toHaveBeenCalled();
    expect(session()).toMatchObject({ deckId: 5n, deck: { id: 5n, name: "New Deck" }, phase: "question" });
  });

  it.each(["undo", "redone"] as const)("leaves a session alone that starts before %s has read the Deck", async (step) => {
    await studyNewDeck();
    decks["2"] = "Other";
    const read = deferred<{ id: bigint; name: string }>();
    core.getCurrentDeck.mockReturnValueOnce(read.promise);
    const before = session()[step]("actions-add-deck");
    await settled();
    const started = session().start(2n, false);
    read.resolve({ id: 1n, name: "Deck" });
    await Promise.all([before, started]);
    expect(current).toBe(2n);
    expect(session()).toMatchObject({ deckId: 2n, deck: { id: 2n, name: "Other" }, phase: "question" });
  });

  it("does not choose the Deck again that is gone, when Study is returned to", async () => {
    await studyNewDeck();
    await session().undo();
    await session().start(5n, false);
    expect(core.setCurrentDeck).not.toHaveBeenCalled();
    expect(session()).toMatchObject({ deckId: null, deck: { id: 1n, name: "Deck" }, phase: "question" });
  });

  it("stays in its Deck when the core cannot tell whether it is there", async () => {
    await studyNewDeck();
    core.getDeck.mockRejectedValueOnce(new Error("database is locked"));
    await session().undo();
    expect(core.setCurrentDeck.mock.calls[0][0]).toEqual({ did: 5n });
  });

  it("says so when the Deck cannot be read, instead of leaving the old Card up", async () => {
    await studyNewDeck();
    core.getCurrentDeck.mockRejectedValueOnce(new Error("database is locked"));
    await expect(session().undo()).resolves.toBe("actions-add-deck");
    expect(session()).toMatchObject({ phase: "finished", error: "database is locked" });
  });
});

describe("a session that follows another, or an error", () => {
  it("shows nothing of the session before it while the first Card loads", async () => {
    await session().start(1n, false);
    expect(session().rendered?.question).toBe("first");
    core.getQueuedCards.mockReturnValueOnce(new Promise(() => undefined));
    void session().start(2n, false);
    await settled();
    expect(session()).toMatchObject({ phase: "loading", rendered: null, answerHtml: null, counts: null });
  });

  it("is not disturbed by a queue the session before it was still reading", async () => {
    await session().start(1n, false);
    const slow = deferred<ReturnType<typeof queue>>();
    core.getQueuedCards.mockReturnValueOnce(slow.promise);
    const before = session().refresh();
    const prefs = deferred<object>();
    core.getPreferences.mockReturnValueOnce(prefs.promise);
    const started = session().start(2n, false);
    slow.resolve(queue(queued(1n)));
    await before;
    expect(session()).toMatchObject({ phase: "loading", rendered: null });
    prefs.resolve({});
    await started;
  });

  it("tries again in the Deck that was asked for, and keeps what was answered", async () => {
    await session().start(1n, false);
    await session().reveal(null);
    core.getQueuedCards.mockRejectedValueOnce(new Error("locked"));
    await session().answer(Rating.GOOD);
    expect(session()).toMatchObject({ phase: "finished", error: "locked", answered: 1 });

    core.setCurrentDeck.mockClear();
    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    await session().retry();
    expect(core.setCurrentDeck.mock.calls[0][0]).toEqual({ did: 1n });
    expect(session()).toMatchObject({ phase: "question", error: null, answered: 1, queued: { card: { id: 2n } } });
  });
});

describe("undoing past the first answer", () => {
  it("stops at the choice of this Deck, and leaves Redo what was undone", async () => {
    await session().start(1n, false);
    core.setCurrentDeck.mockClear();
    core.getUndoStatus.mockResolvedValue({ undo: "browsing-select-deck", lastStep: 4 });
    await expect(session().undo()).resolves.toBeNull();
    expect(toast).toHaveBeenCalledWith("actions-nothing-to-undo");
    // Undoing it would leave the Deck, and choosing the Deck again empties the redo queue.
    expect(core.undo).not.toHaveBeenCalled();
    expect(core.setCurrentDeck).not.toHaveBeenCalled();
    expect(session()).toMatchObject({ phase: "question", queued: { card: { id: 1n } } });
  });

  it("leaves Redo alone when the step undone changed settings but not the Deck", async () => {
    await session().start(1n, false);
    core.setCurrentDeck.mockClear();
    core.getUndoStatus.mockResolvedValue({ undo: "actions-set-due-date", lastStep: 4 });
    // Set Due Date and Forget also store what was entered, as a setting.
    core.undo.mockResolvedValue({ operation: "actions-set-due-date", changes: { config: true, studyQueues: true } });
    await expect(session().undo()).resolves.toBe("actions-set-due-date");
    // Choosing even the same Deck again would empty the redo queue.
    expect(core.setCurrentDeck).not.toHaveBeenCalled();
  });

  it("stays in this Deck when the step undone brings another one back", async () => {
    let current = 1n;
    core.setCurrentDeck.mockImplementation(({ did }: { did: bigint }) => Promise.resolve(void (current = did)));
    core.getQueuedCards.mockImplementation(() => Promise.resolve(queue(queued(current))));
    core.getCurrentDeck.mockImplementation(() => Promise.resolve({ id: current, name: "Deck" }));
    core.getUndoStatus.mockResolvedValue({ undo: "decks-delete-deck", lastStep: 4 });
    core.undo.mockImplementation(() => {
      current = 2n;
      return Promise.resolve({ operation: "decks-delete-deck", changes: { config: true, studyQueues: true } });
    });
    await session().start(1n, false);
    await expect(session().undo()).resolves.toBe("decks-delete-deck");
    expect(session()).toMatchObject({ phase: "question", queued: { card: { id: 1n } } });
  });
});

describe("the last answer of a session", () => {
  /** Answers the only Card left, which ends the session. */
  async function finish() {
    core.getQueuedCards.mockResolvedValue(queue(queued(1n)));
    await session().start(1n, false);
    await session().reveal(null);
    core.getQueuedCards.mockResolvedValue(queue());
    core.getUndoStatus.mockResolvedValue({ undo: "actions-answer-card", lastStep: 7 });
    await session().answer(Rating.EASY);
    expect(session().phase).toBe("finished");
  }

  it("can still be taken back by the Undo chip, and its Card returns", async () => {
    await finish();
    expect(session().lastAnswer).toMatchObject({ rating: Rating.EASY, step: 7 });

    core.undo.mockResolvedValue({ operation: "actions-answer-card", changes: { studyQueues: true } });
    core.getQueuedCards.mockResolvedValue(queue(queued(1n)));
    await session().undo();
    expect(session()).toMatchObject({ phase: "question", lastAnswer: null, answered: 0, queued: { card: { id: 1n } } });
  });

  it("is not offered once another step followed it", async () => {
    await finish();
    core.getUndoStatus.mockResolvedValue({ undo: "studying-unbury", lastStep: 8 });
    await session().confirmLastAnswer();
    expect(session().lastAnswer).toBeNull();
  });
});

describe("the timebox", () => {
  const LIMIT_SECS = 600;
  const start = Date.now();
  const after = (secs: number) => vi.setSystemTime(start + secs * 1000);
  const answer = async (...left: ReturnType<typeof queued>[]) => {
    core.getQueuedCards.mockResolvedValue(queue(...left));
    await session().reveal(null);
    await session().answer(Rating.GOOD);
  };
  beforeEach(async () => {
    after(0);
    core.getPreferences.mockResolvedValue({ reviewing: { timeLimitSecs: LIMIT_SECS } });
    await session().start(1n, false);
  });
  afterEach(() => void vi.useRealTimers());

  it("does not count the wait on the Finished screen, and starts there with no Cards", async () => {
    await answer();
    expect(session().phase).toBe("finished");
    after(LIMIT_SECS + 1);
    core.getQueuedCards.mockResolvedValue(queue(queued(1n), queued(2n)));
    await session().reload();
    await answer(queued(2n));
    expect(session()).toMatchObject({ phase: "question", timeboxNotice: null });

    after(2 * LIMIT_SECS + 2);
    await answer(queued(1n));
    expect(session()).toMatchObject({ phase: "timebox", timeboxNotice: { cards: 2, minutes: 10 }, answered: 3 });
  });

  it("is reached at the limit in a session that goes on without a break", async () => {
    await answer(queued(2n));
    after(LIMIT_SECS + 1);
    await answer(queued(1n));
    expect(session()).toMatchObject({ phase: "timebox", timeboxNotice: { cards: 2, minutes: 10 } });
  });
});

describe("the Undo chip for Card actions", () => {
  it("shows the bury notice, replaces it with Good on the next answer, and clears on undo", async () => {
    await session().start(1n, false);
    core.getUndoStatus.mockResolvedValue({ undo: "Bury", lastStep: 11 });
    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    await session().bury("card");
    expect(session()).toMatchObject({
      lastAnswer: null,
      lastNotice: { text: "studying-cards-buried", step: 11 },
    });

    // Answering Good replaces the bury notice with Good.
    await session().reveal(null);
    core.getUndoStatus.mockResolvedValue({ undo: "Answer Card", lastStep: 12 });
    core.getQueuedCards.mockResolvedValue(queue(queued(1n)));
    await session().answer(Rating.GOOD);
    expect(session()).toMatchObject({
      lastNotice: null,
      lastAnswer: { rating: Rating.GOOD, step: 12 },
    });

    // Bury again, then undo the bury: no chip remains.
    core.getUndoStatus.mockResolvedValue({ undo: "Bury", lastStep: 13 });
    core.getQueuedCards.mockResolvedValue(queue(queued(2n)));
    await session().bury("card");
    expect(session().lastNotice).toEqual({ text: "studying-cards-buried", step: 13 });

    core.undo.mockResolvedValue({ operation: "Bury", changes: { studyQueues: true } });
    core.getQueuedCards.mockResolvedValue(queue(queued(1n)));
    await session().undo();
    expect(session().lastNotice).toBeNull();
    expect(session().lastAnswer).toBeNull();
  });

  it("shows the action in the Undo chip for flag, mark, suspend, reset, set due date and delete", async () => {
    await session().start(1n, false);
    core.getUndoStatus.mockResolvedValue({ undo: "Flag", lastStep: 20 });
    await session().setFlag(1);
    expect(session().lastNotice).toMatchObject({ step: 20 });
    expect(session().lastNotice?.text).toBeTruthy();

    core.getUndoStatus.mockResolvedValue({ undo: "Mark", lastStep: 21 });
    await session().toggleMark();
    expect(session().lastNotice).toMatchObject({ step: 21 });
    expect(session().lastNotice?.text).toBeTruthy();

    core.getUndoStatus.mockResolvedValue({ undo: "Suspend", lastStep: 22 });
    await session().suspend("card");
    expect(session().lastNotice).toEqual({ text: "studying-card-suspended", step: 22 });

    core.getUndoStatus.mockResolvedValue({ undo: "Forget", lastStep: 23 });
    await session().forget(false, false);
    expect(session().lastNotice).toEqual({ text: "scheduling-forgot-cards", step: 23 });

    core.getUndoStatus.mockResolvedValue({ undo: "Set Due Date", lastStep: 24 });
    await session().setDueDate("1");
    expect(session().lastNotice).toEqual({ text: "scheduling-set-due-date-done", step: 24 });

    core.getUndoStatus.mockResolvedValue({ undo: "Delete", lastStep: 25 });
    await session().deleteNote();
    expect(session().lastNotice).toEqual({ text: "browsing-cards-deleted", step: 25 });

    // An external step drops the chip.
    core.getUndoStatus.mockResolvedValue({ undo: "Update Preferences", lastStep: 26 });
    await session().confirmLastAnswer();
    expect(session().lastNotice).toBeNull();
  });
});
