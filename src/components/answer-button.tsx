// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * An answer button (DESIGN.md › Answer Area) and what it says: in Study, and
 * wherever else Cards are graded. It stands on its Rating's fill; hover and
 * press add `--answer-hover` and `--answer-press` of its signal (sRGB) and a
 * line of it. The contrast check measures the label on all three.
 */
import type { ComponentProps, CSSProperties } from "react";

import { CardAnswer_Rating as Rating } from "@/lib/anki/proto/anki/scheduler_pb";
import { tr } from "@/lib/i18n";

import { cn } from "./ui";

/** Each Rating's word, key and signal colour, in answer-button order (Again, Hard, Good, Easy). */
export const RATINGS = [
  { rating: Rating.AGAIN, key: "1", label: () => tr("studying-again"), text: "text-again", tone: "var(--answer-again)", fill: "var(--answer-again-fill)" },
  { rating: Rating.HARD, key: "2", label: () => tr("studying-hard"), text: "text-hard", tone: "var(--answer-hard)", fill: "var(--answer-hard-fill)" },
  { rating: Rating.GOOD, key: "3", label: () => tr("studying-good"), text: "text-good", tone: "var(--answer-good)", fill: "var(--answer-good-fill)" },
  { rating: Rating.EASY, key: "4", label: () => tr("studying-easy"), text: "text-easy", tone: "var(--answer-easy)", fill: "var(--answer-easy-fill)" },
] as const;

export function AnswerButton({
  answer,
  interval,
  pressed,
  className,
  ...props
}: Omit<ComponentProps<"button">, "children" | "style"> & {
  answer: (typeof RATINGS)[number];
  /** The next interval, over the label. */
  interval?: string;
  /** Its key is held down. */
  pressed?: boolean;
}) {
  const label = answer.label();
  return (
    <button
      type="button"
      aria-label={interval ? `${label}, ${interval}` : label}
      aria-keyshortcuts={answer.key}
      data-pressed={pressed ? "" : undefined}
      style={{ "--tone": answer.tone, "--fill": answer.fill } as CSSProperties}
      className={cn(
        "group/answer relative flex h-14 flex-col items-center justify-center rounded-[10px] bg-(--fill)",
        "transition-[background-color,box-shadow] duration-[var(--dur-fast)] ease-standard active:duration-0 data-pressed:duration-0",
        "hover:bg-[color-mix(in_srgb,var(--tone)_var(--answer-hover),var(--fill))]",
        "active:bg-[color-mix(in_srgb,var(--tone)_var(--answer-press),var(--fill))]",
        "data-pressed:bg-[color-mix(in_srgb,var(--tone)_var(--answer-press),var(--fill))]",
        answer.rating === Rating.GOOD
          ? "shadow-[inset_0_0_0_1.5px_var(--tone)]"
          : "shadow-[inset_0_0_0_1px_transparent] hover:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--tone)_40%,transparent)] " +
              "active:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--tone)_55%,transparent)] data-pressed:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--tone)_55%,transparent)]",
        className,
      )}
      {...props}
    >
      {interval && <span className="tabular text-caption font-medium text-ink-2">{interval}</span>}
      <span className={cn("text-title font-semibold", answer.text)}>{label}</span>
      <span
        aria-hidden
        className="pointer-events-none absolute end-2.5 top-1.5 text-micro font-medium text-ink-3 group-hover/answer:text-ink-2 group-active/answer:text-ink-2 group-data-pressed/answer:text-ink-2"
      >
        {answer.key}
      </span>
    </button>
  );
}
