// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stored = new Map<string, string>();

/** The layout as a new version of the app reads it from what an older one kept. */
async function openedWith(version: number, state: object) {
  stored.set("hayaki.browse", JSON.stringify({ version, state }));
  vi.resetModules();
  return (await import("./store")).useBrowseLayout.getState();
}

beforeEach(() => vi.stubGlobal("window", { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) } }));
afterEach(() => vi.unstubAllGlobals());

it("lets a date column that still has the old default width take the new one", async () => {
  const layout = await openedWith(3, { inspectorOpen: false, inspectorWidth: 420, zoom: 1.2, widths: { cards: { cardDue: 100, deck: 210 }, notes: { cardDue: 100, noteMod: 100 } } });
  expect(layout.widths).toEqual({ cards: { deck: 210 }, notes: {} });
  expect(layout, "the rest stays").toMatchObject({ inspectorOpen: false, inspectorWidth: 420, zoom: 1.2 });
});

it("keeps a width the person dragged", async () => {
  const layout = await openedWith(3, { widths: { cards: { cardDue: 101, noteFld: 100, cardIvl: 100 }, notes: { cardDue: 88 } } });
  expect(layout.widths).toEqual({ cards: { cardDue: 101, noteFld: 100, cardIvl: 100 }, notes: { cardDue: 88 } });
});
