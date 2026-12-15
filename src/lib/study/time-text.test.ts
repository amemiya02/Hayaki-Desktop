// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";

import { SchedulingStateSchema } from "../anki/proto/anki/scheduler_pb";
import { intervalSecs, naturalSpan, rolloverTime, spanText, splitSpan } from "./time-text";

describe("the interval a Rating gave", () => {
  it("reads learning steps in seconds and reviews in days", () => {
    const learning = create(SchedulingStateSchema, {
      kind: { case: "normal", value: { kind: { case: "learning", value: { scheduledSecs: 600 } } } },
    });
    const review = create(SchedulingStateSchema, {
      kind: { case: "normal", value: { kind: { case: "review", value: { scheduledDays: 3 } } } },
    });
    const relearning = create(SchedulingStateSchema, {
      kind: { case: "normal", value: { kind: { case: "relearning", value: { learning: { scheduledSecs: 60 } } } } },
    });
    expect(intervalSecs(learning)).toBe(600);
    expect(intervalSecs(review)).toBe(3 * 86_400);
    expect(intervalSecs(relearning)).toBe(60);
  });

  it("reads filtered Decks' preview and rescheduling states", () => {
    const preview = create(SchedulingStateSchema, {
      kind: { case: "filtered", value: { kind: { case: "preview", value: { scheduledSecs: 300 } } } },
    });
    const rescheduling = create(SchedulingStateSchema, {
      kind: {
        case: "filtered",
        value: { kind: { case: "rescheduling", value: { originalState: { kind: { case: "review", value: { scheduledDays: 8 } } } } } },
      },
    });
    expect(intervalSecs(preview)).toBe(300);
    expect(intervalSecs(rescheduling)).toBe(8 * 86_400);
  });

  it("has none for a new Card or a missing state", () => {
    expect(intervalSecs(create(SchedulingStateSchema, { kind: { case: "normal", value: { kind: { case: "new", value: {} } } } }))).toBeNull();
    expect(intervalSecs(undefined)).toBeNull();
  });
});

describe("Anki's natural span", () => {
  it("picks the largest unit and rounds as the answer buttons do", () => {
    expect(naturalSpan(45)).toEqual({ unit: "seconds", amount: 45 });
    expect(naturalSpan(600)).toEqual({ unit: "minutes", amount: 10 });
    expect(naturalSpan(90 * 60)).toEqual({ unit: "hours", amount: 1.5 });
    expect(naturalSpan(3 * 86_400)).toEqual({ unit: "days", amount: 3 });
    expect(naturalSpan(45 * 86_400)).toEqual({ unit: "months", amount: 1.5 });
    expect(naturalSpan(2 * 365 * 86_400)).toEqual({ unit: "years", amount: 2 });
  });
});

describe("spans and clock times", () => {
  it("splits into hours and minutes, at least one minute", () => {
    expect(splitSpan(2 * 3600 + 10 * 60)).toEqual({ hours: 2, minutes: 10 });
    expect(splitSpan(20)).toEqual({ hours: 0, minutes: 1 });
    expect(splitSpan(59 * 60 + 40)).toEqual({ hours: 1, minutes: 0 });
  });

  it("keeps a short session in seconds when asked", () => {
    expect(splitSpan(40, true)).toEqual({ seconds: 40 });
    expect(splitSpan(0.2, true)).toEqual({ seconds: 1 });
    expect(splitSpan(12 * 60, true)).toEqual({ hours: 0, minutes: 12 });
  });

  it("words spans in the short form", () => {
    expect(spanText({ hours: 2, minutes: 10 })).toBe("2 h 10 min");
    expect(spanText({ hours: 3, minutes: 0 })).toBe("3 h");
    expect(spanText({ hours: 0, minutes: 12 })).toBe("12 min");
    expect(spanText({ seconds: 40 })).toBe("40 s");
  });

  it("shows the rollover hour on a 24-hour clock", () => {
    expect(rolloverTime(4)).toBe("04:00");
    expect(rolloverTime(23)).toBe("23:00");
    expect(rolloverTime(0)).toBe("00:00");
  });
});
