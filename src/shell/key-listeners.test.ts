// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { children, functionsOf, memberName, type Node, parse, type Source } from "../../scripts/conventions-syntax";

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

const looksForDialog = (call: Node) =>
  /^(?:popupOpen|dialogCovered)$/.test(called(call)) || (called(call) === "querySelector" && String(call.arguments[0]?.value).includes("[role=dialog]"));

const inside = (node: Node): Node[] => [node, ...children(node).flatMap(inside)];

/** Questions about the event, which change nothing. */
const asks = (call: Node) => /^(?:handledByPage|isTyping|isComposing)$/.test(called(call));

/**
 * Whether a key handler looks for a dialog. It may leave that to functions it hands the event to,
 * but their look covers only what they do themselves. So the handler then does nothing else, apart
 * from stopping a key that one of them used: `if (handle(e)) e.preventDefault()`.
 */
function checks(handler: Node): boolean {
  const own = inside(handler);
  const calls = own.filter(({ type }) => type === "CallExpression");
  if (calls.some(looksForDialog)) return true;

  const event = handler.params[0]?.name;
  const handsOn = calls.filter((call) => {
    const to = event && call.arguments[0]?.name === event ? functionsOf(call.callee) : [];
    return to.length > 0 && to.every(checks);
  });
  const whenUsed = own.filter(({ type, test }) => type === "IfStatement" && handsOn.includes(test)).flatMap(({ consequent }) => inside(consequent));
  const stops = (call: Node) => call.callee.object?.name === event && whenUsed.includes(call);
  const acts = own.filter(({ type }) => /^(?:New|Assignment|Update)Expression$/.test(type));
  return handsOn.length > 0 && !acts.length && calls.every((call) => handsOn.includes(call) || asks(call) || stops(call));
}

/** How many of the key listeners in a file act without a look for a dialog. */
const unchecked = ({ nodes }: Source): number =>
  nodes
    .filter((node) => node.type === "CallExpression" && called(node) === "addEventListener" && /^key(?:down|up|press)$/.test(node.arguments[0].value))
    .map((listener) => functionsOf(listener.arguments[1]))
    .filter((handlers) => !handlers.length || !handlers.every(checks)).length;

describe("a key heard by the whole window", () => {
  // That the check comes before everything the listener does is for the reader to see.
  it("does nothing while a dialog is open: it asks something, or another collection is on its way in", () => {
    const found = sources.map((source) => [source.file, unchecked(source)] as const).filter(([, count]) => count);
    expect(Object.fromEntries(found)).toEqual(Object.fromEntries(Object.entries(HEARS_THROUGH_DIALOGS).map(([file, [count]]) => [file, count])));
  });

  it.each([
    ["looks itself", 0, "if (popupOpen()) return; run();"],
    ["does not look", 1, "run();"],
    ["leaves all of it to a function that looks", 0, "if (handledByPage(e)) return; if (handleWindowChord(e, e.target)) { e.preventDefault(); e.stopPropagation(); }"],
    ["acts beside a function that looks", 1, "if (handleWindowChord(e)) return; run();"],
    ["sets something beside a function that looks", 1, "if (!handleWindowChord(e)) held.current = e.key;"],
    ["stops a key that the function did not use", 1, "e.preventDefault(); handleWindowChord(e);"],
    ["leaves it to a function that acts beside one that looks, as Study would without its own look", 1, "if (handleKey(e)) e.preventDefault();"],
  ])("is told apart when the listener %s", (_, count, body) => {
    const snippet = `
      import { handleWindowChord } from "@/shell/WindowHost";
      const handleKey = useCallback((e) => { if (handleWindowChord(e)) return true; run(e); return true; }, []);
      window.addEventListener("keydown", (e) => { ${body} });`;
    expect(unchecked(parse("snippet.ts", snippet))).toBe(count);
  });
});
