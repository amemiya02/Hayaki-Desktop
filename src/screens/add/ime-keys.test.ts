// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { actions, functionsOf, parse } from "../../../scripts/conventions-syntax";

const files = import.meta.glob<string>(["/src/lib/dom.ts", "/src/screens/add/Add*.tsx", "/src/screens/image-occlusion/*.tsx", "/src/components/editor/FieldsEditor.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const sources = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice("/src/".length), parse(path.slice("/src/".length), text)]));

/** The keys of the Add window are heard around its fields, where the check on text fields in lib/conventions.test.ts does not look. */
describe.each([
  ["screens/add/AddScreen.tsx", { key: "Escape", code: "Escape" }],
  ["screens/add/AddWindow.tsx", { key: "w", code: "KeyW", ctrlKey: true }],
  ["screens/image-occlusion/index.tsx", { key: "Escape", code: "Escape" }],
  ["screens/image-occlusion/MaskEditor.tsx", { key: "Escape", code: "Escape" }],
  ["components/editor/FieldsEditor.tsx", { key: "F3", code: "F3" }],
])("a key heard by %s", (file, key) => {
  const handlers = sources[file].nodes.flatMap((node) => {
    if (node.type === "CallExpression" && node.callee.property?.name === "addEventListener" && node.arguments[0].value === "keydown") return functionsOf(node.arguments[1]);
    return node.type === "JSXAttribute" && node.name.name === "onKeyDown" ? functionsOf(node.value) : [];
  });
  const plain = { keyCode: 0, isComposing: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...key };
  const done = (event: Partial<typeof plain>) => handlers.flatMap((handler) => [...actions(handler, { ...plain, ...event })]).length;

  it("does nothing when an input method has it, such as the Escape that drops a candidate", () => {
    expect(done({})).toBeGreaterThan(0);
    expect(done({ keyCode: 229, isComposing: true }), "Chromium, while the candidate is still open").toBe(0);
    expect(done({ keyCode: 229 }), "WKWebView, which has ended the composition by then").toBe(0);
  });
});
