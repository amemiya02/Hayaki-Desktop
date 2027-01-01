// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Grade Now (`Browser.grade_now`): answer the selected Cards with one of the four buttons. */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { toast } from "sonner";

import { AnswerButton, RATINGS } from "@/components/answer-button";
import { Button, cn, Dialog, Spinner } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { CardAnswer_Rating } from "@/lib/anki/proto/anki/scheduler_pb";
import { dialogCovered } from "@/lib/dom";
import { direction, tr } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { errorText } from "./dialogs";

const DEFAULT_RATING = 2; // Good, matching Study's default rating.

/** Next rating index for arrow, Home and End keys in the Grade Now group. */
export function moveRating(current: number, key: string, rtl = false): number | null {
  const count = RATINGS.length;
  switch (key) {
    case "ArrowRight":
      return (current + (rtl ? count - 1 : 1)) % count;
    case "ArrowLeft":
      return (current + (rtl ? 1 : count - 1)) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function GradeNowButtons({
  active,
  busy,
  onFocus,
  onKeyDown,
  onGrade,
  buttonRef,
}: {
  active: number;
  busy: CardAnswer_Rating | null;
  onFocus: (index: number) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
  onGrade: (rating: CardAnswer_Rating) => void;
  buttonRef: (index: number, el: HTMLButtonElement | null) => void;
}) {
  return (
    <div role="group" aria-label={tr("actions-grade-now")} onKeyDown={onKeyDown} className="grid grid-cols-4 gap-2 py-1">
      {RATINGS.map((answer, i) => {
        const chosen = busy === answer.rating;
        return (
          <div key={answer.key} className="relative">
            <AnswerButton
              ref={(el) => buttonRef(i, el)}
              answer={answer}
              disabled={busy !== null}
              pressed={chosen}
              data-autofocus={i === DEFAULT_RATING ? "" : undefined}
              tabIndex={i === active ? 0 : -1}
              onFocus={() => onFocus(i)}
              onClick={() => onGrade(answer.rating)}
              title={tr("actions-shortcut-key", { val: answer.key })}
              className={cn(
                "w-full disabled:pointer-events-none",
                busy !== null && !chosen && "opacity-45",
                chosen && "[&>span:last-child]:invisible",
              )}
            />
            {chosen && <Spinner className={cn("pointer-events-none absolute end-2 top-1.5 size-3", answer.text)} />}
          </div>
        );
      })}
    </div>
  );
}

export function GradeNowDialog({ cardIds, onClose }: { cardIds: bigint[]; onClose: () => void }) {
  const [busy, setBusy] = useState<CardAnswer_Rating | null>(null);
  const [active, setActive] = useState(DEFAULT_RATING);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const grade = async (rating: CardAnswer_Rating) => {
    if (busy !== null) return;
    setBusy(rating);
    try {
      await core.gradeNow({ cardIds, rating });
      onClose();
    } catch (error) {
      toast.error(errorText(error));
      setBusy(null);
    }
  };

  // Anki answers with 1 to 4 here, as in the reviewer.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || dialogCovered()) return;
      const hit = RATINGS.find((g) => g.key === e.key);
      if (!hit) return;
      e.preventDefault();
      void grade(hit.rating);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });

  const onGroupKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (busy !== null) return;
    const next = moveRating(active, e.key, direction() === "rtl");
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    buttons.current[next]?.focus();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={tr("actions-grade-now")}
      description={tb(cardIds.length === 1 ? "gradeNowLeadOne" : "gradeNowLead", { count: cardIds.length })}
      width={440}
      footer={<Button onClick={onClose}>{tr("actions-cancel")}</Button>}
    >
      <GradeNowButtons
        active={active}
        busy={busy}
        onFocus={setActive}
        onKeyDown={onGroupKeyDown}
        onGrade={(rating) => void grade(rating)}
        buttonRef={(i, el) => {
          buttons.current[i] = el;
        }}
      />
    </Dialog>
  );
}
