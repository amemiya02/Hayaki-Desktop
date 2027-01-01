// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** There is no page here, so what React would keep of the editor between two drawings is kept in `cells`. */
const { cells, hooks } = vi.hoisted(() => {
  const cells = { all: [] as any[], next: 0, effects: [] as (() => void)[] };
  const cell = (first: () => object) => (cells.all[cells.next++] ??= first());
  const useEffect = (effect: () => void | (() => void), deps?: unknown[]) => {
    const last = cell(() => ({}));
    if (deps && last.deps?.every((dep: unknown, i: number) => dep === deps[i])) return;
    last.deps = deps;
    cells.effects.push(() => {
      last.end?.();
      last.end = effect();
    });
  };
  const hooks = {
    useState: (first: unknown) => {
      const state = cell(() => ({ value: first }));
      return [state.value, (next: any) => void (state.value = typeof next === "function" ? next(state.value) : next)];
    },
    useRef: (first: unknown) => cell(() => ({ current: first })),
    useCallback: (callback: unknown) => callback,
    useEffect,
    useLayoutEffect: useEffect,
  };
  return { cells, hooks };
});
vi.mock("react", async (original) => ({ ...(await original<object>()), ...hooks }));

import { commit, initHistory, undo } from "./editing";
import { MaskEditor } from "./MaskEditor";
import type { Occlusion } from "./shapes";

type Drawn = ReactElement<Record<string, any>>;

const IMAGE = { width: 600, height: 400 };
const event = (x: number, y: number) => ({ button: 0, clientX: x, clientY: y, prevented: false, preventDefault() { this.prevented = true; } });

/** The mask editor on an image as large as its canvas, with the pointer, the keyboard and the focus of a page. */
function editor() {
  let history = initHistory<Occlusion[]>([]);
  let typing = false;
  let focused: object | null = null;
  /** As in a browser, a field that gives the focus away as it loses it has the last word. */
  const focus = (element: object) => {
    if (element === focused) return;
    const last = focused;
    focused = null;
    if (last === field) box()?.onBlur();
    focused ??= element;
  };
  const canvas = { clientWidth: IMAGE.width + 48, clientHeight: IMAGE.height + 48, focus: () => focus(canvas) };
  const svg = { getBoundingClientRect: () => ({ left: 0, top: 0 }), addEventListener: () => undefined, setPointerCapture: () => undefined, hasPointerCapture: () => false };
  const field = { focus: () => focus(field), select: () => undefined };
  vi.stubGlobal("document", { get activeElement() { return focused; }, createElement: () => ({ getContext: () => null }), querySelector: () => null });

  let drawn: Drawn[] = [];
  const all = (node: ReactNode): Drawn[] => {
    if (Array.isArray(node)) return node.flatMap(all);
    const element = node as Drawn;
    if (!element?.props) return [];
    const type = element.type as unknown;
    return typeof type === "function" && type.name === "TextEditor" ? all(type(element.props)) : [element, ...all(element.props.children)];
  };
  const draw = () => {
    for (let i = 0; i < 5; i++) {
      cells.next = 0;
      const value = history.present;
      drawn = all(
        MaskEditor({
          imageUrl: "map.png",
          size: IMAGE,
          value,
          onChange: (next) => void (history = commit(history, next)),
          canUndo: history.past.length > 0,
          canRedo: false,
          onUndo: () => undefined,
          onRedo: () => undefined,
          active: true,
          onTyping: (now: boolean) => void (typing = now),
        }),
      );
      for (const { type, props } of drawn) if (props.ref && "current" in props.ref) props.ref.current = type === "svg" ? svg : type === "textarea" ? field : canvas;
      if (!cells.effects.length) break;
      for (const effect of cells.effects.splice(0)) effect();
    }
  };
  const find = (type: string) => drawn.find((element) => element.type === type)?.props;
  const box = () => find("textarea");
  draw();
  drawn.find(({ props }) => props.shortcut === "T")!.props.onClick();
  draw();

  return {
    /** A page moves the focus to what is under the pointer on `mousedown`, after `pointerdown`, unless that is cancelled. */
    click(x: number, y: number) {
      const at = event(x, y);
      find("svg")!.onPointerDown(at);
      draw();
      find("svg")!.onMouseDown?.(at);
      if (!at.prevented) focus(canvas);
      draw();
      find("svg")!.onPointerUp({ ...at, pointerId: 1 });
      draw();
    },
    /** What is typed goes to what has the focus. */
    type(text: string) {
      if (focused === field) box()!.onChange({ target: { value: box()!.value + text } });
      draw();
    },
    clear() {
      box()!.onChange({ target: { value: "" } });
      draw();
    },
    press(key: string) {
      if (focused === field) box()!.onKeyDown({ key, nativeEvent: {}, preventDefault: () => undefined, stopPropagation: () => undefined });
      draw();
    },
    undo() {
      history = undo(history);
      draw();
    },
    /** Another field of the page takes the focus. */
    leave() {
      const header = { name: "header" };
      focus(header);
      draw();
      return focused === header;
    },
    open: () => (box() ? focused === field : null),
    typing: () => typing,
    texts: () => history.present.flatMap(({ shapes }) => shapes.map((shape) => shape.kind === "text" && shape.text)),
  };
}

beforeEach(() => {
  Object.assign(cells, { all: [], effects: [] });
  vi.stubGlobal("window", { addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

it("one click opens a text box with the caret in it, and what is typed stays on the picture", () => {
  const page = editor();
  page.click(200, 100);
  expect(page.open()).toBe(true);
  page.type("heart");
  expect(page.typing(), "leaving now would lose it").toBe(true);
  page.click(500, 300);
  expect([page.open(), page.typing(), page.texts()]).toEqual([null, false, ["heart"]]);
});

it("a click on a text opens it with the caret in it", () => {
  const page = editor();
  page.click(200, 100);
  page.type("heart");
  page.press("Escape");
  page.click(205, 105);
  expect(page.open()).toBe(true);
  page.type("!");
  page.press("Escape");
  expect(page.texts()).toEqual(["heart!"]);
});

it.each(["a click", "Escape", "another field"])("a text box left empty by %s leaves nothing behind, for Undo either", (way) => {
  const page = editor();
  page.click(200, 100);
  page.type("x");
  page.clear();
  if (way === "a click") page.click(500, 300);
  else if (way === "Escape") page.press("Escape");
  else page.leave();
  expect([page.open(), page.texts()]).toEqual([null, []]);
  page.undo();
  expect(page.texts()).toEqual([]);
});

it("Undo takes a new text away in one step", () => {
  const page = editor();
  page.click(200, 100);
  page.type("heart");
  page.press("Escape");
  expect(page.texts()).toEqual(["heart"]);
  page.undo();
  expect(page.texts()).toEqual([]);
});

it("a click on another field takes the focus there", () => {
  const page = editor();
  page.click(200, 100);
  page.type("heart");
  expect(page.leave()).toBe(true);
  expect(page.texts()).toEqual(["heart"]);
});
