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

it("is the only place that says what counts as typing", () => {
  const sources = import.meta.glob<string>("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });
  const defines = Object.keys(sources).filter((path) => /\b(?:function|const) isTyping\b/.test(sources[path]));
  expect(defines, "Import isTyping from lib/dom.ts; it also knows the keys an IME has.").toEqual(["/src/lib/dom.ts"]);
});
