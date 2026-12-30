// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { functionsOf, memberName, type Node, parse } from "../../scripts/conventions-syntax";

const files = import.meta.glob<string>(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/lib/anki/generated/**", "!/src/lib/anki/proto/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const sources = Object.entries(files).map(([path, text]) => parse(path.slice("/src/".length), text));

/** Listeners that act while a dialog is open, how many of them, and why they may. */
const HEARS_THROUGH_DIALOGS: Record<string, [listeners: number, why: string]> = {
  "components/editor/AudioRecorder.tsx": [1, "records into the field it sits beside"],
  "components/editor/FieldsEditor.tsx": [1, "moves the focus to the tags, which a dialog takes back"],
  "components/editor/ImageHandle.tsx": [1, "Escape puts the image's handle away"],
  "lib/pointer-drag.ts": [1, "Escape ends the drag under way"],
  "screens/image-occlusion/MaskEditor.tsx": [1, "only notices that Space was let go"],
  "shell/SecondaryWindow.tsx": [1, "Ctrl+W closes Settings"],
  "shell/accelerators-hook.ts": [1, "stops the web view's own shortcuts"],
};

/** The function a call is made to, by its last name: `querySelector` in `document.querySelector()`. */
const called = ({ callee }: Node): string => (callee.type === "MemberExpression" ? memberName(callee) : callee.name);

const calls = sources.flatMap(({ file, nodes }) => nodes.filter((node) => node.type === "CallExpression").map((call) => ({ file, call })));
const listeners = calls.filter(({ call }) => called(call) === "addEventListener" && /^key(?:down|up|press)$/.test(call.arguments[0].value));

const looksForDialog = (call: Node) =>
  /^(?:popupOpen|dialogCovered)$/.test(called(call)) || (called(call) === "querySelector" && String(call.arguments[0]?.value).includes("[role=dialog]"));

const isInside = (node: Node | undefined, fn: Node): boolean => !!node && (node === fn || isInside(node.parent, fn));

/** Whether a key handler looks for a dialog, itself or in a function it hands the event to. */
function checks(handler: Node): boolean {
  const own = calls.map(({ call }) => call).filter((call) => isInside(call, handler));
  const event = handler.params[0]?.name;
  return own.some(looksForDialog) || (!!event && own.some((call) => call.arguments[0]?.name === event && functionsOf(call.callee).some(checks)));
}

describe("a key heard by the whole window", () => {
  // That the check comes before everything the listener does is for the reader to see.
  it("does nothing while a dialog is open: it asks something, or another collection is on its way in", () => {
    const unchecked: Record<string, number> = {};
    for (const { file, call } of listeners) {
      const handlers = functionsOf(call.arguments[1]);
      if (!handlers.length || !handlers.every(checks)) unchecked[file] = (unchecked[file] ?? 0) + 1;
    }
    expect(unchecked).toEqual(Object.fromEntries(Object.entries(HEARS_THROUGH_DIALOGS).map(([file, [count]]) => [file, count])));
  });
});
