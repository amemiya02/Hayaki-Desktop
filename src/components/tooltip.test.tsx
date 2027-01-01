// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** What `Tooltip` hands to Radix, which needs a document for the rest. */
const { given } = vi.hoisted(() => ({ given: {} as Record<string, Record<string, (argument?: unknown) => void>> }));
vi.mock("radix-ui", async (original) => {
  const radix = await original<typeof import("radix-ui")>();
  const part = (name: string) => (props: { children: ReactNode }) => {
    given[name] = props as never;
    return <>{props.children}</>;
  };
  return { ...radix, Tooltip: { ...radix.Tooltip, Root: part("root"), Trigger: part("trigger"), Portal: part("portal"), Content: part("content") } };
});

import { handledByPage } from "@/lib/handled-keys";

import { tooltipClock } from "./tooltip-clock";
import { Tooltip } from "./ui";

beforeEach(() => {
  vi.useFakeTimers();
  tooltipClock.key("Tab");
  renderToStaticMarkup(
    <Tooltip content="More">
      <button>⋯</button>
    </Tooltip>,
  );
  given.root.onOpenChange(true as never);
  vi.advanceTimersByTime(500);
});
afterEach(() => vi.useRealTimers());

/** A tooltip that is open hands over at once to the next control; after one that has closed, the next waits. */
const isOpen = () => {
  vi.advanceTimersByTime(300);
  const next = vi.fn();
  tooltipClock.pointerCame(next);
  tooltipClock.removed(next);
  return next.mock.calls.length > 0;
};

it("is open once the pointer has rested on its control", () => {
  expect(isOpen()).toBe(true);
});

it("closes when its control is pressed, also where that opens a menu and Radix does not close it", () => {
  given.trigger.onPointerDown();
  expect(isOpen()).toBe(false);
});

it("leaves Escape, which Radix cancels while it shows, to the page or the dialog under it", () => {
  const escape = { defaultPrevented: true } as KeyboardEvent;
  expect(handledByPage(escape)).toBe(true);
  given.content.onEscapeKeyDown(escape);
  expect(handledByPage(escape)).toBe(false);
});
