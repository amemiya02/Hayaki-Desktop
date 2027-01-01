// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import type { Route } from "@/lib/nav";

import app from "../App.tsx?raw";
import { bringsToolbarItems, searchesInBrowse } from "./toolbar-routes";

const screens = import.meta.glob<string>(["/src/screens/**/*.tsx", "!/src/**/*.test.tsx"], { query: "?raw", import: "default", eager: true });

/** The screen of each route, from the two switches and the imports of `App.tsx`. */
function screenOf(): Map<Route["name"], string> {
  const body = app.slice(app.indexOf("function Screen("), app.indexOf("/** Settings and Add are windows;"));
  const found = new Map<Route["name"], string>();
  let names: string[] = [];
  for (const [, name, component] of body.matchAll(/case "([\w-]+)":|<(\w+Screen)\b/g)) {
    if (name) names.push(name);
    else {
      for (const each of names) found.set(each as Route["name"], component);
      names = [];
    }
  }
  return found;
}

/** Whether a screen's own files put items into the toolbar. */
function fills(component: string): boolean {
  const path = new RegExp(`\\b${component}\\b[^;\\n]*"@/(screens/[\\w/-]+)"|const ${component} = loadedLater\\(\\(\\) => import\\("@/(screens/[\\w/-]+)"\\)`).exec(app);
  const module = path?.[1] ?? path?.[2];
  if (!module) throw new Error(`no import of ${component}`);
  // A module that is a folder is its index: the folder's other screens are named beside it.
  const own = screens[`/src/${module}.tsx`] ?? "";
  const files = own ? [own] : Object.entries(screens).filter(([file]) => file.startsWith(`/src/${module}/`)).map(([, text]) => text);
  if (files.length === 0) throw new Error(`no file for ${module}`);
  return files.some((text) => text.includes("<ToolbarItems"));
}

describe("the toolbar of a route", () => {
  const found = screenOf();

  it("knows every route's screen", () => {
    expect(found.size).toBeGreaterThan(12);
    expect(found.get("browse")).toBe("BrowseScreen");
    expect(found.get("deck")).toBe("DecksScreen");
  });

  it("holds the page's own items or the default ones, never both and never neither", () => {
    const own = [...found].filter(([name]) => bringsToolbarItems({ name } as Route)).map(([name]) => name);
    const filled = [...found].filter(([, component]) => fills(component)).map(([name]) => name);
    expect(own).toEqual(filled);
  });

  it("has a search for ⌘F on each of them, or opens Browse for it", () => {
    for (const name of ["decks", "browse", "stats", "deck-options"] as const) expect(searchesInBrowse({ name } as Route), name).toBe(false);
    // Here the toolbar's own search field hears it.
    expect(searchesInBrowse({ name: "plugin", pluginId: "a", panelId: "b" })).toBe(false);
    // And here there is none, so the search is Browse's.
    expect(searchesInBrowse({ name: "plugins" })).toBe(true);
    expect(searchesInBrowse({ name: "change-notetype", noteIds: [1n] })).toBe(true);
  });
});
