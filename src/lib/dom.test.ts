// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it } from "vitest";

import { isComposing } from "./dom";

it("tells the Enter that confirms a candidate from the one that submits", () => {
  const submits = (event: { key: string; keyCode: number; isComposing: boolean }) => event.key === "Enter" && !isComposing(event);
  expect(submits({ key: "Enter", keyCode: 229, isComposing: true }), "Chromium, while the candidate is still open").toBe(false);
  expect(submits({ key: "Enter", keyCode: 13, isComposing: true })).toBe(false);
  expect(submits({ key: "Enter", keyCode: 229, isComposing: false }), "WKWebView, which has ended the composition by then").toBe(false);
  expect(submits({ key: "Enter", keyCode: 13, isComposing: false }), "a plain Enter").toBe(true);
});
