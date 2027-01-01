// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The answer area (DESIGN.md › Answer Area). Its 56 px band is held from the
 * first question, so the Card never moves when the answer shows (the Still
 * Card Rule). Show Answer is a quiet neutral bar with its key.
 */
import { AnswerButton, RATINGS } from "@/components/answer-button";
import { Keys } from "@/components/keys";
import { tr } from "@/lib/i18n";
import { useSession } from "@/lib/study/session";

import { answerCard } from "./useStudyCommands";

export function AnswerArea({ onReveal, pressedKey }: { onReveal: () => void; pressedKey: string | null }) {
  const phase = useSession((s) => s.phase);
  const intervals = useSession((s) => s.intervals);
  const showIntervals = useSession((s) => s.prefs.showIntervals);
  const hasCard = useSession((s) => s.rendered !== null);

  return (
    <footer className="shrink-0 px-6 pb-5 pt-3">
      <div className="mx-auto flex h-14 max-w-[660px] items-center">
        {phase === "answer" ? (
          <div className="grid h-full w-full grid-cols-4 gap-2">
            {RATINGS.map((answer, i) => (
              <AnswerButton
                key={answer.key}
                answer={answer}
                interval={showIntervals ? intervals[i] : undefined}
                pressed={pressedKey === answer.key}
                onClick={() => void answerCard(answer.rating)}
              />
            ))}
          </div>
        ) : !hasCard ? null : (
          <button
            type="button"
            // Between Cards the bar stays as it is instead of dimming, so nothing flickers.
            aria-disabled={phase !== "question"}
            data-pressed={pressedKey === "Space" ? "" : undefined}
            onClick={() => {
              if (phase === "question") onReveal();
            }}
            className="flex h-full w-full items-center justify-center gap-2 rounded-[10px] border border-line bg-surface-2 text-title font-medium text-ink transition-[background-color,border-color] duration-[var(--dur-fast)] ease-standard hover:border-line-strong hover:bg-selected-idle active:bg-selected active:duration-0 data-pressed:bg-selected data-pressed:duration-0"
          >
            {tr("studying-show-answer")}
            <Keys keys="Space" />
          </button>
        )}
      </div>
    </footer>
  );
}
