// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Finished screen (DESIGN.md › Finished), under the study
 * strip in the Focus layout. It says that the Deck is done, when its next
 * Card comes, and what this session did, then keeps the loop going: Return
 * continues with this Deck when its next learning Card has come due, or with
 * the next Deck that has Cards, or goes back to Decks when none has. Custom
 * Study (C), Unbury (U) and Options (O) work as on Anki's overview; Esc returns
 * to Decks.
 */
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button, Kbd, LateSpinner, onAccentKbd } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { CongratsInfoResponse } from "@/lib/anki/proto/anki/scheduler_pb";
import { displayChord } from "@/lib/chord";
import { isTyping } from "@/lib/dom";
import { localizedNumber, t, tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { keys, leafName, queryClient, refreshCounts, totals, useDeckTree } from "@/lib/queries";
import { td } from "@/lib/strings/decks";
import { tstudy } from "@/lib/strings/study";
import { deckToContinue } from "@/lib/study/next-deck";
import { useSession } from "@/lib/study/session";
import { rolloverTime, spanText, splitSpan } from "@/lib/study/time-text";
import { DeckPhrase } from "@/screens/decks/DeckPhrase";
import { hasBuried, useUnbury } from "@/screens/decks/unbury";
import { openCustomStudy, openFilteredDeck } from "@/screens/filtered";

import { continueStudy, leaveStudy } from "./study/useStudyCommands";

/** Return is ignored this long after the screen appears, so a key pressed to answer the last Card does not start the next Deck. */
const RETURN_ARM_MS = 500;

/** Anki's congrats page treats a learning Card due a day or more away as none today. */
const NO_LEARNING_TODAY = 86_400;

const ellipsis = (key: string) => tr("actions-with-ellipsis", { action: tr(key) });

/** "Next Card in 2 h 10 min", or when the next day, and with it new Cards, begins. */
function whenLine(info: CongratsInfoResponse, waitedSecs: number, rolloverHour: number): string {
  if (info.secsUntilNextLearn < NO_LEARNING_TODAY) {
    const secs = Math.max(60, info.secsUntilNextLearn - waitedSecs);
    return tstudy("nextCardIn", { time: spanText(splitSpan(secs)) });
  }
  const time = rolloverTime(rolloverHour);
  return info.newRemaining ? tstudy("newCardsTomorrow", { time }) : tstudy("newDayAt", { time });
}

/** A plain button with its key at the trailing edge. */
function PlainAction({ label, shortcut, onClick }: { label: string; shortcut: string; onClick: () => void }) {
  return (
    <Button variant="ghost" onClick={onClick} aria-keyshortcuts={shortcut.toLowerCase()} className="text-ink hover:bg-selected-idle hover:text-ink active:bg-selected">
      {label}
      <span className="text-micro font-medium text-ink-3" aria-hidden="true">
        {shortcut}
      </span>
    </Button>
  );
}

export function Finished() {
  const deck = useSession((s) => s.deck);
  const answered = useSession((s) => s.answered);
  const studiedMs = useSession((s) => s.studiedMs);

  // Read afresh for this Deck: the cached answers belong to whatever was finished last.
  const congrats = useQuery({
    queryKey: ["congrats", "finished", deck ? String(deck.id) : "current"],
    queryFn: () => core.congratsInfo(),
    staleTime: 0,
    gcTime: 0,
  });
  const info = congrats.data;
  const { data: prefs } = useQuery({ queryKey: ["preferences"], queryFn: () => core.getPreferences() });
  const { data: tree } = useDeckTree();

  // While studying, the Deck tree waits until Study is left (queries.ts); the next Deck is chosen from fresh counts.
  const [treeFresh, setTreeFresh] = useState(false);
  useEffect(() => {
    let live = true;
    void queryClient.refetchQueries({ queryKey: keys.deckTree, exact: true }).finally(() => {
      if (live) setTreeFresh(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const ready = congrats.isFetched && treeFresh;
  const shownAt = useRef(0);
  useEffect(() => {
    if (ready) shownAt.current = performance.now();
  }, [ready]);

  // "Next Card in …" counts down while the screen stays open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const unbury = useUnbury(deck?.id, info, () => useSession.getState().reload());
  const buried = hasBuried(info);
  const filtered = !!info?.isFilteredDeck;
  const untilLearning = info?.secsUntilNextLearn ?? NO_LEARNING_TODAY;
  const waited = info ? Math.max(0, now - congrats.dataUpdatedAt) / 1000 : 0;
  const next = deckToContinue(tree, deck?.id, untilLearning, waited);
  const again = !!next && next.id === deck?.id;
  const caughtUp = !!tree && !next && totals(tree).total === 0;

  // The Card waited for is due: count again, and each minute after that until it is counted.
  const waitOver = !again && waited >= untilLearning;
  useEffect(() => {
    if (waitOver) refreshCounts(false);
  }, [waitOver]);

  const primary = () => {
    if (again) void useSession.getState().reload();
    else if (next) continueStudy(next.id);
    else leaveStudy();
  };
  const customStudy = () => {
    if (deck && !filtered) openCustomStudy(deck.id);
  };
  const options = () => {
    if (!deck) return;
    if (filtered) openFilteredDeck({ deckId: deck.id });
    else useNav.getState().go({ name: "deck-options", deckId: deck.id });
  };

  // The keys read the latest state through a ref, so the listener is added once.
  const actions = useRef({ ready, primary, customStudy, options, unbury: unbury.request, buried });
  actions.current = { ready, primary, customStudy, options, unbury: unbury.request, buried };

  useEffect(() => {
    // Capture phase: these keys mean something else to the reviewer (U is its Undo), and Finished speaks first.
    const listener = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e.target, e) || document.querySelector("[role=dialog], [role=menu]")) return;
      const act = actions.current;
      if (!act.ready) return;
      let handled = true;
      switch (e.key) {
        case "Enter": {
          // A focused control takes Return itself, also when the menu bar sends the key.
          const control = e.target instanceof Element ? e.target.closest<HTMLElement>("button, a[href]") : null;
          if (control) control.click();
          else if (performance.now() - shownAt.current >= RETURN_ARM_MS) act.primary();
          break;
        }
        case "c":
          act.customStudy();
          break;
        case "o":
          act.options();
          break;
        case "u":
          // With nothing buried, U stays the reviewer's Undo.
          if (act.buried) act.unbury();
          else handled = false;
          break;
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  if (!ready) {
    return (
      <div className="grid h-full place-items-center">
        <LateSpinner className="size-5" />
      </div>
    );
  }

  const name = deck ? leafName(deck.name) : "";
  const done = caughtUp ? tstudy("caughtUp") : name ? tstudy("doneToday", { deck: name }) : tr("scheduling-congratulations-finished");
  const headline = again ? td(next.count === 1 ? "cardsLeftOne" : "cardsLeft", { count: localizedNumber(next.count) }) : done;
  const when = info && !again ? whenLine(info, waited, prefs?.scheduling?.rollover ?? 4) : null;
  const session =
    answered > 0
      ? tstudy(answered === 1 ? "studiedOne" : "studiedMany", { count: answered, time: spanText(splitSpan(studiedMs / 1000, true)) })
      : null;

  let primaryLabel: ReactNode = t("study.back");
  if (next) {
    primaryLabel = (
      <DeckPhrase text={tstudy("continueWith")} deck={next.name}>
        <span className="tabular"> · {localizedNumber(next.count)}</span>
      </DeckPhrase>
    );
  }

  return (
    <div className="grid h-full place-items-center overflow-y-auto px-8 py-10">
      <div className="flex w-full max-w-[420px] flex-col items-center text-center">
        <span className="grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-ink-2" aria-hidden="true">
          <Check className="size-5" strokeWidth={2} />
        </span>
        <h1 className="mt-4 text-headline font-semibold text-ink text-balance">{headline}</h1>
        {when && <p className="mt-2 text-body text-ink-2 text-pretty">{when}</p>}
        {info?.reviewRemaining && (
          <p className="mt-1.5 text-caption text-ink-2 text-pretty">{tr("scheduling-today-review-limit-reached")}</p>
        )}
        {session && <p className="tabular mt-1.5 text-caption text-ink-2">{session}</p>}

        <div className="mt-7 flex w-full flex-col items-stretch gap-2">
          <Button variant="primary" size="lg" className="w-full" onClick={primary} title={next?.fullName} aria-keyshortcuts="Enter">
            {primaryLabel}
            <span aria-hidden="true">
              <Kbd className={onAccentKbd}>{displayChord("Enter")}</Kbd>
            </span>
          </Button>
          <div className="flex flex-wrap justify-center gap-1">
            {deck && !filtered && <PlainAction label={ellipsis("actions-custom-study")} shortcut="C" onClick={customStudy} />}
            {buried && <PlainAction label={tr("studying-unbury")} shortcut="U" onClick={unbury.request} />}
            {deck && <PlainAction label={ellipsis("actions-options")} shortcut="O" onClick={options} />}
          </div>
        </div>
      </div>
      {unbury.dialog}
    </div>
  );
}
