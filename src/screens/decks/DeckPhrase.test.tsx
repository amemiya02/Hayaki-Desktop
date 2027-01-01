// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";

const effects = vi.hoisted((): (() => void)[] => []);
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useRef: (first: unknown) => ({ current: first }),
  useLayoutEffect: (effect: () => void) => void effects.push(effect),
}));

import { DeckPhrase } from "./DeckPhrase";

/** Every letter is this wide, and the ellipsis a little wider. The name starts at 100. */
const [LETTER, ELLIPSIS, LEFT] = [8, 10, 100];

/** Where Chromium puts a letter that did not fit: where it would be if the name were whole. */
const chromium = (end: number) => end;
/** WebKit puts it at the cut, which is where the ellipsis starts. */
const webkit = (end: number, width: number) => Math.min(end, Math.floor((width - ELLIPSIS) / LETTER) * LETTER);

/**
 * Draws the words for a name that has `width` to itself, and gives what follows the name. `resize` gives it another
 * width. `engine` tells where a letter ends while the name has an ellipsis.
 */
function draw(deck: string, width: number, engine: (end: number, width: number) => number) {
  const observed: (() => void)[] = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly told: () => void) {}
    observe() {
      observed.push(this.told);
      this.told();
    }
    disconnect() {}
  });
  vi.stubGlobal("getComputedStyle", () => ({ font: "", fontWeight: "500", fontSize: "13px", fontFamily: "system-ui" }));
  const canvas = { font: "10px sans-serif", measureText: (text: string) => ({ width: text === "…" && canvas.font === "500 13px system-ui" ? ELLIPSIS : NaN }) };
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => canvas }),
    createRange: () => {
      let end = 0;
      const right = () => (name.style.textOverflow === "clip" || deck.length * LETTER <= width ? end : engine(end, width));
      return { setStart: () => undefined, setEnd: (_: unknown, to: number) => void (end = to * LETTER), getBoundingClientRect: () => ({ right: LEFT + right() }) };
    },
  });
  const root = DeckPhrase({ text: "「{deck}」を学習", deck }) as ReactElement<{ children: ReactElement<{ ref?: { current: unknown } }>[] }>;
  const [, name, after] = root.props.children.map(({ props }) => {
    const element = { style: { textOverflow: "" } as Record<string, string>, firstChild: { data: deck }, getBoundingClientRect: () => ({ left: LEFT, right: LEFT + width }) };
    if (props.ref) props.ref.current = element;
    return element;
  });
  effects.splice(0).forEach((run) => run());
  return {
    name,
    /** How far the words are moved towards the name, and what is left free behind them for it. */
    moved: () => [0 - parseFloat(after.style.marginInlineStart || "0"), parseFloat(after.style.marginInlineEnd || "0")],
    resize: (to: number) => {
      width = to;
      observed.forEach((told) => told());
    },
  };
}

afterEach(() => void vi.unstubAllGlobals());

it.each([
  ["Chromium", chromium],
  ["WebKit", webkit],
])("puts the words right behind the ellipsis of a name that is cut, without the room of the letter that did not fit, in %s", (_, engine) => {
  // 55 holds five letters of 8 and the ellipsis, with 5 to spare.
  const words = draw("English · CET-6", 55, engine);
  expect(words.moved()).toEqual([5, 5]);
  words.resize(63 + 6);
  expect(words.moved()).toEqual([3, 3]);
  // Measuring takes the ellipsis away for a moment.
  expect(words.name.style.textOverflow).toBe("");
});

it.each([
  ["Chromium", chromium],
  ["WebKit", webkit],
])("leaves them where they are after a name that is whole, or too short of room for a letter, in %s", (_, engine) => {
  const words = draw("English", 7 * LETTER, engine);
  expect(words.moved()).toEqual([0, 0]);
  words.resize(ELLIPSIS + 2);
  expect(words.moved()).toEqual([0, 0]);
  words.resize(7 * LETTER - 1);
  expect(words.moved()).toEqual([5, 5]);
  words.resize(7 * LETTER);
  expect(words.moved()).toEqual([0, 0]);
});

it("does not put the words on an ellipsis that runs past the edge, as WebKit's does in a name read from right to left", () => {
  // The ellipsis starts at 48, so it would end at 58.
  const words = draw("العربية الفصحى", 55, (end) => Math.min(end, 48));
  expect(words.moved()).toEqual([0, 0]);
});
