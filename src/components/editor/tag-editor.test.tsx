// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** There is no page here, so what React would keep of the field between two drawings is kept in `cells`. */
const { cells, hook } = vi.hoisted(() => {
  const cells = { all: [] as any[], next: 0, effects: [] as (() => void)[], handle: null as any };
  const cell = (first: () => object) => (cells.all[cells.next++] ??= first());
  const hook = {
    useState: (first: unknown) => {
      const state = cell(() => ({ value: first }));
      return [state.value, (next: any) => void (state.value = typeof next === "function" ? next(state.value) : next)];
    },
    useRef: (first: unknown) => cell(() => ({ current: first })),
    useImperativeHandle: (_ref: unknown, make: () => object) => void (cells.handle = make()),
    useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
      const last = cell(() => ({}));
      if (last.deps?.every((dep: unknown, i: number) => dep === deps[i])) return;
      last.deps = deps;
      cells.effects.push(() => {
        last.end?.();
        last.end = effect();
      });
    },
  };
  return { cells, hook };
});
vi.mock("react", async (original) => ({ ...(await original<object>()), ...hook }));

import { TagEditor } from "./TagEditor";

type Drawn = ReactElement<Record<string, any>>;

/** The field of a dialog that asks for tags, in a collection that has these. */
function dialog(collection: string[]) {
  const added: string[] = [];
  const submitted: string[][] = [];
  const closed: string[] = [];
  const draw = (): Drawn[] => {
    cells.next = 0;
    const props = {
      tags: [...added],
      onChange: (tags: string[]) => void added.splice(0, added.length, ...tags),
      complete: async (typed: string) => collection.filter((tag) => tag.startsWith(typed)),
      onSubmit: (tags: string[]) => submitted.push(tags),
    };
    const root = (TagEditor as unknown as { render(props: object, ref: null): ReactNode }).render(props, null);
    cells.effects.splice(0).forEach((run) => run());
    const all = (node: any): Drawn[] => (Array.isArray(node) ? node.flatMap(all) : node?.props ? [node, ...all(node.props.children)] : []);
    return all(root);
  };
  const input = () => draw().find((each) => each.type === "input")!.props;
  const options = () => draw().filter((each) => each.props.role === "option");
  input().onFocus();
  return {
    added,
    submitted,
    closed,
    /** Types over what is there; `quickly` leaves no time for the completions. */
    async type(text: string, quickly = false) {
      input().onChange({ target: { value: text } });
      draw();
      if (!quickly) await vi.advanceTimersByTimeAsync(200);
    },
    typed: () => input().value as string,
    press(key: string) {
      // The dialog hears Escape first. It cancels the key and closes, unless the field had completions to put away.
      const defaultPrevented = key === "Escape";
      if (defaultPrevented) {
        draw();
        if (!cells.handle.closeCompletions()) closed.push(key);
      }
      input().onKeyDown({ key, defaultPrevented, nativeEvent: {}, preventDefault: () => undefined, stopPropagation: () => undefined });
    },
    options: () => options().map((each) => `${each.key}${each.props["aria-selected"] ? "*" : ""}`),
    /** What a page reports for the row under the pointer, there because the list opened below it or because it moved. */
    point(row: number, by: { movementX: number; movementY: number }) {
      options()[row].props.onMouseEnter?.(by);
      options()[row].props.onMouseMove?.(by);
    },
  };
}

const verbs = ["verb", "verb::irregular", "verb::regular"];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  Object.assign(cells, { all: [], effects: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("takes the tag as typed when the completions open under a pointer that rests there", async () => {
  const field = dialog(verbs);
  await field.type("verb");
  field.point(1, { movementX: 0, movementY: 0 });
  expect(field.options()).toEqual(verbs);
  field.press("Enter");
  expect(field.added).toEqual(["verb"]);
  expect(field.submitted).toEqual([["verb"]]);
});

it("takes the completion that the person moves the pointer or the arrow keys to", async () => {
  const field = dialog(verbs);
  await field.type("verb");
  field.point(1, { movementX: 0, movementY: 1 });
  expect(field.options()).toEqual(["verb", "verb::irregular*", "verb::regular"]);
  field.press("ArrowDown");
  field.press("Enter");
  expect(field.added).toEqual(["verb::regular"]);
  expect(field.submitted, "a completion is one tag of maybe more").toEqual([]);
});

it("takes the tag as typed when more was typed after a completion was highlighted", async () => {
  const field = dialog(verbs);
  await field.type("verb");
  field.press("ArrowDown");
  await field.type("verbal", true);
  field.press("Enter");
  expect(field.added).toEqual(["verbal"]);
});

it("puts only the completions away on the first Escape, and keeps the dialog, its tags and what is typed", async () => {
  const field = dialog(verbs);
  field.added.push("noun");
  await field.type("ver");
  field.press("Escape");
  expect(field.options()).toEqual([]);
  expect([field.added, field.typed(), field.closed]).toEqual([["noun"], "ver", []]);
  field.press("Escape");
  expect(field.closed).toEqual(["Escape"]);
});
