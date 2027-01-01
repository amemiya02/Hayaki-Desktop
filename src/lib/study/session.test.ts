// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { Rating, stillLastStep, type LastAnswer, type LastNotice } from "./session";

const good: LastAnswer = { rating: Rating.GOOD, interval: "3d", secs: 3 * 86_400, step: null };
const bury: LastNotice = { text: "1 card buried.", step: null };
const status = (lastStep: number, undo = "Answer Card") => ({ undo, lastStep });

describe("the Undo chip's answer", () => {
  it("records the undo step of its answer from the next queue", () => {
    expect(stillLastStep(good, status(41))).toEqual({ ...good, step: 41 });
    expect(stillLastStep(bury, status(41, "Bury"))).toEqual({ ...bury, step: 41 });
  });

  it("stays while that answer is still what Undo would revert", () => {
    const recorded = { ...good, step: 41 };
    expect(stillLastStep(recorded, status(41))).toBe(recorded);
    const notice = { ...bury, step: 41 };
    expect(stillLastStep(notice, status(41, "Bury"))).toBe(notice);
  });

  it("goes once any other step happened since", () => {
    // An edit here, or a preference changed in the Settings window.
    expect(stillLastStep({ ...good, step: 41 }, status(42, "Update Preferences"))).toBeNull();
    expect(stillLastStep({ ...bury, step: 41 }, status(42, "Answer Card"))).toBeNull();
    expect(stillLastStep(null, status(42))).toBeNull();
  });

  it("goes once the undo queue is empty, though the step counter did not move", () => {
    // A sync discards the undo queue without starting a step.
    expect(stillLastStep({ ...good, step: 41 }, status(41, ""))).toBeNull();
    expect(stillLastStep(good, status(41, ""))).toBeNull();
    expect(stillLastStep({ ...bury, step: 41 }, status(41, ""))).toBeNull();
  });
});
