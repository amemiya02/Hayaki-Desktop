// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * As much of a page as React and Radix need to open and close a real dialog.
 * What a closing layer says hangs on the order in which React writes, runs
 * effects and takes things out, so nothing of theirs is stood in for.
 */
const page = vi.hoisted(() => {
  class FakeNode extends EventTarget {
    parentNode: FakeNode | null = null;
    childNodes: FakeNode[] = [];
    nodeValue: string | null = null;
    constructor(
      readonly nodeType: number,
      readonly nodeName: string,
    ) {
      super();
    }
    get ownerDocument() {
      return doc;
    }
    get firstChild(): FakeNode | null {
      return this.childNodes[0] ?? null;
    }
    get lastChild(): FakeNode | null {
      return this.childNodes.at(-1) ?? null;
    }
    get nextSibling(): FakeNode | null {
      const all = this.parentNode?.childNodes ?? [];
      return all[all.indexOf(this) + 1] ?? null;
    }
    get isConnected(): boolean {
      return this === doc || !!this.parentNode?.isConnected;
    }
    get textContent(): string {
      return this.nodeValue ?? this.childNodes.map((each) => each.textContent).join("");
    }
    set textContent(text: string) {
      this.childNodes = [];
      if (text) this.appendChild(doc.createTextNode(text));
    }
    insertBefore(node: FakeNode, before: FakeNode | null) {
      node.remove();
      this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
      node.parentNode = this;
      return node;
    }
    appendChild(node: FakeNode) {
      return this.insertBefore(node, null);
    }
    append(node: FakeNode) {
      this.insertBefore(node, null);
    }
    removeChild(node: FakeNode) {
      this.childNodes.splice(this.childNodes.indexOf(node), 1);
      node.parentNode = null;
      return node;
    }
    remove() {
      this.parentNode?.removeChild(this);
    }
    contains(other: FakeNode | null): boolean {
      return other === this || this.childNodes.some((each) => each.contains(other));
    }
    get children() {
      return this.childNodes.filter((each) => each instanceof FakeElement);
    }
    /** Tags, attributes with or without a value, and lists of these. */
    querySelectorAll(selector: string): FakeElement[] {
      const all = this.children.flatMap((each): FakeElement[] => [each, ...each.querySelectorAll("*")]);
      return all.filter((each) => each.matches(selector));
    }
    querySelector(selector: string) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    dispatchEvent(event: Event) {
      if (!event.bubbles) return super.dispatchEvent(event);
      Object.defineProperty(event, "target", { value: this });
      for (let at: FakeNode | null = this; at; at = at.parentNode) EventTarget.prototype.dispatchEvent.call(at, event);
      return !event.defaultPrevented;
    }
  }

  class FakeElement extends FakeNode {
    namespaceURI = "http://www.w3.org/1999/xhtml";
    own: Record<string, string> = {};
    style: Record<string, any> = { setProperty() {} };
    inert = false;
    scrollTop = 0;
    scrollLeft = 0;
    fade: { onfinish?: () => void; oncancel?: () => void; cancel: () => void } | null = null;
    dataset = new Proxy({} as Record<string, string>, { set: (_, name, value) => (this.setAttribute(`data-${String(name)}`, value), true) });
    constructor(readonly tagName: string) {
      super(1, tagName);
    }
    get attributes() {
      return Object.keys(this.own).map((name) => ({ name }));
    }
    get className() {
      return this.own.class ?? "";
    }
    set className(names: string) {
      this.own.class = names;
    }
    setAttribute(name: string, value: string) {
      this.own[name] = String(value);
    }
    getAttribute(name: string) {
      return this.own[name] ?? null;
    }
    hasAttribute(name: string) {
      return name in this.own;
    }
    removeAttribute(name: string) {
      delete this.own[name];
    }
    matches(selector: string): boolean {
      return selector.split(/,\s*/).some((one) => {
        const [, tag, name, value] = /^(\*|[\w-]*)(?:\[([\w-]+)(?:="?([^"\]]*)"?)?\])?$/.exec(one) ?? [, "?"];
        return (!tag || tag === "*" || tag.toUpperCase() === this.tagName.toUpperCase()) && (!name || (name in this.own && (value === undefined || this.own[name] === value)));
      });
    }
    closest() {
      return null;
    }
    focus() {
      doc.activeElement = this;
    }
    insertAdjacentElement(_: string, other: FakeElement) {
      doc.body.appendChild(other);
    }
    cloneNode(): FakeElement {
      const copy = new FakeElement(this.tagName);
      Object.assign(copy.own, this.own);
      for (const each of this.childNodes) copy.appendChild(each instanceof FakeElement ? each.cloneNode() : doc.createTextNode(each.nodeValue!));
      return copy;
    }
    replaceWith(other: FakeElement) {
      this.parentNode!.insertBefore(other, this);
      this.remove();
    }
    getBoundingClientRect() {
      return { left: 10, top: 20, width: 200, height: 90 };
    }
    scrollTo(left: number, top: number) {
      Object.assign(this, { scrollLeft: left, scrollTop: top });
    }
    animate() {
      const fade = { cancel: () => fade.oncancel?.() } as NonNullable<FakeElement["fade"]>;
      return (this.fade = fade);
    }
  }

  const doc: FakeNode & Record<string, any> = Object.assign(new FakeNode(9, "#document"), {
    hidden: false,
    createElement: (tag: string) => new FakeElement(tag.toUpperCase()),
    createElementNS: (_: string, tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => Object.assign(new FakeNode(3, "#text"), { nodeValue: text }),
    createTreeWalker: () => ({ nextNode: () => null }),
    getElementById: () => null,
    getSelection: () => null,
  });
  const html = doc.appendChild(new FakeElement("HTML"));
  Object.assign(doc, { documentElement: html, head: html.appendChild(new FakeElement("HEAD")), body: html.appendChild(new FakeElement("BODY")), defaultView: globalThis });

  const now = { time: 1000, duration: ".14s", reduced: false, frames: [] as (() => void)[] };
  const globals: Record<string, unknown> = {
    window: globalThis,
    document: doc,
    Node: FakeNode,
    Element: FakeElement,
    HTMLElement: FakeElement,
    NodeFilter: {},
    CSS: { escape: String },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    getComputedStyle: (element: FakeElement) => ({ animationName: "none", opacity: /(?:^| )opacity-0(?: |$)/.test(element.className) ? "0" : "1", getPropertyValue: () => now.duration }),
    matchMedia: () => ({ matches: now.reduced }),
    requestAnimationFrame: (run: () => void) => now.frames.push(run),
    addEventListener() {},
    removeEventListener() {},
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const name of ["HTMLIFrameElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "HTMLButtonElement"]) globals[name] = class {};
  const before = Object.fromEntries(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return { doc, now, before };
});

import { confirm, ConfirmHost } from "./confirm";
import { Layer, milliseconds } from "./exit-ghost";
import { Button, Dialog, Menu, MenuCheckItem, MenuContent, MenuTrigger, ProgressDialog, TextField, TooltipProvider } from "./ui";
import { ShortcutsSheet, useShortcutsSheet } from "@/shell/ShortcutsSheet";

const { doc, now } = page;
const shown = () => doc.querySelectorAll("[data-ghost]");

/** The browser draws: whatever waits for the next frame runs first. */
const frame = () => now.frames.splice(0).forEach((run) => run());

let root: Root;
/** Draws `node`, and lets a second go by when it has opened something. */
async function draw(node: ReactNode, opened = true) {
  await act(async () => root.render(<TooltipProvider>{node}</TooltipProvider>));
  if (!opened) return;
  frame();
  now.time += 1000;
}

beforeEach(() => {
  Object.assign(now, { time: 1000, duration: ".14s", reduced: false });
  now.frames.length = 0;
  doc.hidden = false;
  vi.spyOn(performance, "now").mockImplementation(() => now.time);
  root = createRoot(doc.body.appendChild(doc.createElement("main")) as never);
});
afterEach(async () => {
  await act(async () => root.unmount());
  doc.body.textContent = "";
  doc.activeElement = doc.body;
  vi.restoreAllMocks();
});
afterAll(() => {
  for (const [name, own] of Object.entries(page.before)) own ? Object.defineProperty(globalThis, name, own) : Reflect.deleteProperty(globalThis, name);
});

describe("the picture of a layer that has gone", () => {
  const List = ({ label = "m1" }: { label?: string }) => (
    <Layer role="menu" id={label} data-state="open" className="box">
      <div role="menuitemcheckbox" aria-checked aria-labelledby={label} data-state="checked" />
      <iframe src="card://1" />
    </Layer>
  );

  it("fades where the layer was and goes", async () => {
    await draw(<List />);
    await draw(null, false);
    expect(shown()).toHaveLength(1);
    const [ghost] = shown();
    expect(ghost.style).toMatchObject({ position: "fixed", left: "10px", top: "20px", width: "200px", height: "90px", opacity: "1", pointerEvents: "none" });
    expect(ghost.inert).toBe(true);
    ghost.fade!.onfinish!();
    expect(shown()).toHaveLength(0);
  });

  it("is not taken for an open layer, and loads nothing again", async () => {
    await draw(<List />);
    await draw(null, false);
    const [ghost] = shown();
    expect(Object.keys(ghost.own).sort()).toEqual(["aria-hidden", "class", "data-ghost"]);
    // How a row is drawn goes by this one.
    expect(ghost.children[0].own).toEqual({ "aria-checked": "true" });
    expect(ghost.children[1].tagName).toBe("DIV");
  });

  it("keeps what was scrolled where it was", async () => {
    await draw(<List />);
    doc.querySelector("[role=menu]")!.children[0].scrollTop = 40;
    await draw(null, false);
    expect(shown()[0].children[0].scrollTop).toBe(40);
  });

  it("gives way to a layer that opens in the same frame, before it or after", async () => {
    await draw(<List key="1" />);
    await draw(<List key="2" />, false);
    expect(shown()).toHaveLength(0);
    frame();

    now.time += 1000;
    await draw(null, false);
    expect(shown()).toHaveLength(1);
    await draw(<List key="3" />);
    expect(shown()).toHaveLength(0);
  });

  it.each([
    ["under Reduce Motion", () => (now.reduced = true)],
    ["in a hidden window", () => (doc.hidden = true)],
    ["before the layer had opened", () => (now.time -= 950)],
  ])("is not drawn %s", async (_, change) => {
    await draw(<List />);
    change();
    await draw(null, false);
    expect(shown()).toHaveLength(0);
  });

  it("is not drawn while the layer stays", async () => {
    await draw(<List />);
    await draw(<List label="m2" />, false);
    expect(shown()).toHaveLength(0);
  });
});

describe("what a closed dialog said stays in its picture", () => {
  /** What a person reads in the open dialog, and then in what fades, with its buttons as they are drawn. */
  const read = (selector: string) => doc.querySelectorAll(selector).map((each) => [each.textContent, ...each.querySelectorAll("button").map((button) => button.className)]);

  async function closes(close: () => void) {
    const open = read("[role=dialog]");
    expect(open).toHaveLength(1);
    expect(open[0][0]).not.toBe("");
    await act(async () => close());
    expect(read("[role=dialog]")).toEqual([]);
    // Behind it fades the scrim, which says nothing.
    expect(read("[data-ghost]")).toEqual([[""], ...open]);
  }

  it("when its words come from the state that closes it", async () => {
    let close = () => {};
    function Page() {
      const [preset, setPreset] = useState<string | null>("Japanese");
      close = () => setPreset(null);
      return (
        <Dialog
          open={preset !== null}
          onOpenChange={close}
          title={preset ? "Remove Preset" : "Rename Preset"}
          description={preset && `Remove ${preset}?`}
          footer={<Button variant={preset ? "danger" : "primary"}>{preset}</Button>}
        >
          {preset && <TextField defaultValue={preset} />}
        </Dialog>
      );
    }
    await draw(<Page />);
    await closes(() => close());
  });

  it("when it is a question from elsewhere", async () => {
    await draw(<ConfirmHost />);
    const asked = new AbortController();
    await act(async () => void confirm({ title: "Allow Yomitan?", message: "It can add Notes.", confirm: "Allow", danger: true, signal: asked.signal }));
    await draw(<ConfirmHost />);
    await closes(() => asked.abort());
  });

  it("when it empties its list on the way out, as the sheet of shortcuts does", async () => {
    await draw(<ShortcutsSheet />);
    await act(async () => useShortcutsSheet.getState().show());
    await draw(<ShortcutsSheet />);
    await closes(() => useShortcutsSheet.getState().hide());
  });
});

it("the row chosen in a menu keeps its look in the picture, and not what choosing it did", async () => {
  function Page() {
    const [scope, setScope] = useState("Deck");
    return (
      <Menu defaultOpen>
        <MenuTrigger>{scope}</MenuTrigger>
        <MenuContent>
          {["Deck", "Collection"].map((each) => (
            <MenuCheckItem key={each} checked={each === scope} onSelect={() => setScope(each)}>
              {each}
            </MenuCheckItem>
          ))}
        </MenuContent>
      </Menu>
    );
  }
  await draw(<Page />);
  const ticks = (selector: string) => doc.querySelector(selector)!.querySelectorAll("[aria-checked]").map((row) => [row.getAttribute("aria-checked"), row.querySelectorAll("svg").length]);
  const open = ticks("[role=menu]");
  expect(open).toEqual([["true", 1], ["false", 0]]);
  await act(async () => void doc.querySelectorAll("[role=menuitemcheckbox]")[1].dispatchEvent(new Event("click", { bubbles: true, cancelable: true })));
  expect(doc.querySelector("[role=menu]")).toBeNull();
  expect(doc.querySelector("main")!.textContent).toBe("Collection");
  expect(ticks("[data-ghost]")).toEqual(open);
});

describe("a dialog of progress", () => {
  const Progress = ({ open }: { open: boolean }) => <ProgressDialog open={open} title="Restoring" />;
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => void vi.useRealTimers());

  it("fades once it has shown itself", async () => {
    await draw(<Progress open />);
    await act(async () => vi.advanceTimersByTime(500));
    await draw(<Progress open={false} />, false);
    expect(shown().map(({ style, textContent }) => [style.opacity, textContent])).toEqual([["1", ""], ["1", expect.stringContaining("Restoring")]]);
  });

  it("is not seen at all when it was over before", async () => {
    await draw(<Progress open />);
    await draw(<Progress open={false} />, false);
    expect(shown()).toHaveLength(0);
  });
});

it("draws no layer for the words of a list that is closed", async () => {
  await draw(<Layer>Review</Layer>);
  expect(doc.querySelector("main")!.children).toEqual([]);
  await draw(null, false);
  expect(shown()).toHaveLength(0);
});

it("reads a time as the style sheet and as the build write it", () => {
  expect([" 140ms", ".14s", "0ms", "0s", ""].map(milliseconds)).toEqual([140, 140, 0, 0, 0]);
});
