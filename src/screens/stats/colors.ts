// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * One colour per Card state, used by every graph in the same order:
 * new, learning, relearning, young, mature, then suspended and buried.
 * Anki's blue, red and green keep their new, learning and review meanings.
 */
import type { CardState } from "./data";

export const stateColor: Record<CardState, string> = {
  new: "var(--count-new)",
  learn: "var(--count-learn)",
  relearn: "var(--stat-relearn)",
  young: "var(--count-due)",
  mature: "var(--mature)",
  suspended: "color-mix(in oklab, var(--ink) 42%, var(--surface))",
  buried: "var(--buried)",
};

/** Cards due before today, in one bar beside the days to come. */
export const overdueColor = "color-mix(in oklab, var(--count-due) 65%, var(--surface))";

/** Reviews in filtered Decks, which are not a Card state. */
export const filteredColor = "var(--stat-filtered)";

export const answerColor = ["var(--answer-again)", "var(--answer-hard)", "var(--answer-good)", "var(--answer-easy)"];

/** A measure that is not a Card state (ease, difficulty, hours…). */
export const measureColor = "color-mix(in oklab, var(--accent) 78%, var(--surface))";

export const lineColor = "var(--ink)";

/** The Calendar's shades: no reviews, then the four of `dayShades`. */
export const heatColors = ["var(--surface-3)", ...[28, 50, 74, 100].map((strength) => `color-mix(in oklab, var(--accent) ${strength}%, var(--surface-3))`)];
