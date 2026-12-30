// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { actions, functionsOf, parse } from "../../../scripts/conventions-syntax";

const files = import.meta.glob<string>(["/src/lib/dom.ts", "/src/screens/filtered/*Dialog.tsx"], { query: "?raw", import: "default", eager: true });
const sources = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice("/src/".length), parse(path.slice("/src/".length), text)]));

/**
 * These dialogs hear Enter on the element around their fields, where the check
 * on text fields in lib/conventions.test.ts does not look.
 */
describe.each(["screens/filtered/FilteredDeckDialog.tsx", "screens/filtered/CustomStudyDialog.tsx"])("Enter in a field of %s", (file) => {
  const handlers = sources[file].nodes
    .filter((node) => node.type === "JSXAttribute" && node.name.name === "onKeyDown" && node.parent!.name.name === "div")
    .flatMap((node) => functionsOf(node.value));
  const enter = { key: "Enter", code: "Enter", keyCode: 13, isComposing: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  /** How often the dialog is submitted. Only the running app knows which field has the caret, so it may be any. */
  const submits = (event: Partial<typeof enter>) =>
    handlers.flatMap((handler) => [...actions(handler, { ...enter, ...event })]).filter((action) => action.callee?.name === "setTimeout").length;

  it("submits when pressed alone or with Ctrl or Cmd", () => {
    expect([submits({}), submits({ ctrlKey: true }), submits({ metaKey: true }), submits({ key: "a", code: "KeyA" })]).toEqual([1, 1, 1, 0]);
  });

  it("only confirms the candidate when an IME has it", () => {
    expect([submits({ keyCode: 229, isComposing: true }), submits({ keyCode: 229 })]).toEqual([0, 0]);
  });
});
