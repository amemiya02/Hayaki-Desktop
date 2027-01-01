// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The study strip (DESIGN.md › Study Strip): the one row of chrome left in
 * Focus. Leading, Close and the Deck path; centre, the labelled queue counts;
 * trailing, the Undo chip and the Card's controls. A 2 px line along the
 * bottom edge fills as the session goes. The strip moves the window, so on
 * macOS it sits under the traffic lights and leaves them room.
 */
import { FastForward, Flag, Star, Undo2, Volume2, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import { RATINGS } from "@/components/answer-button";
import { PathText } from "@/components/path-text";
import { cn, IconButton, Menu, MenuCheckItem, MenuContent, MenuTrigger, Tooltip } from "@/components/ui";
import { QueuedCards_Queue } from "@/lib/anki/proto/anki/scheduler_pb";
import { t, tr } from "@/lib/i18n";
import { tstudy } from "@/lib/strings/study";
import { useSession, type LastAnswer, type LastNotice } from "@/lib/study/session";
import { spokenInterval } from "@/lib/study/time-text";
import { SyncIndicator } from "@/shell/SyncIndicator";

import { AnswerTimer } from "./AnswerTimer";
import { STUDY_KEYS, type StudyCommand } from "./keys";
import { flagColors, flagNames, StudyMenu } from "./StudyMenu";

/** "New 8 · Learning 1 · Due 12": a number in its signal colour, the active queue's underlined. */
function QueueCounts() {
  const counts = useSession((s) => s.counts);
  const queue = useSession((s) => s.queued?.queue);
  if (!counts) return null;
  const items = [
    { label: t("decks.newCount"), value: counts.newCount, color: "text-new", active: queue === QueuedCards_Queue.NEW },
    { label: t("decks.learnCount"), value: counts.learningCount, color: "text-learn", active: queue === QueuedCards_Queue.LEARNING },
    { label: t("decks.dueCount"), value: counts.reviewCount, color: "text-due", active: queue === QueuedCards_Queue.REVIEW },
  ];
  return (
    <div className="flex items-center gap-2 whitespace-nowrap text-control text-ink-2">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && (
            <span className="text-ink-3" aria-hidden="true">
              ·
            </span>
          )}
          <span className={cn(item.value === 0 && "text-ink-3")}>
            {item.label}{" "}
            <span
              aria-current={item.active ? "true" : undefined}
              className={cn(
                "tabular",
                item.value > 0 ? cn("font-semibold", item.color) : "font-normal text-ink-3",
                item.active && "underline decoration-2 underline-offset-4",
              )}
            >
              {item.value}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}

/** "Answered Good, next in 3 days", without the interval when the buttons hide theirs. */
function chipLabel(last: LastAnswer, showIntervals: boolean): string {
  const rating = RATINGS[last.rating].label();
  return showIntervals && last.secs !== null && last.secs > 0
    ? tstudy("answeredNext", { rating, interval: spokenInterval(last.secs) })
    : tstudy("answered", { rating });
}

type ChipEntry = { kind: "answer"; value: LastAnswer } | { kind: "notice"; value: LastNotice };

/**
 * "↶ Good · 3d" after each Rating, or "↶ Card buried." after an undoable
 * Card or Note action. Clicking it undoes, as Ctrl+Z and U do. It fades in
 * over --dur and leaves over --dur-quick; under Reduce Motion app.css zeroes
 * the transitions, so it simply appears and goes.
 */
function UndoChip({ onUndo }: { onUndo: () => void }) {
  const lastAnswer = useSession((s) => s.lastAnswer);
  const lastNotice = useSession((s) => s.lastNotice);
  const showIntervals = useSession((s) => s.prefs.showIntervals);
  const current: ChipEntry | null = lastAnswer
    ? { kind: "answer", value: lastAnswer }
    : lastNotice
      ? { kind: "notice", value: lastNotice }
      : null;
  // The chip keeps its last words while it fades out, and keeps its width so nothing beside it moves.
  const kept = useRef<ChipEntry | null>(null);
  if (current) kept.current = current;
  const shown = kept.current;
  if (!shown) return null;
  const visible = current !== null;
  const label = shown.kind === "answer" ? chipLabel(shown.value, showIntervals) : shown.value.text;
  const tooltip = shown.kind === "answer" ? t("study.undo") : shown.value.text;

  return (
    <>
      <Tooltip content={tooltip} keys="Ctrl+Z">
        <button
          type="button"
          aria-label={label}
          aria-hidden={!visible}
          inert={!visible}
          tabIndex={visible ? undefined : -1}
          onClick={onUndo}
          className={cn(
            "inline-flex h-6 max-w-[220px] max-[999px]:max-w-[160px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-bg px-2.5 text-caption text-ink-2",
            "transition-[opacity,background-color] hover:bg-hover active:bg-press active:duration-0",
            visible ? "opacity-100 duration-[var(--dur)] ease-out" : "pointer-events-none opacity-0 duration-[var(--dur-quick)] ease-standard",
          )}
        >
          <Undo2 className="size-3.5 shrink-0 text-ink-2 rtl:-scale-x-100" aria-hidden="true" />
          {shown.kind === "answer" ? (
            <>
              <span className={cn("font-semibold", RATINGS[shown.value.rating].text)}>{RATINGS[shown.value.rating].label()}</span>
              {showIntervals && shown.value.interval && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular">{shown.value.interval}</span>
                </>
              )}
            </>
          ) : (
            <span className="min-w-0 truncate font-medium text-ink">{shown.value.text}</span>
          )}
        </button>
      </Tooltip>
      {/* Screen readers hear each Rating or action once, as it lands. */}
      <span className="sr-only" aria-live="polite">
        {visible ? label : ""}
      </span>
    </>
  );
}

/** Shown while auto advance runs, so a Card moving on by itself never surprises. */
function AutoAdvanceBadge({ onTurnOff }: { onTurnOff: () => void }) {
  const on = useSession((s) => s.autoAdvance);
  const seen = useRef(false);
  if (on) seen.current = true;
  return (
    <>
      {seen.current && (
        <div
          inert={!on}
          aria-hidden={!on}
          className={cn(
            "-m-[3px] grid transition-[grid-template-columns,opacity,margin]",
            on
              ? "grid-cols-[1fr] opacity-100 duration-[var(--dur)] ease-out starting:grid-cols-[0fr] starting:opacity-0"
              : "-me-[7px] grid-cols-[0fr] opacity-0 duration-[var(--dur-quick)] ease-standard",
          )}
        >
          <div className="overflow-hidden p-[3px]">
            <Tooltip content={tstudy("autoAdvanceOn")} keys={STUDY_KEYS.toggleAutoAdvance}>
              <button
                type="button"
                aria-pressed
                tabIndex={on ? undefined : -1}
                onClick={onTurnOff}
                className="inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-bg px-2.5 text-caption font-medium text-ink-2 transition-colors duration-[var(--dur-fast)] ease-standard hover:bg-hover hover:text-ink active:bg-press active:duration-0"
              >
                <FastForward className="size-3.5 shrink-0" aria-hidden="true" />
                {tr("actions-auto-advance")}
              </button>
            </Tooltip>
          </div>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {seen.current ? (on ? tr("actions-auto-advance-activated") : tr("actions-auto-advance-deactivated")) : ""}
      </span>
    </>
  );
}

/** Flag Card: the seven flags, with Ctrl+1–7; the icon wears the Card's flag. */
function FlagButton({ run }: { run: (command: StudyCommand) => void }) {
  const flag = useSession((s) => s.flag);
  const names = flagNames();
  const label = flag ? `${tr("studying-flag-card")}: ${names[flag]}` : tr("studying-flag-card");
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton size="sm" label={label}>
          <Flag style={flag ? { color: flagColors[flag], fill: flagColors[flag] } : undefined} />
        </IconButton>
      </MenuTrigger>
      <MenuContent sideOffset={8}>
        {names.slice(1).map((name, i) => (
          <MenuCheckItem
            key={i}
            checked={flag === i + 1}
            choice
            icon={<Flag style={{ color: flagColors[i + 1], fill: flag === i + 1 ? flagColors[i + 1] : "none" }} />}
            shortcut={`Ctrl+${i + 1}`}
            onSelect={() => run({ id: "flag", flag: i + 1 })}
          >
            {name}
          </MenuCheckItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export interface StudyStripProps {
  /** Close (Esc). */
  onClose: () => void;
  /** The Card's controls and the queue; false on the Finished screen. */
  studying: boolean;
  run?: (command: StudyCommand) => void;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
  onUndo?: () => void;
}

export function StudyStrip({ onClose, studying, run, menuOpen = false, onMenuOpenChange, onUndo }: StudyStripProps) {
  const cardDeck = useSession((s) => s.queued?.context?.deckName);
  const sessionDeck = useSession((s) => s.deck?.name);
  const showRemaining = useSession((s) => s.prefs.showRemaining);
  const marked = useSession((s) => s.marked);
  const answered = useSession((s) => s.answered);
  const counts = useSession((s) => s.counts);
  const failed = useSession((s) => s.error !== null);

  // The Card's own Deck while one is shown (a subdeck when studying its parent), else the session's.
  const deckName = (studying ? cardDeck || sessionDeck : sessionDeck || cardDeck) ?? "";
  const remaining = counts ? counts.newCount + counts.learningCount + counts.reviewCount : 0;
  // Fills from the leading edge as Cards are answered; the Finished screen shows it full.
  const progress = !studying && !failed ? 1 : answered + remaining > 0 ? answered / (answered + remaining) : 0;
  const previousProgress = useRef(progress);
  const shrinking = progress < previousProgress.current;
  useEffect(() => {
    previousProgress.current = progress;
  }, [progress]);
  const command = (c: StudyCommand) => run?.(c);

  let trailing: ReactNode = null;
  if (studying) {
    trailing = (
      <>
        {onUndo && <UndoChip onUndo={onUndo} />}
        <AutoAdvanceBadge onTurnOff={() => command({ id: "toggleAutoAdvance" })} />
        <AnswerTimer />
        <SyncIndicator closedClassName="-ms-[7px]" />
        {/* Never dimmed between Cards: the commands wait for a Card themselves, and nothing flickers. */}
        <FlagButton run={command} />
        <IconButton
          size="sm"
          label={tr("studying-mark-note")}
          keys="*"
          aria-pressed={marked}
          onClick={() => command({ id: "mark" })}
        >
          <Star className={cn(marked && "fill-marked text-marked")} />
        </IconButton>
        <IconButton size="sm" label={tr("actions-replay-audio")} keys="R" onClick={() => command({ id: "replay" })}>
          <Volume2 />
        </IconButton>
        {run && onMenuOpenChange && <StudyMenu open={menuOpen} onOpenChange={onMenuOpenChange} run={run} />}
      </>
    );
  } else {
    trailing = (
      <>
        {onUndo && <UndoChip onUndo={onUndo} />}
        <SyncIndicator closedClassName="-ms-[7px]" />
      </>
    );
  }

  return (
    <header
      data-tauri-drag-region="deep"
      className={cn(
        // The counts stand over the Card's middle, and give way only when what trails needs the room.
        "relative grid h-11 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-3 border-b border-line bg-surface-2 px-2",
        "[:root[data-platform=mac]:not([data-fullscreen])_&]:h-[52px]",
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5 ps-[var(--traffic-inset)]">
        <IconButton size="sm" label={t("study.back")} keys="Esc" onClick={onClose}>
          <X />
        </IconButton>
        <PathText name={deckName} className="text-control text-ink-2" />
      </div>
      <div className="justify-self-center">{studying && showRemaining && <QueueCounts />}</div>
      <div className="flex items-center justify-end gap-1">{trailing}</div>
      <div className="absolute inset-x-0 -bottom-px h-[2px] bg-line" aria-hidden="true">
        <div
          className={cn(
            "h-full w-full origin-left bg-ink-3 transition-transform rtl:origin-right",
            shrinking ? "duration-[var(--dur-quick)] ease-standard" : "duration-[var(--dur)] ease-out",
          )}
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>
    </header>
  );
}
