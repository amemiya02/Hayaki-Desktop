// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CardFrame, type CardFrameContent, type CardFrameHandle, type ForwardedKey } from "@/components/CardFrame";
import { LateSpinner, LoadError } from "@/components/ui";
import { handledByPage } from "@/lib/handled-keys";
import { useInjections, withInjections } from "@/lib/plugins/injection";
import { onCollectionChange } from "@/lib/anki/transport";
import { direction, firstLanguage, t } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { cardFrameVars, usePrefs } from "@/lib/prefs";
import { useResolvedAppearance } from "@/lib/useAppearance";
import { playTags, stopAudio } from "@/lib/study/audio";
import { useSession } from "@/lib/study/session";
import { useSync } from "@/lib/sync";

import { handleWindowChord } from "@/shell/WindowHost";

import { Finished } from "./Finished";
import { AnswerArea } from "./study/AnswerArea";
import { EditCurrentDialog, ForgetDialog, SetDueDialog, TimeboxDialog } from "./study/dialogs";
import { commandFor } from "./study/keys";
import { StudyStrip } from "./study/StudyStrip";
import { useAutoAdvance } from "./study/useAutoAdvance";
import { leaveStudy, useStudyCommands, type StudyDialog } from "./study/useStudyCommands";
import { RecordVoiceDialog } from "./study/VoiceRecorder";

export function StudyScreen({ deckId }: { deckId: bigint | null }) {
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
    return () => {
      stopAudio();
      // The Undo chip belongs to this visit to Study.
      useSession.getState().forgetLastAnswer();
    };
    // Starting a session once per Deck; a change of appearance re-renders the Card below.
  }, [deckId]);

  useEffect(() => {
    useSession.getState().setNightMode(night);
  }, [night]);

  // Nothing floats over the 88px answer band: Study notices stand 8px above it.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--toast-bottom", "96px");
    return () => {
      root.style.removeProperty("--toast-bottom");
    };
  }, []);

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
      preloadMath: r.hasMath || s.mathNext,
    }, injections);
  }, [s.rendered, s.phase, s.answerHtml, s.mathNext, night, theme, resolved, injections]);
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
  // Any change from outside Study, this window's or another's, may also have become the step Undo
  // reverts (a preference toggled in Settings is one), so the Undo chip is checked against the core.
  useEffect(
    () =>
      onCollectionChange(({ changes, origin }) => {
        if (origin === "study") return;
        if (changes.studyQueues) void useSession.getState().refresh();
        else if (changes.noteText || changes.note) void useSession.getState().redraw();
        void useSession.getState().confirmLastAnswer();
      }),
    [],
  );

  // A sync empties the undo queue without announcing a change; the chip is checked once it is over.
  useEffect(
    () =>
      useSync.subscribe((now, before) => {
        if (now.phase !== before.phase && now.phase !== "syncing") void useSession.getState().confirmLastAnswer();
      }),
    [],
  );

  const handleKey = useCallback(
    (e: ForwardedKey | KeyboardEvent): boolean => {
      if ("repeat" in e && e.repeat) return false;
      // Asked here, for keys come from the Card page too.
      if (document.querySelector("[role=menu], [role=dialog]")) return false;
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
      // Radix already used this key, such as Escape closing a dialog or menu (F5 still arrives here).
      if (handledByPage(e)) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (handleKey(e)) e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [handleKey]);

  const closeDialog = () => setDialog(null);
  const undo = useCallback(() => run({ id: "undo" }), [run]);

  if (s.phase === "finished") {
    return (
      <div className="flex h-full flex-col bg-canvas">
        <StudyStrip studying={false} onClose={leaveStudy} onUndo={s.error === null ? undo : undefined} />
        <main className="min-h-0 flex-1">
          {s.error === null ? (
            <Finished />
          ) : (
            <LoadError autoFocus error={s.error} onRetry={() => void s.retry()} onClose={leaveStudy} closeLabel={t("study.back")} />
          )}
        </main>
      </div>
    );
  }

  return (
    // Study hears its keys on the window, so after a dialog no button may keep the focus.
    <div data-focus-home className="flex h-full flex-col bg-canvas">
      <StudyStrip studying onClose={leaveStudy} run={run} menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} onUndo={undo} />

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
        {!content && (
          <div className="absolute inset-0 grid place-items-center">
            <LateSpinner className="size-5" />
          </div>
        )}
      </main>

      <AnswerArea onReveal={() => void reveal()} pressedKey={pressedKey} />

      {s.phase === "timebox" && s.timeboxNotice && (
        <TimeboxDialog notice={s.timeboxNotice} onContinue={() => void s.continueAfterTimebox()} onFinish={() => go({ name: "decks" })} />
      )}
      {dialog?.kind === "setDue" && <SetDueDialog onClose={closeDialog} onSubmit={(days) => s.setDueDate(days)} />}
      {dialog?.kind === "forget" && <ForgetDialog onClose={closeDialog} onSubmit={(restore, reset) => s.forget(restore, reset)} />}
      {dialog?.kind === "edit" && <EditCurrentDialog noteId={dialog.noteId} onClose={closeDialog} />}
      {dialog?.kind === "record" && <RecordVoiceDialog onClose={closeDialog} />}
    </div>
  );
}
