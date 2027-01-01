// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => {
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  let stateIndex = 0;
  let refIndex = 0;
  return {
    reset() {
      states.length = 0;
      refs.length = 0;
      stateIndex = 0;
      refIndex = 0;
    },
    beginRender() {
      stateIndex = 0;
      refIndex = 0;
    },
    useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
      const i = stateIndex++;
      if (!(i in states)) states[i] = typeof initial === "function" ? (initial as () => T)() : initial;
      const set = (next: T | ((prev: T) => T)) => {
        states[i] = typeof next === "function" ? (next as (prev: T) => T)(states[i] as T) : next;
      };
      return [states[i] as T, set];
    },
    useRef<T>(initial: T): { current: T } {
      const i = refIndex++;
      if (!(i in refs)) refs[i] = { current: initial };
      return refs[i] as { current: T };
    },
  };
});

const popupMenu = vi.hoisted(() => vi.fn<() => Promise<boolean>>());

vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useState: hooks.useState,
  useRef: hooks.useRef,
}));
vi.mock("./native-menu", () => ({ popupMenu }));

import { ToolbarMenuButton } from "./toolbar-parts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

type ButtonProps = { "aria-expanded": boolean; onClick: () => void };

function renderButton() {
  hooks.beginRender();
  return (ToolbarMenuButton({ label: "New", items: () => [{ label: "New Deck" }], children: "New" }) as ReactElement<ButtonProps>).props;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  hooks.reset();
  popupMenu.mockReset();
});

describe("ToolbarMenuButton", () => {
  it("sets aria-expanded while its native menu is open and clears it on close", async () => {
    const first = deferred<boolean>();
    popupMenu.mockReturnValueOnce(first.promise);

    expect(renderButton()["aria-expanded"]).toBe(false);
    renderButton().onClick();
    expect(renderButton()["aria-expanded"]).toBe(true);

    first.resolve(true);
    await flush();
    expect(renderButton()["aria-expanded"]).toBe(false);
  });

  it("keeps aria-expanded true when clicked again while open and the first menu closes before the second", async () => {
    const first = deferred<boolean>();
    const second = deferred<boolean>();
    popupMenu.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    renderButton().onClick();
    expect(renderButton()["aria-expanded"]).toBe(true);

    // Clicking the same button again while the menu is open queues a second native menu.
    renderButton().onClick();
    expect(renderButton()["aria-expanded"]).toBe(true);

    // The first menu closes and the second opens; the button must stay expanded until the second closes.
    first.resolve(true);
    await flush();
    expect(renderButton()["aria-expanded"]).toBe(true);

    second.resolve(true);
    await flush();
    expect(renderButton()["aria-expanded"]).toBe(false);
  });

  it("stays expanded when an earlier skipped click settles before the latest menu closes", async () => {
    const first = deferred<boolean>();
    const skipped = deferred<boolean>();
    const latest = deferred<boolean>();
    popupMenu.mockReturnValueOnce(first.promise).mockReturnValueOnce(skipped.promise).mockReturnValueOnce(latest.promise);

    renderButton().onClick();
    renderButton().onClick();
    renderButton().onClick();

    first.resolve(true);
    skipped.resolve(true);
    await flush();
    expect(renderButton()["aria-expanded"]).toBe(true);

    latest.resolve(true);
    await flush();
    expect(renderButton()["aria-expanded"]).toBe(false);
  });
});
