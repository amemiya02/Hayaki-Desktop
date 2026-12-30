// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { focusFirstControl, returnFocus } from "./dialog-focus";

/** As much of an element as the focus needs. `is` lists the selectors it answers to. */
class FakeElement {
  children: FakeElement[] = [];
  disabled = false;
  selected = false;
  constructor(
    public name: string,
    public is: string[] = [],
  ) {}
  add<T extends FakeElement>(child: T): T {
    this.children.push(child);
    return child;
  }
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((child) => child.all())];
  }
  contains(other: unknown): boolean {
    return this.all().includes(other as FakeElement);
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.all().filter((each) => each !== this && each.is.some((own) => selector.split(", ").includes(own)));
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  focus(options?: { preventScroll?: boolean }) {
    if (this.disabled || !page.contains(this)) return;
    focused = this;
    if (!options?.preventScroll) scrolledTo.push(this.name);
  }
}
class FakeButton extends FakeElement {}
class FakeInput extends FakeElement {
  select() {
    this.selected = true;
  }
}

let page: FakeElement;
let focused: FakeElement;
let scrolledTo: string[];

beforeEach(() => {
  page = focused = new FakeElement("page");
  scrolledTo = [];
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("HTMLButtonElement", FakeButton);
  vi.stubGlobal("HTMLInputElement", FakeInput);
  vi.stubGlobal("document", {
    body: page,
    get activeElement() {
      return focused;
    },
    querySelector: (selector: string) => page.querySelector(selector),
    querySelectorAll: (selector: string) => page.querySelectorAll(selector),
  });
});
afterEach(() => vi.unstubAllGlobals());

const dialog = (name: string) => page.add(new FakeElement(name, ["[role=dialog]"]));
/** Browse: a toolbar button, and the table that hears the page's keys. */
const browse = () => ({ button: page.add(new FakeButton("toolbar button")), table: page.add(new FakeElement("table", ["[data-focus-home]"])) });
const close = (before: FakeElement | null) => {
  returnFocus(before as unknown as Element | null);
  return focused.name;
};

it("gives the focus back without scrolling a page that is taller than its view", () => {
  const outline = page.add(new FakeElement("outline"));
  expect(close(outline)).toBe("outline");
  expect(scrolledTo).toEqual([]);
});

it("goes to what hears the page's keys instead of to a button of the page", () => {
  const { button, table } = browse();
  expect(close(button)).toBe("table");
  focused = page;
  expect(close(table)).toBe("table");
});

it("goes back to a button on a page that names nothing else", () => {
  expect(close(page.add(new FakeButton("button")))).toBe("button");
});

it("leaves the focus where another dialog has taken it", () => {
  const { table } = browse();
  focused = dialog("next").add(new FakeInput("field"));
  expect(close(table)).toBe("field");
});

it("goes back to a button of the dialog that is still open under the closed one", () => {
  browse();
  const cancel = dialog("Grade Now").add(new FakeButton("Cancel"));
  expect(close(cancel)).toBe("Cancel");
});

it("stays in the dialog that is still open when nothing there can take it back", () => {
  const { table } = browse();
  const good = dialog("Grade Now").add(new FakeButton("Good"));
  good.disabled = true;
  for (const before of [good, page, null, table]) {
    focused = page;
    expect(close(before)).toBe("Grade Now");
  }
});

it("goes home once the dialog that had the focus has closed too", () => {
  browse();
  expect(close(new FakeButton("Cancel, gone"))).toBe("table");
});

it("opens a dialog with the text of its first field selected, for typing to replace", () => {
  const content = dialog("Browser Appearance");
  const field = content.add(new FakeInput("template", ["input:not([type=hidden]):not([disabled])"]));
  focusFirstControl({ currentTarget: content, preventDefault: () => undefined } as unknown as Event);
  expect(focused.name).toBe("template");
  expect(field.selected).toBe(true);
});

it("is done by every dialog, whoever draws it", () => {
  const sources = import.meta.glob<string>(["/src/**/*.tsx", "!/src/**/*.test.tsx"], { query: "?raw", import: "default", eager: true });
  const drawn = Object.entries(sources).filter(([, text]) => text.includes("<RadixDialog.Content"));
  expect(drawn.length).toBeGreaterThan(0);
  expect(drawn.filter(([, text]) => !text.includes("returnFocus(")).map(([path]) => path)).toEqual([]);
});
