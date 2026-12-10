// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { ArrowLeft, FastForward, Flag, Star, Undo2, Volume2 } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CardFrame, type CardFrameContent, type CardFrameHandle, type ForwardedKey } from "@/components/CardFrame";
import { useInjections, withInjections } from "@/lib/plugins/injection";
import { Button, cn, IconButton, Kbd, onAccentKbd, Tooltip } from "@/components/ui";
import { withChord } from "@/lib/chord";
import { QueuedCards_Queue } from "@/lib/anki/proto/anki/scheduler_pb";
import { onCollectionChange } from "@/lib/anki/transport";
import { direction, firstLanguage, t, tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { cardFrameVars, usePrefs } from "@/lib/prefs";
import { tstudy } from "@/lib/strings/study";
import { useResolvedAppearance } from "@/lib/useAppearance";
import { playTags, stopAudio } from "@/lib/study/audio";
import { Rating, useSession } from "@/lib/study/session";

import { SyncIndicator } from "@/shell/SyncIndicator";
import { handleWindowChord } from "@/shell/WindowHost";

import { Finished } from "./Finished";
import { AnswerTimer } from "./study/AnswerTimer";
import { EditCurrentDialog, ForgetDialog, SetDueDialog, TimeboxDialog } from "./study/dialogs";
import { commandFor, STUDY_KEYS } from "./study/keys";
import { flagColors, flagNames, StudyMenu } from "./study/StudyMenu";
import { useAutoAdvance } from "./study/useAutoAdvance";
import { answerCard, replayAudio, useStudyCommands, type StudyDialog } from "./study/useStudyCommands";
import { RecordVoiceDialog } from "./study/VoiceRecorder";

const answers = [
  { rating: Rating.AGAIN, key: "1", label: () => tr("studying-again"), color: "text-again", tint: "var(--again)", anchor: false },
  { rating: Rating.HARD, key: "2", label: () => tr("studying-hard"), color: "text-hard", tint: "var(--hard)", anchor: false },
  { rating: Rating.GOOD, key: "3", label: () => tr("studying-good"), color: "text-good", tint: "var(--good)", anchor: true },
  { rating: Rating.EASY, key: "4", label: () => tr("studying-easy"), color: "text-easy", tint: "var(--easy)", anchor: false },
];

function StudyCounts() {
  const counts = useSession((s) => s.counts);
  const queue = useSession((s) => s.queued?.queue);
  const items = [
    { value: counts.newCount, color: "text-new", tint: "var(--count-new)", active: queue === QueuedCards_Queue.NEW },
    { value: counts.learningCount, color: "text-learn", tint: "var(--count-learn)", active: queue === QueuedCards_Queue.LEARNING },
    { value: counts.reviewCount, color: "text-due", tint: "var(--count-due)", active: queue === QueuedCards_Queue.REVIEW },
  ];
  return (
    <div className="flex items-center gap-1" aria-label={t("study.remaining", { count: counts.newCount + counts.learningCount + counts.reviewCount })}>
      {items.map((item, i) => (
        <span
          key={i}
          className={cn(
            "relative tabular rounded-full px-2.5 py-0.5 text-control font-semibold transition-colors duration-[var(--dur-fast)]",
            item.value ? item.color : "font-normal text-ink-3",
          )}
        >
          {item.active && (
            <motion.span
              layoutId="study-active-queue"
              transition={{ type: "spring", stiffness: 560, damping: 40, mass: 0.7 }}
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{ background: `color-mix(in oklab, ${item.tint} var(--tint-pill), transparent)` }}
            />
          )}
          <span className="relative z-10">{item.value}</span>
        </span>
      ))}
    </div>
  );
}

/** Shown while auto advance runs, so a Card moving on by itself never surprises. */
function AutoAdvanceBadge({ onTurnOff }: { onTurnOff: () => void }) {
  const on = useSession((s) => s.autoAdvance);
  if (!on) return null;
  return (
    <Tooltip content={withChord(tstudy("autoAdvanceOn"), STUDY_KEYS.toggleAutoAdvance)}>
      <button
        type="button"
        aria-pressed
        onClick={onTurnOff}
        className="me-1 flex h-7 items-center gap-1 rounded-full bg-accent-soft px-2.5 text-caption font-medium text-accent-ink transition-colors duration-[var(--dur-fast)] hover:bg-[color-mix(in_oklab,var(--accent)_22%,transparent)]"
      >
        <FastForward className="size-3.5" aria-hidden />
        {tr("actions-auto-advance")}
      </button>
    </Tooltip>
  );
}

export function StudyScreen({ deckId }: { deckId: bigint | null }) {
  const back = useNav((s) => s.back);
  const go = useNav((s) => s.go);
  const theme = usePrefs((s) => s.theme);
  const resolved = useResolvedAppearance();
  const night = resolved !== "light";
  const frameRef = useRef<CardFrameHandle>(null);
  const [dialog, setDialog] = useState<StudyDialog | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const pressTimer = useRef<number | null>(null);

  const s = useSession();

  useEffect(() => {
    void useSession.getState().start(deckId, night);
    return () => stopAudio();
    // Starting a session once per Deck; a change of appearance re-renders the Card below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId]);

  useEffect(() => {
    useSession.getState().setNightMode(night);
  }, [night]);

  const injections = useInjections((st) => st.byPlugin);
  const baseContent = useMemo<CardFrameContent | null>(() => {
    const r = s.rendered;
    if (!r) return null;
    // The answer stays up while the next Card loads and behind the timebox notice.
    const answerSide = s.phase !== "question" && s.answerHtml !== null;
    return withInjections({
      html: answerSide ? s.answerHtml! : r.question,
      css: r.css,
      bodyClass: night ? r.bodyClass.includes("nightMode") ? r.bodyClass : `${r.bodyClass} nightMode night_mode` : r.bodyClass.replace(/\s*nightMode night_mode/, ""),
      side: answerSide ? "answer" : "question",
      frame: { dark: night, vars: cardFrameVars(theme, resolved), dir: direction(), lang: firstLanguage() },
    }, injections);
  }, [s.rendered, s.phase, s.answerHtml, night, theme, resolved, injections]);
  const content = useMemo<CardFrameContent | null>(
    () => (baseContent ? { ...baseContent, flag: s.flag, marked: s.marked } : null),
    [baseContent, s.flag, s.marked],
  );

  // Each side's sounds play as it appears when the preset allows; otherwise the
  // side still clears what was playing, as Anki's player does.
  const lastPlayed = useRef<string>("");
  useEffect(() => {
    const r = s.rendered;
    if (!r || (s.phase !== "question" && s.phase !== "answer")) return;
    const key = `${r.cardId}:${s.shownAt}:${s.phase}`;
    if (key === lastPlayed.current) return;
    lastPlayed.current = key;
    const tags = s.phase === "question" ? r.questionAv : r.answerAv;
    void playTags(s.config.autoplay ? tags : [], { interrupt: s.prefs.interruptAudio });
  }, [s.rendered, s.phase, s.shownAt, s.config.autoplay, s.prefs.interruptAudio]);

  const reveal = useCallback(async () => {
    const typed = useSession.getState().rendered?.typeAnswer ? await frameRef.current?.typedAnswer() : null;
    await useSession.getState().reveal(typed ?? null);
  }, []);

  const openMenu = useCallback(() => setMenuOpen(true), []);
  const { run, autoAdvance } = useStudyCommands({ reveal, openDialog: setDialog, openMenu });
  useAutoAdvance(autoAdvance);

  const playRef = useCallback((ref: string) => {
    const r = useSession.getState().rendered;
    if (!r) return;
    const [side, index] = ref.split(":");
    const tag = (side === "q" ? r.questionAv : r.answerAv)[Number(index)];
    if (tag) void playTags([tag], { interrupt: useSession.getState().prefs.interruptAudio });
  }, []);

  // Edits saved from Edit Current (or anywhere else) redraw the Card on the side it is on, as Anki does.
  useEffect(
    () =>
      onCollectionChange(({ changes, origin }) => {
        if (origin !== "study" && (changes.noteText || changes.note)) void useSession.getState().redraw();
      }),
    [],
  );

  const handleKey = useCallback(
    (e: ForwardedKey | KeyboardEvent): boolean => {
      if ("repeat" in e && e.repeat) return false;
      // Full screen, zoom and redo, which keys from the Card page would otherwise never reach.
      if (handleWindowChord(e, "target" in e ? e.target : null)) return true;
      const phase = useSession.getState().phase;
      const command = commandFor(e, phase);
      if (!command) return false;
      // The finished screen keeps only leaving and undo.
      if (phase === "finished" && command.id !== "leave" && command.id !== "undo") return false;
      if (command.id === "answer") {
        const key = String(command.ease);
        setPressedKey(key);
        if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
        pressTimer.current = window.setTimeout(() => setPressedKey(null), 90);
      }
      run(command);
      return true;
    },
    [run],
  );

  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      // Radix already used this key, such as Escape closing a dialog or menu.
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (document.querySelector("[role=menu], [role=dialog]")) return;
      if (handleKey(e)) e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [handleKey]);

  const closeDialog = () => setDialog(null);

  const remaining = s.counts.newCount + s.counts.learningCount + s.counts.reviewCount;
  // The line starts full and drains as Cards leave the session.
  const progress = s.answered + remaining > 0 ? remaining / (s.answered + remaining) : 0;
  const deckName = s.queued?.context?.deckName ?? "";
  const path = deckName.split("::");

  if (s.phase === "finished") {
    return <Finished onBack={back} error={s.error} />;
  }

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="relative flex h-11 shrink-0 items-center gap-2 px-3">
        <IconButton label={`${t("study.back")} (Esc)`} onClick={back}>
          <ArrowLeft />
        </IconButton>
        <div className="flex min-w-0 items-center gap-1.5 text-control" title={deckName}>
          {path.map((part, i) => (
            <span key={i} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <span className="text-ink-3">›</span>}
              <span className={cn("truncate", i === path.length - 1 ? "font-semibold text-ink" : "text-ink-2")}>{part}</span>
            </span>
          ))}
        </div>
        {s.prefs.showRemaining && (
          <div className="ms-3">
            <StudyCounts />
          </div>
        )}
        <div className="ms-auto flex items-center gap-0.5">
          <AutoAdvanceBadge onTurnOff={() => run({ id: "toggleAutoAdvance" })} />
          <AnswerTimer />
          <SyncIndicator closedClassName="-ms-0.5" />
          {s.marked && <Star className="me-1 size-4 fill-marked text-marked" aria-label={tr("studying-mark-note")} />}
          {s.flag > 0 && <Flag className="me-1 size-4" style={{ color: flagColors[s.flag], fill: flagColors[s.flag] }} aria-label={flagNames()[s.flag]} />}
          <IconButton label={`${tr("actions-replay-audio")} (R)`} onClick={replayAudio}>
            <Volume2 />
          </IconButton>
          <IconButton label={withChord(t("study.undo"), "Ctrl+Z")} disabled={!s.canUndo} onClick={() => void s.undo()}>
            <Undo2 />
          </IconButton>
          <StudyMenu open={menuOpen} onOpenChange={setMenuOpen} run={run} />
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[2.5px] overflow-hidden bg-[color-mix(in_oklab,var(--accent)_14%,transparent)]" aria-hidden="true">
          <div
            className="h-full w-full origin-left rtl:origin-right rounded-e-full bg-accent transition-transform duration-[var(--dur)] ease-out will-change-transform"
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
      </header>

      <main className="relative min-h-0 flex-1">
        <CardFrame
          ref={frameRef}
          content={content}
          title={t("study.cardContent")}
          className="absolute inset-0 h-full w-full border-0 bg-transparent"
          onCommand={(cmd) => {
            if (cmd === "ans") {
              if (useSession.getState().phase === "question") void reveal();
            } else if (cmd.startsWith("play:")) playRef(cmd.slice(5));
          }}
          onKey={(key) => handleKey(key)}
        />
      </main>

      <footer className="shrink-0 px-6 pb-5 pt-3">
        <div className="mx-auto flex h-[62px] max-w-[660px] items-stretch justify-center gap-2.5">
          {s.phase === "answer" ? (
            answers.map((a, i) => (
              <motion.button
                key={a.key}
                type="button"
                onClick={() => void answerCard(a.rating)}
                // Press sinks to 0.965 and settles back on a short spring; the answer itself is sent on click, never delayed.
                whileTap={{ scale: 0.965 }}
                animate={pressedKey === a.key ? { scale: 0.965 } : { scale: 1 }}
                transition={{ type: "spring", stiffness: 700, damping: 32, mass: 0.55 }}
                className={cn(
                  "group relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[12px] border shadow-card",
                  "transition-[background-color,border-color] duration-[var(--dur-fast)] ease-standard",
                  "hover:bg-[color-mix(in_oklab,var(--btn-tint)_12%,var(--surface))] hover:border-[color-mix(in_oklab,var(--btn-tint)_45%,var(--line))]",
                  a.anchor
                    ? "border-[color-mix(in_oklab,var(--good)_40%,var(--line))] bg-[color-mix(in_oklab,var(--good)_7%,var(--surface))]"
                    : "border-line bg-[color-mix(in_oklab,var(--btn-tint)_4%,var(--surface))]",
                  "animate-rise-quick",
                )}
                style={{ animationDelay: `${i * 15}ms`, ["--btn-tint" as string]: a.tint }}
              >
                <Kbd className="pointer-events-none absolute end-2 top-2 h-4 min-w-4 border-transparent bg-[color-mix(in_oklab,var(--ink)_6%,transparent)] px-1 text-[10px] text-ink-3 opacity-75 transition-opacity duration-[var(--dur-fast)] group-hover:opacity-100">
                  {a.key}
                </Kbd>
                {s.prefs.showIntervals && <span className="tabular text-caption font-medium text-ink-3">{s.intervals[i] ?? ""}</span>}
                <span className={cn("text-body font-semibold", a.color)}>{a.label()}</span>
              </motion.button>
            ))
          ) : (
            <Button
              variant="primary"
              size="lg"
              disabled={s.phase !== "question"}
              onClick={() => void reveal()}
              className="h-full w-full rounded-[12px] text-title"
            >
              {tr("studying-show-answer")}
              <Kbd className={onAccentKbd}>
                {tr("studying-space")}
              </Kbd>
            </Button>
          )}
        </div>
      </footer>

      {s.phase === "timebox" && s.timeboxNotice && (
        <TimeboxDialog notice={s.timeboxNotice} onContinue={() => void s.continueAfterTimebox()} onFinish={() => go({ name: "decks" })} />
      )}
      {dialog?.kind === "setDue" && <SetDueDialog onClose={closeDialog} onSubmit={(days) => s.setDueDate(days).then(() => doneToast("scheduling-set-due-date-done"))} />}
      {dialog?.kind === "forget" && (
        <ForgetDialog onClose={closeDialog} onSubmit={(restore, reset) => s.forget(restore, reset).then(() => doneToast("scheduling-forgot-cards"))} />
      )}
      {dialog?.kind === "edit" && <EditCurrentDialog noteId={dialog.noteId} onClose={closeDialog} />}
      {dialog?.kind === "record" && <RecordVoiceDialog onClose={closeDialog} />}
    </div>
  );
}

function doneToast(key: string): void {
  toast(tr(key, { cards: 1 }), { action: { label: tr("undo-undo"), onClick: () => void useSession.getState().undo() } });
}
