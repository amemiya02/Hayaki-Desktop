// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * One study session against the core's v3 queue, as Anki's `Reviewer` runs
 * it. The current Card is shown from a render made while the previous Card
 * was on screen whenever the queue agrees, so an answer reaches the next
 * question without waiting on the core.
 *
 * The phase is the session's one state machine: loading → question → answer
 * → loading, with `timebox` holding the next Card back while the timebox
 * notice is open, and `finished` once the queue is empty.
 */
import { toast } from "sonner";
import { create } from "zustand";

import * as core from "../anki/generated/core";
import { BackendError_Kind } from "../anki/proto/anki/backend_pb";
import type { UndoStatus } from "../anki/proto/anki/collection_pb";
import { CardAnswer_Rating } from "../anki/proto/anki/scheduler_pb";
import type { QueuedCards_QueuedCard, SchedulingState } from "../anki/proto/anki/scheduler_pb";
import { BuryOrSuspendCardsRequest_Mode, ScheduleCardsAsNewRequest_Context } from "../anki/proto/anki/scheduler_pb";
import { ConfigKey_String } from "../anki/proto/anki/config_pb";
import { CoreError } from "../anki/transport";
import { tr } from "../i18n";
import { renderAnswer, renderCard, type RenderedCard } from "./render";
import { intervalSecs } from "./time-text";
import { emitReviewerEvent } from "./reviewer-events";
import { DEFAULT_REVIEW_CONFIG, reviewConfigOf, reviewPrefsOf, type ReviewConfig, type ReviewPrefs } from "./review-config";
import { timeboxReached, undoRevertedAnswer, type Timebox, type TimeboxReached } from "./review-flow";

export type Phase = "loading" | "question" | "answer" | "timebox" | "finished";

export interface Counts {
  newCount: number;
  learningCount: number;
  reviewCount: number;
}

/**
 * The Rating the Undo chip shows ("↶ Good · 3d") until the next one. It is
 * dropped as soon as anything else becomes the step Undo would revert, so the
 * chip never names an answer that clicking it would not take back.
 */
export interface LastAnswer {
  rating: CardAnswer_Rating;
  /** The interval its answer button showed, such as "3d"; empty when there was none. */
  interval: string;
  /** The same interval in seconds, for the spoken label; null when unknown. */
  secs: number | null;
  /** The core's undo step for this answer, read with the next queue. */
  step: number | null;
}

/** The Deck the session studies, as the Finished screen and the study strip name it. */
export interface SessionDeck {
  id: bigint;
  /** The full path, `A::B`. */
  name: string;
}

/** What the reviewer tells the person after an answer (Anki's leech tooltip). */
export interface AnswerOutcome {
  leech: boolean;
  suspended: boolean;
}

interface SessionState {
  phase: Phase;
  deckId: bigint | null;
  queued: QueuedCards_QueuedCard | null;
  rendered: RenderedCard | null;
  answerHtml: string | null;
  /** What was typed into a type-in answer, kept so a redraw compares it again. */
  typed: string | null;
  counts: Counts;
  /** Next intervals for Again, Hard, Good and Easy, as the core describes them. */
  intervals: string[];
  /** Cards answered in this session, for the progress line and the timebox. */
  answered: number;
  /** Time spent on those Cards, as Anki records it (each answer capped at the preset's limit). */
  studiedMs: number;
  /** The last Rating, for the Undo chip; null once something else happened. */
  lastAnswer: LastAnswer | null;
  /** The Deck being studied; null until it is known. */
  deck: SessionDeck | null;
  /** When the question appeared (`performance.now()`); the answer timer starts here. */
  shownAt: number;
  /** When the answer appeared, or null on the question side. */
  revealedAt: number | null;
  /** The current Card's preset, as the reviewer reads it. */
  config: ReviewConfig;
  prefs: ReviewPrefs;
  marked: boolean;
  flag: number;
  error: string | null;
  canUndo: boolean;
  /** The Card shown before this one, for Previous Card Info. */
  previousCardId: bigint | null;
  /** Shift+A; off whenever a session starts, as in Anki. */
  autoAdvance: boolean;
  timebox: Timebox;
  /** Set while the phase is `timebox`. */
  timeboxNotice: TimeboxReached | null;
}

interface SessionActions {
  start(deckId: bigint | null, nightMode: boolean): Promise<void>;
  reveal(typed: string | null): Promise<void>;
  answer(rating: CardAnswer_Rating): Promise<AnswerOutcome | null>;
  /** Undoes the collection's last step; returns its name, or null when nothing was undone. */
  undo(): Promise<string | null>;
  /** After Edit ▸ Redo brought `operation` back: a redone answer counts again, and the queue is read afresh. */
  redone(operation: string): Promise<void>;
  /**
   * Checks the Undo chip against the core after something outside Study (another
   * screen, another window, a sync) may have changed what Undo would revert.
   */
  confirmLastAnswer(): Promise<void>;
  reload(): Promise<void>;
  /** Renders the current Card again after its Note changed, on the side it was on. */
  redraw(): Promise<void>;
  setFlag(flag: number): Promise<void>;
  toggleMark(): Promise<void>;
  bury(scope: "card" | "note"): Promise<void>;
  suspend(scope: "card" | "note"): Promise<void>;
  forget(restorePosition: boolean, resetCounts: boolean): Promise<void>;
  setDueDate(days: string): Promise<void>;
  deleteNote(): Promise<void>;
  setNightMode(nightMode: boolean): void;
  /** Drops the Undo chip, as leaving Study does. */
  forgetLastAnswer(): void;
  /** Returns whether auto advance is now on. */
  toggleAutoAdvance(): boolean;
  setAutoAdvance(on: boolean): void;
  /** Starts a new timebox and shows the next Card. */
  continueAfterTimebox(): Promise<void>;
}

let nightMode = false;
let prerendered: { rendered: RenderedCard; intervals: string[] | null } | null = null;
let loadGen = 0;
let startGen = 0;
/** Each answer's time in this session, newest last, so undoing one gives its time back. */
let answerMs: number[] = [];
/** The times undoing answers gave back, newest last, so redoing one counts it again. */
let undoneMs: number[] = [];
let prerenderGen = 0;
const configCache = new Map<bigint, ReviewConfig>();

/** The preset of the Deck a Card belongs to (its home Deck when in a filtered Deck). */
async function reviewConfig(deckId: bigint): Promise<ReviewConfig> {
  const cached = configCache.get(deckId);
  if (cached) return cached;
  let config = DEFAULT_REVIEW_CONFIG;
  try {
    const deck = await core.getDeck({ did: deckId });
    if (deck.kind.case === "normal") {
      config = reviewConfigOf((await core.getDeckConfig({ dcid: deck.kind.value.configId })).config);
    }
  } catch {
    // Anki's defaults apply when the preset cannot be read.
  }
  configCache.set(deckId, config);
  return config;
}

const emptyCounts: Counts = { newCount: 0, learningCount: 0, reviewCount: 0 };
const ORIGIN = { origin: "study" };

export const useSession = create<SessionState & SessionActions>((set, get) => {
  function renderOptions() {
    return { hidePlayButtons: get().prefs.hidePlayButtons };
  }

  async function load(): Promise<void> {
    const gen = ++loadGen;
    try {
      const [queue, undoStatus] = await Promise.all([
        core.getQueuedCards({ fetchLimit: 2, intradayLearningOnly: false }),
        core.getUndoStatus(),
      ]);
      if (gen !== loadGen) return;
      const counts = {
        newCount: queue.newCount,
        learningCount: queue.learningCount,
        reviewCount: queue.reviewCount,
      };
      const canUndo = !!undoStatus.undo;
      const lastAnswer = stillLastStep(get().lastAnswer, undoStatus);
      const [first, second] = queue.cards;
      const shownId = get().queued?.card?.id ?? null;
      if (!first?.card) {
        prerendered = null;
        set({
          phase: "finished",
          queued: null,
          rendered: null,
          answerHtml: null,
          counts,
          canUndo,
          // The session is over; the chip goes with it.
          lastAnswer: null,
          previousCardId: shownId ?? get().previousCardId,
        });
        return;
      }
      const card = first.card;
      const hit = prerendered && prerendered.rendered.cardId === card.id ? prerendered : null;
      const [rendered, intervals, config] = await Promise.all([
        hit ? Promise.resolve(hit.rendered) : renderCard(card, nightMode, renderOptions()),
        hit?.intervals
          ? Promise.resolve(hit.intervals)
          : first.states
            ? core.describeNextStates(first.states).then((r) => r.vals)
            : Promise.resolve<string[]>([]),
        reviewConfig(card.originalDeckId || card.deckId),
      ]);
      if (gen !== loadGen) return;
      set({
        phase: "question",
        queued: first,
        rendered,
        answerHtml: null,
        typed: null,
        counts,
        intervals,
        config,
        shownAt: performance.now(),
        revealedAt: null,
        marked: false,
        flag: card.flags & 0b111,
        error: null,
        canUndo,
        lastAnswer,
        previousCardId: shownId !== null && shownId !== card.id ? shownId : get().previousCardId,
      });
      emitReviewerEvent({ name: "reviewer.questionShown", cardId: card.id, noteId: card.noteId });
      void markedState(card.noteId).then((marked) => {
        if (gen === loadGen && get().queued?.card?.id === card.id) set({ marked });
      });
      // Render the following Card & its button intervals now, so answering feels instant.
      prerendered = null;
      const pGen = ++prerenderGen;
      if (second?.card) {
        const nextCard = second.card;
        const nextStates = second.states;
        void Promise.all([
          renderCard(nextCard, nightMode, renderOptions()),
          nextStates ? core.describeNextStates(nextStates).then((r) => r.vals).catch(() => null) : Promise.resolve(null),
        ])
          .then(([r, ivls]) => {
            if (pGen === prerenderGen && gen === loadGen) prerendered = { rendered: r, intervals: ivls };
          })
          .catch(() => undefined);
      }
    } catch (error) {
      if (gen !== loadGen) return;
      set({ error: error instanceof Error ? error.message : String(error), phase: "finished" });
    }
  }

  async function markedState(noteId: bigint): Promise<boolean> {
    const note = await core.getNote({ nid: noteId });
    return note.tags.some((tag) => tag.toLowerCase() === "marked");
  }

  function currentIds(): { cardId: bigint; noteId: bigint } | null {
    const card = get().queued?.card;
    return card ? { cardId: card.id, noteId: card.noteId } : null;
  }

  /** Runs an operation that changes the queue, then shows whatever comes next. */
  async function changeQueue(op: (ids: { cardId: bigint; noteId: bigint }) => Promise<unknown>): Promise<void> {
    const ids = currentIds();
    if (!ids) return;
    await op(ids);
    set({ lastAnswer: null });
    prerendered = null;
    await load();
  }

  async function buryOrSuspend(scope: "card" | "note", mode: BuryOrSuspendCardsRequest_Mode): Promise<void> {
    await changeQueue((ids) =>
      core.buryOrSuspendCards(
        { cardIds: scope === "card" ? [ids.cardId] : [], noteIds: scope === "note" ? [ids.noteId] : [], mode },
        ORIGIN,
      ),
    );
  }

  return {
    phase: "loading",
    deckId: null,
    queued: null,
    rendered: null,
    answerHtml: null,
    typed: null,
    counts: emptyCounts,
    intervals: [],
    answered: 0,
    studiedMs: 0,
    lastAnswer: null,
    deck: null,
    shownAt: 0,
    revealedAt: null,
    config: DEFAULT_REVIEW_CONFIG,
    prefs: reviewPrefsOf(undefined),
    marked: false,
    flag: 0,
    error: null,
    canUndo: false,
    previousCardId: null,
    autoAdvance: false,
    timebox: { startedAt: Date.now(), startReps: 0 },
    timeboxNotice: null,

    async start(deckId, night) {
      const gen = ++startGen;
      nightMode = night;
      prerendered = null;
      answerMs = [];
      undoneMs = [];
      // Presets may have changed since the last session (Options opens from here).
      configCache.clear();
      set({
        phase: "loading",
        deckId,
        deck: null,
        queued: null,
        answered: 0,
        studiedMs: 0,
        lastAnswer: null,
        error: null,
        previousCardId: null,
        autoAdvance: false,
        timebox: { startedAt: Date.now(), startReps: 0 },
        timeboxNotice: null,
      });
      try {
        set({ prefs: reviewPrefsOf((await core.getPreferences()).reviewing) });
      } catch {
        // Anki's defaults apply.
      }
      if (deckId !== null) await core.setCurrentDeck({ did: deckId }, ORIGIN);
      try {
        const deck = await core.getCurrentDeck();
        if (gen === startGen) set({ deck: { id: deck.id, name: deck.name } });
      } catch {
        // The strip falls back to the Card's Deck.
      }
      await load();
    },

    async reload() {
      prerendered = null;
      await load();
    },

    async redraw() {
      const { queued, phase, typed } = get();
      if (!queued?.card || (phase !== "question" && phase !== "answer")) return;
      try {
        const card = await core.getCard({ cid: queued.card.id });
        const rendered = await renderCard(card, nightMode, renderOptions());
        const answerHtml = phase === "answer" ? await renderAnswer(rendered, typed) : null;
        const marked = await markedState(card.noteId);
        if (get().queued?.card?.id !== card.id || get().phase !== phase) return;
        prerendered = null;
        // The Note was edited, which is now the step Undo would revert.
        set({ rendered, answerHtml, marked, flag: card.flags & 0b111, lastAnswer: null });
      } catch {
        // The Card or its Note is gone: show what the queue offers now.
        prerendered = null;
        await load();
      }
    },

    forgetLastAnswer() {
      set({ lastAnswer: null });
    },

    setNightMode(night) {
      if (night !== nightMode) {
        nightMode = night;
        prerendered = null;
      }
    },

    async reveal(typed) {
      const { rendered, phase } = get();
      if (!rendered || phase !== "question") return;
      const answerHtml = await renderAnswer(rendered, typed);
      if (get().rendered !== rendered || get().phase !== "question") return;
      set({ phase: "answer", answerHtml, typed, revealedAt: performance.now() });
      const shown = get().queued?.card;
      if (shown) emitReviewerEvent({ name: "reviewer.answerShown", cardId: shown.id, noteId: shown.noteId });
    },

    async answer(rating) {
      const { queued, phase, shownAt, config, answered, intervals } = get();
      if (!queued?.card || !queued.states || phase !== "answer") return null;
      const card = queued.card;
      const states = queued.states;
      const newState = [states.again, states.hard, states.good, states.easy][rating];
      const taken = Math.min(Math.round(performance.now() - shownAt), config.capMs);
      set({ phase: "loading" });
      try {
        await core.answerCard(
          {
            cardId: card.id,
            currentState: states.current,
            newState,
            rating,
            answeredAtMillis: BigInt(Date.now()),
            millisecondsTaken: taken,
          },
          ORIGIN,
        );
      } catch (error) {
        set({ phase: "answer" });
        throw error;
      }
      emitReviewerEvent({ name: "reviewer.answered", cardId: card.id, noteId: card.noteId, ease: rating + 1 });
      const reps = answered + 1;
      answerMs.push(taken);
      // A new step empties the core's redo queue.
      undoneMs = [];
      set({
        answered: reps,
        studiedMs: get().studiedMs + taken,
        lastAnswer: { rating, interval: intervals[rating] ?? "", secs: intervalSecs(newState), step: null },
      });
      const leech = rating === CardAnswer_Rating.AGAIN ? leechOutcome(card.id, newState) : Promise.resolve({ leech: false, suspended: false });
      const reached = timeboxReached(get().timebox, get().prefs.timeLimitSecs, Date.now(), reps);
      if (reached) {
        set({ phase: "timebox", timeboxNotice: reached });
        // No queue is read behind the notice: record the answer's undo step now.
        try {
          const status = await core.getUndoStatus();
          const last = get().lastAnswer;
          if (last && last.step === null) set({ lastAnswer: stillLastStep(last, status), canUndo: !!status.undo });
        } catch {
          // The next queue records it.
        }
      } else {
        await load();
      }
      return leech;
    },

    async continueAfterTimebox() {
      if (get().phase !== "timebox") return;
      set({ phase: "loading", timeboxNotice: null, timebox: { startedAt: Date.now(), startReps: get().answered } });
      await load();
    },

    async undo() {
      let undone;
      try {
        undone = await core.undo(ORIGIN);
      } catch (error) {
        // Whatever the chip named is gone: a sync, for one, empties the undo queue.
        set({ lastAnswer: null, canUndo: false });
        if (error instanceof CoreError && error.kind === BackendError_Kind.UNDO_EMPTY) toast(tr("actions-nothing-to-undo"));
        else toast.error(error instanceof Error ? error.message : String(error));
        return null;
      }
      prerendered = null;
      set({ lastAnswer: null });
      if (undoRevertedAnswer(undone.operation, tr("actions-answer-card"))) {
        // An answer of this session gives back its count and time, kept for Redo.
        const ms = answerMs.pop();
        if (ms !== undefined) {
          undoneMs.push(ms);
          set({ answered: Math.max(0, get().answered - 1), studiedMs: Math.max(0, get().studiedMs - ms) });
        }
        set({ timeboxNotice: null });
        await load();
      } else if (undone.changes?.studyQueues) {
        set({ timeboxNotice: null });
        await load();
      } else {
        // A flag, mark or edit: the Card and the side being read stay as they are.
        await get().redraw();
      }
      return undone.operation;
    },

    async redone(operation) {
      if (undoRevertedAnswer(operation, tr("actions-answer-card"))) {
        // The count and time its undo gave back, when that undo was this session's. The answer
        // at the top of the redo queue is the last one undone that is still there, so it is the
        // newest entry: anything undone after it was redone already, or went with it.
        const ms = undoneMs.pop();
        if (ms !== undefined) {
          answerMs.push(ms);
          set({ answered: get().answered + 1, studiedMs: get().studiedMs + ms });
        }
        set({ timeboxNotice: null });
      }
      prerendered = null;
      await load();
    },

    async confirmLastAnswer() {
      const last = get().lastAnswer;
      // An answer whose step is not recorded yet is checked by the queue now loading.
      if (!last || last.step === null) return;
      let status: UndoStatus;
      try {
        status = await core.getUndoStatus();
      } catch {
        return;
      }
      if (get().lastAnswer !== last) return;
      set({ lastAnswer: stillLastStep(last, status), canUndo: !!status.undo });
    },

    async setFlag(flag) {
      const ids = currentIds();
      if (!ids) return;
      const next = get().flag === flag ? 0 : flag;
      await core.setFlag({ cardIds: [ids.cardId], flag: next }, ORIGIN);
      set({ flag: next, lastAnswer: null });
    },

    async toggleMark() {
      const ids = currentIds();
      if (!ids) return;
      const marked = get().marked;
      const request = { noteIds: [ids.noteId], tags: "marked" };
      if (marked) await core.removeNoteTags(request, ORIGIN);
      else await core.addNoteTags(request, ORIGIN);
      set({ marked: !marked, lastAnswer: null });
    },

    bury: (scope) => buryOrSuspend(scope, BuryOrSuspendCardsRequest_Mode.BURY_USER),
    suspend: (scope) => buryOrSuspend(scope, BuryOrSuspendCardsRequest_Mode.SUSPEND),

    forget: (restorePosition, resetCounts) =>
      changeQueue((ids) =>
        core.scheduleCardsAsNew(
          {
            cardIds: [ids.cardId],
            log: true,
            restorePosition,
            resetCounts,
            context: ScheduleCardsAsNewRequest_Context.REVIEWER,
          },
          ORIGIN,
        ),
      ),

    setDueDate: (days) =>
      changeQueue((ids) =>
        core.setDueDate({ cardIds: [ids.cardId], days, configKey: { key: ConfigKey_String.SET_DUE_REVIEWER } }, ORIGIN),
      ),

    deleteNote: () => changeQueue((ids) => core.removeNotes({ noteIds: [ids.noteId], cardIds: [] }, ORIGIN)),

    toggleAutoAdvance() {
      const on = !get().autoAdvance;
      set({ autoAdvance: on });
      return on;
    },

    setAutoAdvance(on) {
      set({ autoAdvance: on });
    },
  };
});

/**
 * Keeps the Undo chip only while its answer is still the step Undo would
 * revert: the first undo status after the answer records the step, and any
 * other step since (an edit, a bury, an undo from the menu bar, a preference
 * changed in Settings) drops it. An empty undo queue drops it too: a sync
 * empties the queue without starting a step, so the counter alone would not
 * tell.
 */
export function stillLastStep(last: LastAnswer | null, status: Pick<UndoStatus, "undo" | "lastStep">): LastAnswer | null {
  if (!last || !status.undo) return null;
  if (last.step === null) return { ...last, step: status.lastStep };
  return last.step === status.lastStep ? last : null;
}

/** Anki's `state_is_leech`, and whether the leech action suspended the Card. */
async function leechOutcome(cardId: bigint, newState: SchedulingState | undefined): Promise<AnswerOutcome> {
  try {
    if (!newState || !(await core.stateIsLeech(newState)).val) return { leech: false, suspended: false };
    const card = await core.getCard({ cid: cardId });
    return { leech: true, suspended: card.queue < 0 };
  } catch {
    return { leech: false, suspended: false };
  }
}

export { CardAnswer_Rating as Rating };
