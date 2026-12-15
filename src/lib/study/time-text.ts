// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * How the reviewer words time: the interval a Rating gave a Card, read out by
 * the Undo chip in Anki's words ("3 days"), and the spans and clock times
 * the Finished screen shows ("2 h 10 min", "04:00").
 */
import { FluentNumber } from "@fluent/bundle";

import type { SchedulingState, SchedulingState_Normal } from "../anki/proto/anki/scheduler_pb";
import { tr } from "../i18n";
import { tstudy } from "../strings/study";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;
const MONTH = YEAR / 12;

function normalSecs(state: SchedulingState_Normal | undefined): number | null {
  switch (state?.kind.case) {
    case "learning":
      return state.kind.value.scheduledSecs;
    case "review":
      return state.kind.value.scheduledDays * DAY;
    case "relearning":
      return state.kind.value.learning?.scheduledSecs ?? null;
    default:
      return null;
  }
}

/** Seconds until a Card in `state` is shown again; null when the state names no delay. */
export function intervalSecs(state: SchedulingState | undefined): number | null {
  const kind = state?.kind;
  if (kind?.case === "normal") return normalSecs(kind.value);
  if (kind?.case === "filtered") {
    const filtered = kind.value.kind;
    if (filtered.case === "preview") return filtered.value.scheduledSecs;
    if (filtered.case === "rescheduling") return normalSecs(filtered.value.originalState);
  }
  return null;
}

export type SpanUnit = "seconds" | "minutes" | "hours" | "days" | "months" | "years";

/**
 * Anki's `natural_span`, rounded as its answer buttons round: seconds,
 * minutes and days whole, hours, months and years to one decimal.
 */
export function naturalSpan(secs: number): { unit: SpanUnit; amount: number } {
  const abs = Math.abs(secs);
  const [unit, size]: [SpanUnit, number] =
    abs < MINUTE ? ["seconds", 1]
    : abs < HOUR ? ["minutes", MINUTE]
    : abs < DAY ? ["hours", HOUR]
    : abs < MONTH ? ["days", DAY]
    : abs < YEAR ? ["months", MONTH]
    : ["years", YEAR];
  const value = secs / size;
  const whole = unit === "seconds" || unit === "minutes" || unit === "days";
  return { unit, amount: whole ? Math.round(value) : Math.round(value * 10) / 10 };
}

/** "3 days", "10 minutes": Anki's long words for the interval on an answer button. */
export function spokenInterval(secs: number): string {
  const { unit, amount } = naturalSpan(secs);
  return tr(`scheduling-time-span-${unit}`, { amount: new FluentNumber(amount, { maximumFractionDigits: 1 }) });
}

export type Span = { hours: number; minutes: number } | { seconds: number };

/**
 * Whole hours and minutes, rounded to the nearest minute and never under one.
 * With `seconds`, a span shorter than a minute stays in seconds.
 */
export function splitSpan(secs: number, seconds = false): Span {
  if (seconds && secs < 59.5) return { seconds: Math.max(1, Math.round(secs)) };
  const total = Math.max(1, Math.round(secs / MINUTE));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** "2 h 10 min", "3 h", "12 min", "40 s". */
export function spanText(span: Span): string {
  if ("seconds" in span) return tstudy("seconds", { s: span.seconds });
  if (span.hours && span.minutes) return tstudy("hoursMinutes", { h: span.hours, m: span.minutes });
  if (span.hours) return tstudy("hours", { h: span.hours });
  return tstudy("minutes", { m: span.minutes });
}

/** The hour a new day starts, as Anki's preferences set it: "04:00". */
export function rolloverTime(hour: number): string {
  const h = Math.min(23, Math.max(0, Math.floor(hour)));
  return `${String(h).padStart(2, "0")}:00`;
}
