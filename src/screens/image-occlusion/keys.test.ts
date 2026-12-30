// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

/** Drawing on a server starts no effects. They are kept, for the one that listens for keys to be started below. */
const effects = vi.hoisted(() => [] as (() => void)[]);
vi.mock("react", async (original) => ({ ...(await original<object>()), useEffect: (effect: () => void) => void effects.push(effect) }));

import { TooltipProvider } from "@/components/ui";

import { MaskEditor } from "./MaskEditor";

const none = () => undefined;
/** The selectors that find something on the page. */
let page: string[] = [];
const listeners: ((e: object) => void)[] = [];

beforeAll(() => {
  vi.stubGlobal("window", { addEventListener: (type: string, listener: (e: object) => void) => type === "keydown" && listeners.push(listener) });
  vi.stubGlobal("document", { querySelector: (list: string) => list.split(", ").find((selector) => page.includes(selector)) ?? null });
  const editor = createElement(MaskEditor, { imageUrl: "map.png", size: { width: 600, height: 400 }, value: [], onChange: none, canUndo: true, canRedo: true, onUndo: none, onRedo: none, active: true });
  renderToString(createElement(TooltipProvider, null, editor));
  for (const effect of effects) if (String(effect).includes('"keydown"')) effect();
});
afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  page = [];
});

/** Whether the mask editor did something for the key. */
function press(code: string): boolean {
  const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : ({ Space: " ", BracketLeft: "[", BracketRight: "]" }[code] ?? code);
  const event = { key, code, target: null, defaultPrevented: false, preventDefault: () => void (event.defaultPrevented = true), stopPropagation: none };
  for (const listener of listeners) listener(event);
  return event.defaultPrevented;
}

const KEYS = [..."SREPTCFLDGUA"].map((letter) => `Key${letter}`).concat("BracketLeft", "BracketRight", "Space");

it("chooses a tool, zooms and works on the masks on one key", () => {
  expect(KEYS.filter(press)).toEqual(KEYS);
});

it.each([
  ["a menu, such as the alignments", "[role=menu]"],
  ["a dialog or a pop-up, such as the colours", "[role=dialog]"],
  ["the list of a pop-up field", "[role=listbox][data-state=open]"],
])("leaves the keys to %s while it is open", (_, open) => {
  page = [open];
  expect(KEYS.filter(press)).toEqual([]);
});
