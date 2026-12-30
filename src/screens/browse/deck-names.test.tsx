// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

const entries = [
  { id: 1n, name: "Kanji" },
  { id: 2n, name: "Vocabulary" },
];
const getDeckNames = vi.hoisted(() => vi.fn());
vi.mock("@/lib/anki/generated/core", async (original) => ({
  ...(await original<object>()),
  getDeckNames,
  getNotetypeNames: async () => ({ entries: [] }),
}));

import { TooltipProvider } from "@/components/ui";

import { ChangeDeckDialog } from "./dialogs";
import { ScopeBar } from "./ScopeBar";

it("Change Deck opens beside the scope bar, which lists the Decks in its own way", async () => {
  getDeckNames.mockImplementation(async () => ({ entries }));
  const client = new QueryClient();
  const render = (element: ReactNode) =>
    renderToString(
      <QueryClientProvider client={client}>
        <TooltipProvider>{element}</TooltipProvider>
      </QueryClientProvider>,
    );
  // Rendering on the server starts no reads, so the ones it asked for are made here.
  const read = () => Promise.all(client.getQueryCache().getAll().map((query) => query.fetch()));

  const scopeBar = <ScopeBar search="" onClause={() => undefined} onSave={() => undefined} flagLabels={undefined} view={null} />;
  const dialog = <ChangeDeckDialog about="" onClose={() => undefined} onSubmit={async () => undefined} />;
  render(scopeBar);
  await read();
  render(dialog);
  await read();
  render(scopeBar);
  render(dialog);
  // The bar filters by any Deck; Cards cannot be moved into a filtered one.
  expect(new Set(getDeckNames.mock.calls.map(([request]) => request.includeFiltered))).toEqual(new Set([true, false]));
});
