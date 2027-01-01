// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The answer area (DESIGN.md › Answer Area). Its 56 px band is held from the
 * first question, so the Card never moves when the answer shows (the Still
 * Card Rule). Show Answer is a quiet neutral bar with its key; the four
 * answer buttons stand on their Rating's fill, and hover and press add
 * `--answer-hover` and `--answer-press` of its signal (sRGB). The contrast
 * check measures the label on all three.
 */
import { Keys } from "@/components/keys";
import { cn } from "@/components/ui";
import { tr } from "@/lib/i18n";
import { Rating, useSession } from "@/lib/study/session";

import { RATINGS } from "./ratings";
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
            {RATINGS.map((a, i) => {
              const interval = showIntervals ? intervals[i] ?? "" : "";
              return (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => void answerCard(a.rating)}
                  aria-label={interval ? `${a.label()}, ${interval}` : a.label()}
                  aria-keyshortcuts={a.key}
                  data-pressed={pressedKey === a.key ? "" : undefined}
                  style={{ ["--tone" as string]: a.tone, ["--fill" as string]: a.fill }}
                  className={cn(
                    "group/answer relative flex h-full flex-col items-center justify-center rounded-[10px]",
                    "bg-(--fill)",
                    "transition-colors duration-[80ms] ease-out",
                    "hover:bg-[color-mix(in_srgb,var(--tone)_var(--answer-hover),var(--fill))]",
                    "active:bg-[color-mix(in_srgb,var(--tone)_var(--answer-press),var(--fill))]",
                    "data-[pressed]:bg-[color-mix(in_srgb,var(--tone)_var(--answer-press),var(--fill))]",
                    a.rating === Rating.GOOD && "shadow-[inset_0_0_0_1.5px_var(--tone)]",
                  )}
                >
                  {interval && <span className="tabular text-caption font-medium text-ink-2">{interval}</span>}
                  <span className={cn("text-title font-semibold", a.text)}>{a.label()}</span>
                  <span className="pointer-events-none absolute end-2.5 top-1.5 text-micro font-medium text-ink-3 group-hover/answer:text-ink-2 group-active/answer:text-ink-2 group-data-[pressed]/answer:text-ink-2" aria-hidden="true">
                    {a.key}
                  </span>
                </button>
              );
            })}
          </div>
        ) : !hasCard ? null : (
          <button
            type="button"
            // Between Cards the bar stays as it is instead of dimming, so nothing flickers.
            aria-disabled={phase !== "question"}
            onClick={() => {
              if (phase === "question") onReveal();
            }}
            className="flex h-11 w-full items-center justify-center gap-2.5 rounded-[10px] border border-line bg-surface-2 text-title font-medium text-ink transition-colors duration-[80ms] ease-out hover:bg-selected-idle active:bg-selected"
          >
            {tr("studying-show-answer")}
            <Keys keys="Space" />
          </button>
        )}
      </div>
    </footer>
  );
}
