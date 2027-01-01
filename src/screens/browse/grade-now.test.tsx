// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CardAnswer_Rating as Rating } from "@/lib/anki/proto/anki/scheduler_pb";

import { GradeNowButtons, moveRating } from "./GradeNow";

describe("Grade Now (B-10)", () => {
  it("renders four AnswerButtons in a row without intervals and focuses the default rating", () => {
    const html = renderToString(
      <GradeNowButtons active={2} busy={null} onFocus={() => {}} onKeyDown={() => {}} onGrade={() => {}} buttonRef={() => {}} />,
    );
    expect(html).toContain('role="group"');
    expect(html).toContain("grid-cols-4 gap-2");
    expect(html).toContain("--answer-again-fill");
    expect(html).toContain("--answer-hard-fill");
    expect(html).toContain("--answer-good-fill");
    expect(html).toContain("--answer-easy-fill");
    expect(html).toContain("data-autofocus");
    // Only the active button is in the tab order.
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(3);
  });

  it("shows a spinner in place of the chosen rating's digit while grading", () => {
    const html = renderToString(
      <GradeNowButtons active={2} busy={Rating.GOOD} onFocus={() => {}} onKeyDown={() => {}} onGrade={() => {}} buttonRef={() => {}} />,
    );
    expect(html).toContain("animate-spin");
    expect(html).toContain("[&amp;&gt;span:last-child]:invisible");
    expect(html).toContain('data-pressed=""');
  });

  it("moves across the four ratings with arrow, Home and End keys", () => {
    expect(moveRating(2, "ArrowRight")).toBe(3);
    expect(moveRating(3, "ArrowRight")).toBe(0);
    expect(moveRating(0, "ArrowLeft")).toBe(3);
    expect(moveRating(2, "ArrowLeft")).toBe(1);
    expect(moveRating(2, "Home")).toBe(0);
    expect(moveRating(2, "End")).toBe(3);
    expect(moveRating(2, "ArrowRight", true)).toBe(1);
    expect(moveRating(2, "ArrowLeft", true)).toBe(3);
    expect(moveRating(2, "Enter")).toBeNull();
  });
});
