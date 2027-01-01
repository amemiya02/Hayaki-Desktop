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
import { equals } from "@bufbuild/protobuf";
import { toast } from "sonner";
import { create } from "zustand";

import * as core from "../anki/generated/core";
import { BackendError_Kind } from "../anki/proto/anki/backend_pb";
import type { UndoStatus } from "../anki/proto/anki/collection_pb";
import { CardAnswer_Rating } from "../anki/proto/anki/scheduler_pb";
import type { QueuedCards_QueuedCard, SchedulingState, SchedulingStates } from "../anki/proto/anki/scheduler_pb";
import { BuryOrSuspendCardsRequest_Mode, ScheduleCardsAsNewRequest_Context, SchedulingStatesSchema } from "../anki/proto/anki/scheduler_pb";
import { ConfigKey_String } from "../anki/proto/anki/config_pb";
import { CoreError } from "../anki/transport";
import { deckIsGone, isDeckChoice, makeCurrent } from "../current-deck";
import { tr } from "../i18n";
import { tstudy } from "../strings/study";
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

/**
 * An undoable Card or Note action (bury, suspend, delete, flag, mark, reset,
 * set due date) shown in the Undo chip while it is still the last undo step.
 */
export interface LastNotice {
  text: string;
  step: number | null;
}

const FLAG_KEYS = [
  "",
  "actions-flag-red",
  "actions-flag-orange",
  "actions-flag-green",
  "actions-flag-blue",
  "actions-flag-pink",
  "actions-flag-turquoise",
  "actions-flag-purple",
] as const;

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
  /** Whether the next Card needs MathJax: known with the answer, so it can load while that is read. */
  mathNext: boolean;
  /** What was typed into a type-in answer, kept so a redraw compares it again. */
  typed: string | null;
  /** What is left to study; null until the queue was read. */
  counts: Counts | null;
  /** Next intervals for Again, Hard, Good and Easy, as the core describes them. */
  intervals: string[];
  /** Cards answered in this session, for the progress line and the timebox. */
  answered: number;
  /** Time spent on those Cards, as Anki records it (each answer capped at the preset's limit). */
  studiedMs: number;
  /** The last Rating, for the Undo chip; null once something else happened. */
  lastAnswer: LastAnswer | null;
  /** The last undoable Card or Note action, for the Undo chip; cleared by an answer. */
  lastNotice: LastNotice | null;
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
  /** After an error: goes on in the same Deck, with what was answered so far still counted. */
  retry(): Promise<void>;
  /** Studies on in the same Deck from the Finished screen, in a new timebox. */
  reload(): Promise<void>;
  /** Takes over a change to the queue made outside Study, such as a sync. An answer sent with the old states would be refused. */
  refresh(): Promise<void>;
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
/**
 * The Card after the current one, prepared while the current one is studied.
 * It holds the work itself, finished or not, so setting it to null is all it
 * takes to abandon a render that would show an edited Note as it was.
 */
interface Ahead {
  cardId: bigint;
  rendered: Promise<RenderedCard>;
  /** Once rendered: whether it needs MathJax. */
  hasMath: boolean;
  /** What the answer buttons say for `states`; other states need their own. */
  states: SchedulingStates | undefined;
  intervals: Promise<string[]>;
}
let ahead: Ahead | null = null;
let loadGen = 0;
let startGen = 0;
/** Each answer's time in this session, newest last, so undoing one gives its time back. */
let answerMs: number[] = [];
/** The times undoing answers gave back, newest last, so redoing one counts it again. */
let undoneMs: number[] = [];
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

function describeIntervals(states: SchedulingStates | undefined): Promise<string[]> {
  return states ? core.describeNextStates(states).then((r) => r.vals) : Promise.resolve([]);
}

const ORIGIN = { origin: "study" };

export const useSession = create<SessionState & SessionActions>((set, get) => {
  function renderOptions() {
    return { hidePlayButtons: get().prefs.hidePlayButtons };
  }

  /** Starts preparing a Card. A failure waits here, unreported, until the Card is actually shown. */
  function prepare({ card, states }: QueuedCards_QueuedCard): Ahead | null {
    if (!card) return null;
    const work: Ahead = {
      cardId: card.id,
      rendered: renderCard(card, nightMode, renderOptions()),
      hasMath: false,
      states,
      intervals: describeIntervals(states),
    };
    work.rendered.then(
      (rendered) => (work.hasMath = rendered.hasMath),
      () => undefined,
    );
    work.intervals.catch(() => undefined);
    return work;
  }

  /** Ends the session on an error, which the Finished screen shows. */
  function fail(error: unknown): void {
    set({ error: error instanceof Error ? error.message : String(error), phase: "finished" });
  }

  /** Shows the queue's first Card. With `stay`, the Card on screen keeps its side if it is still that Card. */
  async function load({ stay = false } = {}): Promise<void> {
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
      const lastAnswer = stillLastStep(get().lastAnswer, undoStatus);
      const lastNotice = stillLastStep(get().lastNotice, undoStatus);
      const [first, second] = queue.cards;
      const shownId = get().queued?.card?.id ?? null;
      if (!first?.card) {
        ahead = null;
        set({
          phase: "finished",
          queued: null,
          rendered: null,
          answerHtml: null,
          counts,
          // The chip stays: a wrong key may have ended the session.
          lastAnswer,
          lastNotice,
          previousCardId: shownId ?? get().previousCardId,
        });
        return;
      }
      const card = first.card;
      const hit = ahead?.cardId === card.id ? ahead : null;
      const render = () => renderCard(card, nightMode, renderOptions());
      // Answering a Card can move the next one's states (load balancing), and its buttons with them.
      const sameStates = !!hit?.states && !!first.states && equals(SchedulingStatesSchema, hit.states, first.states);
      const [rendered, intervals, config] = await Promise.all([
        hit ? hit.rendered.catch(render) : render(),
        hit && sameStates ? hit.intervals.catch(() => describeIntervals(first.states)) : describeIntervals(first.states),
        reviewConfig(card.originalDeckId || card.deckId),
      ]);
      const before = get();
      const stays = stay && shownId === card.id;
      const side = stays && before.answerHtml !== null ? "answer" : "question";
      const answerHtml = side === "answer" ? await renderAnswer(rendered, before.typed) : null;
      if (gen !== loadGen) return;
      set({
        phase: side,
        queued: first,
        rendered,
        answerHtml,
        mathNext: false,
        typed: null,
        counts,
        intervals,
        config,
        shownAt: performance.now(),
        revealedAt: null,
        marked: false,
        flag: card.flags & 0b111,
        error: null,
        lastAnswer,
        lastNotice,
        previousCardId: shownId !== null && shownId !== card.id ? shownId : get().previousCardId,
        ...(stays && { typed: before.typed, shownAt: before.shownAt, revealedAt: before.revealedAt, marked: before.marked }),
      });
      if (!stays) emitReviewerEvent({ name: "reviewer.questionShown", cardId: card.id, noteId: card.noteId });
      void markedState(card.noteId).then((marked) => {
        if (gen === loadGen && get().queued?.card?.id === card.id) set({ marked });
      });
      // Prepare the following Card now, so an answer reaches it without waiting on the core.
      ahead = second ? prepare(second) : null;
    } catch (error) {
      if (gen === loadGen) fail(error);
    }
  }

  /** Studies on in the Deck the core has current, under its name. */
  function follow({ id, name }: { id: bigint; name: string }): void {
    set({ deckId: id, deck: { id, name } });
  }

  /** Makes the session's Deck the current one and shows its first Card, unless another session starts meanwhile. */
  async function open(gen: number): Promise<void> {
    const { deckId } = get();
    try {
      // An undo may have taken the Deck away since Study was opened on it.
      const gone = deckId !== null && (await deckIsGone(deckId));
      if (gen !== startGen) return;
      if (gone) set({ deckId: null });
      else if (deckId !== null) await makeCurrent(deckId, ORIGIN);
    } catch (error) {
      if (gen === startGen) fail(error);
      return;
    }
    if (gen !== startGen) return;
    const named = core.getCurrentDeck().then(
      (deck) => {
        if (gen === startGen) set({ deck: { id: deck.id, name: deck.name } });
      },
      // The strip falls back to the Card's Deck.
      () => undefined,
    );
    await Promise.all([named, load()]);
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
  async function changeQueue<T>(op: (ids: { cardId: bigint; noteId: bigint }) => Promise<T>, notice: (result: T) => string): Promise<void> {
    const ids = currentIds();
    if (!ids) return;
    const result = await op(ids);
    set({ lastAnswer: null, lastNotice: { text: notice(result), step: null } });
    ahead = null;
    await load();
  }

  /** Shows an in-place Card/Note action in the Undo chip and records its undo step. */
  async function recordNotice(text: string): Promise<void> {
    const notice: LastNotice = { text, step: null };
    set({ lastAnswer: null, lastNotice: notice });
    try {
      const status = await core.getUndoStatus();
      if (get().lastNotice === notice) set({ lastNotice: stillLastStep(notice, status) });
    } catch {
      // Checked on the next queue or external change.
    }
  }

  async function buryOrSuspend(scope: "card" | "note", mode: BuryOrSuspendCardsRequest_Mode): Promise<void> {
    await changeQueue(
      (ids) =>
        core.buryOrSuspendCards(
          { cardIds: scope === "card" ? [ids.cardId] : [], noteIds: scope === "note" ? [ids.noteId] : [], mode },
          ORIGIN,
        ),
      (out) =>
        mode === BuryOrSuspendCardsRequest_Mode.BURY_USER
          ? tr("studying-cards-buried", { count: Math.max(1, out.count) })
          : scope === "card"
            ? tr("studying-card-suspended")
            : tr("studying-note-suspended"),
    );
  }

  return {
    phase: "loading",
    deckId: null,
    queued: null,
    rendered: null,
    answerHtml: null,
    mathNext: false,
    typed: null,
    counts: null,
    intervals: [],
    answered: 0,
    studiedMs: 0,
    lastAnswer: null,
    lastNotice: null,
    deck: null,
    shownAt: 0,
    revealedAt: null,
    config: DEFAULT_REVIEW_CONFIG,
    prefs: reviewPrefsOf(undefined),
    marked: false,
    flag: 0,
    error: null,
    previousCardId: null,
    autoAdvance: false,
    timebox: { startedAt: Date.now(), startReps: 0 },
    timeboxNotice: null,

    async start(deckId, night) {
      const gen = ++startGen;
      // A queue the session before this one is still reading.
      loadGen++;
      nightMode = night;
      ahead = null;
      answerMs = [];
      undoneMs = [];
      // Presets may have changed since the last session (Options opens from here).
      configCache.clear();
      set({
        phase: "loading",
        deckId,
        deck: null,
        queued: null,
        rendered: null,
        answerHtml: null,
        counts: null,
        answered: 0,
        studiedMs: 0,
        lastAnswer: null,
        lastNotice: null,
        error: null,
        previousCardId: null,
        autoAdvance: false,
        timebox: { startedAt: Date.now(), startReps: 0 },
        timeboxNotice: null,
      });
      const prefs = await core.getPreferences().then((p) => reviewPrefsOf(p.reviewing), () => null);
      if (gen !== startGen) return;
      // Anki's defaults apply when the preferences cannot be read.
      if (prefs) set({ prefs });
      await open(gen);
    },

    async retry() {
      ahead = null;
      set({ phase: "loading", error: null });
      await open(++startGen);
    },

    async reload() {
      ahead = null;
      // As Anki's Study Now does; or the time spent on the Finished screen would count.
      set({ timebox: { startedAt: Date.now(), startReps: get().answered } });
      await load();
    },

    async refresh() {
      const { phase } = get();
      if (phase !== "question" && phase !== "answer") return;
      ahead = null;
      configCache.clear();
      await load({ stay: true });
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
        ahead = null;
        // The Note was edited, which is now the step Undo would revert.
        set({ rendered, answerHtml, marked, flag: card.flags & 0b111, lastAnswer: null, lastNotice: null });
      } catch {
        // The Card or its Note is gone: show what the queue offers now.
        ahead = null;
        await load();
      }
    },

    forgetLastAnswer() {
      set({ lastAnswer: null, lastNotice: null });
    },

    setNightMode(night) {
      if (night !== nightMode) {
        nightMode = night;
        ahead = null;
      }
    },

    async reveal(typed) {
      const { rendered, phase } = get();
      if (!rendered || phase !== "question") return;
      const answerHtml = await renderAnswer(rendered, typed);
      if (get().rendered !== rendered || get().phase !== "question") return;
      set({ phase: "answer", answerHtml, mathNext: !!ahead?.hasMath, typed, revealedAt: performance.now() });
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
      // A queue still being read from before this answer would show the Card once more.
      loadGen++;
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
        // Refused: the Card was buried or changed meanwhile, or the queue is another one now.
        // Until it is read again, the next try would answer a Card that is not due.
        ahead = null;
        await load({ stay: true });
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
        lastNotice: null,
      });
      const leech = rating === CardAnswer_Rating.AGAIN ? leechOutcome(card.id, newState) : Promise.resolve({ leech: false, suspended: false });
      const reached = timeboxReached(get().timebox, get().prefs.timeLimitSecs, Date.now(), reps);
      if (reached) {
        set({ phase: "timebox", timeboxNotice: reached });
        // No queue is read behind the notice: record the answer's undo step now.
        try {
          const status = await core.getUndoStatus();
          const last = get().lastAnswer;
          if (last && last.step === null) set({ lastAnswer: stillLastStep(last, status) });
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
      const gen = startGen;
      // The choice of this Deck is where the session began. Undoing it would leave the Deck,
      // and choosing the Deck again would empty the redo queue.
      const next = await core.getUndoStatus().catch(() => null);
      if (next && isDeckChoice(next.undo)) {
        toast(tr("actions-nothing-to-undo"));
        return null;
      }
      let undone;
      try {
        undone = await core.undo(ORIGIN);
      } catch (error) {
        // Whatever the chip named is gone: a sync, for one, empties the undo queue.
        set({ lastAnswer: null, lastNotice: null });
        if (error instanceof CoreError && error.kind === BackendError_Kind.UNDO_EMPTY) toast(tr("actions-nothing-to-undo"));
        else toast.error(error instanceof Error ? error.message : String(error));
        return null;
      }
      ahead = null;
      set({ lastAnswer: null, lastNotice: null });
      // A Deck deleted before this session comes back as the current one, and this one is studied on.
      const own = get().deckId ?? get().deck?.id;
      if (own !== undefined && undone.changes?.config) {
        try {
          // Asked first: choosing even the current Deck again empties the redo queue.
          const current = await core.getCurrentDeck();
          // The step undone may have added this Deck.
          const gone = current.id !== own && (await deckIsGone(own));
          // Another session, started meanwhile, chooses its own Deck.
          if (gen !== startGen) return undone.operation;
          if (gone) follow(current);
          else if (current.id !== own) await makeCurrent(own, ORIGIN);
        } catch (error) {
          if (gen === startGen) fail(error);
          return undone.operation;
        }
      }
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
      const gen = startGen;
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
      ahead = null;
      // A Deck the step brings back is the current one again.
      const current = await core.getCurrentDeck().catch(() => null);
      if (gen !== startGen) return;
      if (current && current.id !== (get().deckId ?? get().deck?.id)) follow(current);
      await load();
    },

    async confirmLastAnswer() {
      const lastAnswer = get().lastAnswer;
      const lastNotice = get().lastNotice;
      // An entry whose step is not recorded yet is checked by the queue or action now running.
      const checkAnswer = !!lastAnswer && lastAnswer.step !== null;
      const checkNotice = !!lastNotice && lastNotice.step !== null;
      if (!checkAnswer && !checkNotice) return;
      let status: UndoStatus;
      try {
        status = await core.getUndoStatus();
      } catch {
        return;
      }
      const next: Partial<SessionState> = {};
      if (checkAnswer && get().lastAnswer === lastAnswer) next.lastAnswer = stillLastStep(lastAnswer, status);
      if (checkNotice && get().lastNotice === lastNotice) next.lastNotice = stillLastStep(lastNotice, status);
      if ("lastAnswer" in next || "lastNotice" in next) set(next);
    },

    async setFlag(flag) {
      const ids = currentIds();
      if (!ids) return;
      const next = get().flag === flag ? 0 : flag;
      await core.setFlag({ cardIds: [ids.cardId], flag: next }, ORIGIN);
      set({ flag: next });
      await recordNotice(next ? tstudy("flagged", { flag: tr(FLAG_KEYS[next]) }) : tstudy("flagCleared"));
    },

    async toggleMark() {
      const ids = currentIds();
      if (!ids) return;
      const marked = get().marked;
      const request = { noteIds: [ids.noteId], tags: "marked" };
      if (marked) await core.removeNoteTags(request, ORIGIN);
      else await core.addNoteTags(request, ORIGIN);
      set({ marked: !marked });
      await recordNotice(marked ? tstudy("unmarked") : tstudy("marked"));
    },

    bury: (scope) => buryOrSuspend(scope, BuryOrSuspendCardsRequest_Mode.BURY_USER),
    suspend: (scope) => buryOrSuspend(scope, BuryOrSuspendCardsRequest_Mode.SUSPEND),

    forget: (restorePosition, resetCounts) =>
      changeQueue(
        (ids) =>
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
        () => tr("scheduling-forgot-cards", { cards: 1 }),
      ),

    setDueDate: (days) =>
      changeQueue(
        (ids) => core.setDueDate({ cardIds: [ids.cardId], days, configKey: { key: ConfigKey_String.SET_DUE_REVIEWER } }, ORIGIN),
        () => tr("scheduling-set-due-date-done", { cards: 1 }),
      ),

    deleteNote: () =>
      changeQueue(
        (ids) => core.removeNotes({ noteIds: [ids.noteId], cardIds: [] }, ORIGIN),
        (out) => tr("browsing-cards-deleted", { count: Math.max(1, out.count) }),
      ),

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
export function stillLastStep<T extends { step: number | null }>(last: T | null, status: Pick<UndoStatus, "undo" | "lastStep">): T | null {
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
