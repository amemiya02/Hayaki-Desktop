// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fadeOut, milliseconds } from "./exit-ghost";

/** As much of an element as a picture of it needs. */
class FakeElement {
  isConnected = true;
  inert = false;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  className = "";
  scrollTop = 0;
  scrollLeft = 0;
  fade: { onfinish?: () => void; oncancel?: () => void; cancel: () => void } | null = null;
  constructor(
    public tag: string,
    public own: Record<string, string> = {},
    public children: FakeElement[] = [],
  ) {}
  get attributes() {
    return Object.keys(this.own).map((name) => ({ name }));
  }
  removeAttribute(name: string) {
    delete this.own[name];
  }
  setAttribute(name: string, value: string) {
    this.own[name] = value;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const all = this.children.flatMap((child): FakeElement[] => [child, ...child.querySelectorAll("*")]);
    return selector === "*" ? all : all.filter((each) => selector.split(", ").includes(each.tag));
  }
  cloneNode(): FakeElement {
    const copy = new FakeElement(this.tag, { ...this.own }, this.children.map((child) => child.cloneNode()));
    copy.className = this.className;
    return copy;
  }
  replaceWith(other: FakeElement) {
    Object.assign(this, { tag: other.tag, own: other.own, children: [] });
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
  remove() {
    shown = shown.filter((each) => each !== this);
  }
}

let shown: FakeElement[];
let duration: string;
let now: number;
let frames: (() => void)[];
let hidden: boolean;
let reduced: boolean;

/** The browser draws: whatever waits for the next frame runs first. */
const frame = () => frames.splice(0).forEach((each) => each());

beforeEach(() => {
  shown = [];
  frames = [];
  duration = ".14s";
  now = 1000;
  hidden = false;
  reduced = false;
  vi.stubGlobal("document", {
    documentElement: {},
    get hidden() {
      return hidden;
    },
    body: { append: (each: FakeElement) => shown.push(each) },
    createElement: (tag: string) => new FakeElement(tag),
  });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => duration }));
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("HTMLSelectElement", class {});
});
afterEach(() => vi.unstubAllGlobals());

/** Opens a layer and lets a second go by. */
function open(layer: FakeElement): () => Promise<void> {
  const ref = fadeOut("--dur-quick") as unknown as (element: FakeElement) => () => void;
  const takeBack = ref(layer);
  frame();
  now += 1000;
  return async () => {
    takeBack();
    layer.isConnected = false;
    await Promise.resolve();
  };
}

describe("the picture of a layer that has gone", () => {
  const menu = () =>
    new FakeElement("div", { role: "menu", id: "m1", "data-state": "open", class: "box" }, [
      new FakeElement("div", { role: "menuitemcheckbox", "aria-checked": "true", "aria-labelledby": "m1", "data-state": "checked" }),
      new FakeElement("iframe", { src: "card://1" }),
    ]);

  it("fades where the layer was and goes", async () => {
    const close = open(menu());
    await close();
    expect(shown).toHaveLength(1);
    const [ghost] = shown;
    expect(ghost.style).toMatchObject({ position: "fixed", left: "10px", top: "20px", width: "200px", height: "90px", pointerEvents: "none" });
    expect(ghost.inert).toBe(true);
    ghost.fade!.onfinish!();
    expect(shown).toHaveLength(0);
  });

  it("is not taken for an open layer, and loads nothing again", async () => {
    await open(menu())();
    const [ghost] = shown;
    expect(Object.keys(ghost.own).sort()).toEqual(["aria-hidden", "class"]);
    // How a row is drawn goes by this one.
    expect(ghost.children[0].own).toEqual({ "aria-checked": "true" });
    expect(ghost.children[1].tag).toBe("div");
  });

  it("keeps what was scrolled where it was", async () => {
    const layer = menu();
    layer.children[0].scrollTop = 40;
    await open(layer)();
    expect(shown[0].children[0].scrollTop).toBe(40);
  });

  it("gives way to a layer that opens in the same frame, before it or after", async () => {
    const before = open(menu());
    const ref = fadeOut("--dur-quick") as unknown as (element: FakeElement) => () => void;
    ref(menu());
    await before();
    expect(shown).toHaveLength(0);
    frame();

    await open(menu())();
    expect(shown).toHaveLength(1);
    ref(menu());
    frame();
    expect(shown).toHaveLength(0);
  });

  it.each([
    ["under Reduce Motion", () => (reduced = true)],
    ["in a hidden window", () => (hidden = true)],
    ["before the layer had opened", () => (now -= 950)],
  ])("is not drawn %s", async (_, change) => {
    const close = open(menu());
    change();
    await close();
    expect(shown).toHaveLength(0);
  });

  it("is not drawn when only the ref is given anew", async () => {
    const layer = menu();
    const ref = fadeOut("--dur-quick") as unknown as (element: FakeElement) => () => void;
    const takeBack = ref(layer);
    frame();
    now += 1000;
    takeBack();
    ref(layer);
    await Promise.resolve();
    expect(shown).toHaveLength(0);
  });
});

it("reads a time as the style sheet and as the build write it", () => {
  expect([" 140ms", ".14s", "0ms", "0s", ""].map(milliseconds)).toEqual([140, 140, 0, 0, 0]);
});
