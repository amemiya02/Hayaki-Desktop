// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Drawing on a server starts no effects. They are kept, for those that listen for keys to be started below. */
const effects = vi.hoisted(() => [] as (() => void)[]);
vi.mock("react", async (original) => ({ ...(await original<object>()), useEffect: (effect: () => void) => void effects.push(effect) }));
// The screen the window is drawn with: the real one brings an editor, which cannot load without a page.
vi.mock("@/screens/Study", () => ({ StudyScreen: () => null }));
vi.mock("@/shell/PluginHost", () => ({ PluginHost: () => null }));
vi.mock("@/shell/Sync", () => ({ useSyncAction: () => ({ run: () => undefined, dialogs: null }) }));
vi.mock("@/shell/window-bridge", async (original) => ({ ...(await original<object>()), openAddWindow: () => undefined }));

import { useNav } from "@/lib/nav";
import { clampSidebarWidth, SIDEBAR_DEFAULT } from "@/lib/prefs";
import { keys } from "@/lib/queries";
import { useApp } from "@/lib/session-store";
import { usePalette } from "@/shell/palette";
import { useShortcutsSheet } from "@/shell/ShortcutsSheet";

import html from "../index.html?raw";
import css from "./styles/app.css?raw";
import { App, BootFrame } from "./App";

/** What is on the page, by its attributes. */
let page: Record<string, string>[] = [];
const listeners: ((e: object) => void)[] = [];

beforeAll(() => {
  vi.stubGlobal("window", { innerWidth: 1280, addEventListener: (type: string, listener: (e: object) => void) => type === "keydown" && listeners.push(listener) });
  // Drawn on a server, a store is what it was at first.
  Object.assign(useApp.getInitialState(), { status: "ready" });
  Object.assign(useNav.getInitialState(), { route: { name: "study", deckId: 1n } });
  const client = new QueryClient();
  client.setQueryData(keys.currentDeck, { id: 1n, name: "Kanji" });
  renderToString(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  for (const effect of effects) if (String(effect).includes('"keydown"')) effect();

  const matches = (element: Record<string, string>, selector: string) =>
    (!selector.endsWith(":focus") || ":focus" in element) && [...selector.matchAll(/\[([\w-]+)=([\w-]+)\]/g)].every(([, name, value]) => element[name] === value);
  vi.stubGlobal("document", { querySelector: (list: string) => page.find((element) => list.split(", ").some((selector) => matches(element, selector))) ?? null });
});
afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  page = [];
});

/** Whether the window did something for the key. */
function press(key: string, mods: { ctrlKey?: boolean } = {}): boolean {
  useNav.setState({ route: { name: "stats" } });
  usePalette.getState().hide();
  useShortcutsSheet.getState().hide();
  const event = { key, code: "", target: null, defaultPrevented: false, preventDefault: () => void (event.defaultPrevented = true), stopPropagation: () => undefined, ...mods };
  for (const listener of listeners) listener(event);
  return event.defaultPrevented;
}

const LETTERS = ["d", "a", "b", "t", "T", "s", "y", "/", "?"];

it("goes to an area, adds, studies, syncs and helps on one key", () => {
  expect(LETTERS.filter((key) => press(key))).toEqual(LETTERS);
});

it.each([
  ["a menu, such as the sections of Deck Options", { role: "menu", "data-state": "open" }],
  ["the list of a pop-up field", { role: "listbox", "data-state": "open" }],
  ["a dialog or a pop-up", { role: "dialog", "data-state": "open" }],
])("leaves those keys to %s while it is open", (_, open) => {
  page = [open];
  expect(LETTERS.filter((key) => press(key))).toEqual([]);
});

it("keeps them beside a list that is part of the page, such as a Note Type's Fields", () => {
  page = [{ role: "listbox" }];
  expect(LETTERS.filter((key) => press(key))).toEqual(LETTERS);
});

it("leaves them to a closed pop-up field that has the focus, which picks by them as well", () => {
  const field = { role: "combobox", "data-state": "closed" };
  page = [{ ...field, ":focus": "" }];
  expect(LETTERS.filter((key) => press(key))).toEqual([]);
  page = [field];
  expect(LETTERS.filter((key) => press(key)), "with the focus elsewhere").toEqual(LETTERS);
});

it("F1 opens the shortcuts as well, over a pop-up field that has the focus but over nothing that is open", () => {
  page = [{ role: "combobox", "data-state": "closed", ":focus": "" }];
  expect([press("F1"), useShortcutsSheet.getState().open]).toEqual([true, true]);
  for (const role of ["dialog", "menu", "listbox"]) {
    page = [{ role, "data-state": "open" }];
    expect([press("F1"), useShortcutsSheet.getState().open], role).toEqual([false, false]);
  }
});

it("F1 closes the shortcuts again, which are a dialog themselves", () => {
  press("F1");
  page = [{ role: "dialog", "data-state": "open" }];
  for (const listener of listeners) listener({ key: "F1", target: null, preventDefault: () => undefined });
  expect(useShortcutsSheet.getState().open).toBe(false);
});

it.each([
  ["a menu", { role: "menu", "data-state": "open" }],
  ["a pop-up field that has the focus", { role: "combobox", "data-state": "closed", ":focus": "" }],
])("still hears chords over %s, which has no use for them", (_, element) => {
  page = [element];
  expect([press("e", { ctrlKey: true }), press("k", { ctrlKey: true })]).toEqual([true, true]);
});

describe("the window before the app is there", () => {
  it("has in index.html what the app then draws, so nothing moves when it does", () => {
    const inPage = html.slice(html.indexOf('<div id="root">') + '<div id="root">'.length, html.indexOf("</body>"));
    const frame = inPage.slice(0, inPage.lastIndexOf("</div>")).replace(/>\s+</g, "><").trim();
    expect(frame).toBe(renderToStaticMarkup(<BootFrame />).replace(/ style="[^"]*"/, ""));
  });

  /** What the script in the head makes of the stored preferences. */
  function start(state: object, search = ""): { sidebar?: string; bare?: boolean } {
    const found: { sidebar?: string; bare?: boolean } = {};
    const element = {
      dataset: {},
      classList: { toggle: () => undefined },
      style: { setProperty: (name: string, value: string) => name === "--boot-sidebar" && (found.sidebar = value) },
      toggleAttribute: (_: string, on: boolean) => (found.bare = on),
    };
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
    const stored = { getItem: (key: string) => (key === "hayaki.prefs" ? JSON.stringify({ state }) : null) };
    new Function("localStorage", "matchMedia", "document", "navigator", "location", script)(
      stored,
      () => ({ matches: false }),
      { documentElement: element },
      { userAgent: "" },
      { search },
    );
    return found;
  }

  it("gives the sidebar the width it was left with", () => {
    for (const sidebarWidth of [undefined, 0.5, 200, 233.4, 300, 999]) expect(start({ sidebarWidth }).sidebar).toBe(`${clampSidebarWidth(sidebarWidth ?? SIDEBAR_DEFAULT)}px`);
    expect(start({ sidebarWidth: 300, sidebarCollapsed: true }).sidebar).toBe("0px");
    expect(start({ sidebarWidth: 0 }).sidebar, "hidden by version 1").toBe("0px");
  });

  it("is the main window's alone", () => {
    expect([start({}).bare, start({}, "?window=settings&pane=sync").bare]).toEqual([false, true]);
    // The rule that leaves it out must win over the frame's own `flex`, a utility: no layer may hold it.
    const before = css.slice(0, css.indexOf("\n:root[data-no-boot-frame] [data-boot-frame] {\n  display: none;"));
    expect(before.length, "the rule in app.css").toBeLessThan(css.length - 1);
    expect(before.split("{").length, "blocks still open before it").toBe(before.split("}").length);
  });
});
