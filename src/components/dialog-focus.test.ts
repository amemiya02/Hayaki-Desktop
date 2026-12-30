// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { focusFirstControl, focusOwner, returnFocus } from "./dialog-focus";
import { keepFocusTaken } from "./ui";

/** As much of an element as the focus needs. `is` lists the selectors it answers to. */
class FakeElement {
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  attributes: Record<string, string> = {};
  disabled = false;
  selected = false;
  isContentEditable = false;
  onFocus = () => {};
  constructor(
    public name: string,
    public is: string[] = [],
  ) {}
  add<T extends FakeElement>(child: T): T {
    this.children.push(child);
    child.parent = this;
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
  closest(selector: string): FakeElement | null {
    return this.is.includes(selector) ? this : (this.parent?.closest(selector) ?? null);
  }
  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }
  focus(options?: { preventScroll?: boolean }) {
    if (this.disabled || !page.contains(this)) return;
    focused = this;
    if (!options?.preventScroll) scrolledTo.push(this.name);
    // As browsers do for rich text, whatever was selected there before.
    if (this.isContentEditable) selected = new FakeRange(this, 0, 0);
    this.onFocus();
  }
}
class FakeButton extends FakeElement {}
class FakeInput extends FakeElement {
  selectionStart: number | null = 0;
  selectionEnd: number | null = 0;
  selectionDirection: string | null = "none";
  select() {
    this.selected = true;
    this.setSelectionRange(0, 99);
  }
  setSelectionRange(start: number, end: number, direction = "none") {
    if (this.selectionStart === null) throw new Error("InvalidStateError");
    Object.assign(this, { selectionStart: start, selectionEnd: end, selectionDirection: direction });
  }
}
class FakeRange {
  constructor(
    public commonAncestorContainer: FakeElement,
    public start: number,
    public end: number,
  ) {}
  cloneRange() {
    return new FakeRange(this.commonAncestorContainer, this.start, this.end);
  }
}

let page: FakeElement;
let focused: FakeElement;
let scrolledTo: string[];
/** What is selected on the page, outside inputs. */
let selected: FakeRange | null;

beforeEach(() => {
  page = focused = new FakeElement("page");
  scrolledTo = [];
  selected = null;
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("HTMLButtonElement", FakeButton);
  vi.stubGlobal("HTMLInputElement", FakeInput);
  vi.stubGlobal("HTMLTextAreaElement", class extends FakeInput {});
  vi.stubGlobal("document", {
    body: page,
    get activeElement() {
      return focused;
    },
    querySelector: (selector: string) => page.querySelector(selector),
    querySelectorAll: (selector: string) => page.querySelectorAll(selector),
    getElementById: (id: string) => page.all().find((each) => each.attributes.id === id) ?? null,
    getSelection: () => ({
      rangeCount: selected ? 1 : 0,
      getRangeAt: () => selected,
      removeAllRanges: () => (selected = null),
      addRange: (range: FakeRange) => (selected = range),
    }),
  });
});
afterEach(() => vi.unstubAllGlobals());

const dialog = (name: string) => page.add(new FakeElement(name, ["[role=dialog]"]));
/** Browse: a toolbar button, and the table that hears the page's keys. */
const browse = () => ({ button: page.add(new FakeButton("toolbar button")), table: page.add(new FakeElement("table", ["[data-focus-home]"])) });
const close = (before: FakeElement | null) => {
  const now = focused;
  focused = before ?? page;
  const owner = focusOwner();
  focused = now;
  returnFocus(owner);
  return focused.name;
};
/** A dialog opens over what has the focus, takes the focus and the selection, and closes. */
const through = () => {
  const owner = focusOwner();
  const field = dialog("Commands").add(new FakeInput("query"));
  field.focus();
  selected = new FakeRange(field, 0, 0);
  page.children.pop();
  focused = page;
  returnFocus(owner);
};

it("puts the caret and what was selected back in rich text", () => {
  const field = page.add(new FakeElement("Front"));
  field.isContentEditable = true;
  field.focus();
  for (const [start, end] of [[11, 11], [4, 9]]) {
    selected = new FakeRange(field.add(new FakeElement("text")), start, end);
    through();
    expect(focused.name).toBe("Front");
    expect([selected?.start, selected?.end]).toEqual([start, end]);
  }
});

it("puts them back in a field too, which selects its text only when the focus is new to it", () => {
  const field = page.add(new FakeInput("name"));
  const selection = () => [field.selectionStart, field.selectionEnd, field.selectionDirection];
  field.onFocus = () => field.select();
  field.focus();
  expect(selection()).toEqual([0, 99, "none"]);
  field.setSelectionRange(3, 5, "backward");
  through();
  expect(focused.name).toBe("name");
  expect(selection()).toEqual([3, 5, "backward"]);
});

it("leaves alone what has nothing to select, and what cannot take the focus back", () => {
  const box = page.add(new FakeInput("tick box"));
  box.selectionStart = null;
  box.focus();
  through();
  expect(focused.name).toBe("tick box");

  const gone = page.add(new FakeElement("Back"));
  gone.isContentEditable = true;
  gone.focus();
  const owner = focusOwner();
  page.children.pop();
  focused = page;
  selected = null;
  returnFocus(owner);
  expect(selected === null).toBe(true);
});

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

it("goes back to the button of the menu that the dialog came from", () => {
  const button = page.add(new FakeButton("More"));
  button.attributes.id = "more";
  const menu = page.add(new FakeElement("menu", ["[role=menu]"]));
  menu.attributes["aria-labelledby"] = "more";
  menu.add(new FakeElement("item")).focus();
  through();
  expect(focused.name).toBe("More");
});

describe("a menu that closes", () => {
  /** Closes a menu that hangs from `button`, and tells whether the focus is left to Radix, which gives it to the button. */
  const closeMenu = (button: FakeElement) => {
    button.attributes.id = "trigger";
    const menu = new FakeElement("menu", ["[role=menu]"]);
    menu.attributes["aria-labelledby"] = "trigger";
    let toButton = true;
    keepFocusTaken({ currentTarget: menu, preventDefault: () => (toButton = false) } as unknown as Event);
    return toButton ? "the button" : focused.name;
  };

  it("gives the focus back to its button", () => {
    expect(closeMenu(page.add(new FakeButton("New")))).toBe("the button");
  });

  it("leaves it to the field of what its item opened", () => {
    const button = page.add(new FakeButton("New"));
    dialog("New Deck").add(new FakeInput("name")).focus();
    expect(closeMenu(button)).toBe("name");
  });

  it("gives it to a page that hears keys, never to a button there", () => {
    const study = page.add(new FakeElement("study", ["[data-focus-home]"]));
    expect(closeMenu(study.add(new FakeButton("Flag")))).toBe("study");
    expect(scrolledTo).toEqual([]);
  });
});

it("is done by every dialog, whoever draws it", () => {
  const sources = import.meta.glob<string>(["/src/**/*.tsx", "!/src/**/*.test.tsx"], { query: "?raw", import: "default", eager: true });
  const drawn = Object.entries(sources).filter(([, text]) => text.includes("<RadixDialog.Content"));
  expect(drawn.length).toBeGreaterThan(0);
  expect(drawn.filter(([, text]) => !text.includes("returnFocus(")).map(([path]) => path)).toEqual([]);
});
