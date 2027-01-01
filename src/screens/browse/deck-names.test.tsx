// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const entries = [
  { id: 1n, name: "Kanji" },
  { id: 2n, name: "日本語::文法::N2::助詞" },
];
const getDeckNames = vi.hoisted(() => vi.fn());
vi.mock("@/lib/anki/generated/core", async (original) => ({
  ...(await original<object>()),
  getDeckNames,
  getNotetypeNames: async () => ({ entries: [] }),
}));

import { TagEditor } from "@/components/editor/TagEditor";
import { TooltipProvider } from "@/components/ui";

import { ChangeDeckDialog } from "./dialogs";
import { ScopeBar } from "./ScopeBar";
import { CellContent } from "./Table";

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

  // Active scope pills never shrink below their label + value + chevron in the scrollable bar.
  const inactiveBar = render(<ScopeBar search="" onClause={() => undefined} onSave={() => undefined} flagLabels={undefined} view={null} />);
  const activeBar = render(<ScopeBar search="is:new flag:1 added:7 rated:1" onClause={() => undefined} onSave={() => undefined} flagLabels={undefined} view={null} />);
  expect(activeBar).toContain("group/scope relative inline-flex h-[26px] shrink-0");
  expect(activeBar).not.toContain("group/scope relative inline-flex h-[26px] min-w-0 shrink ");

  // Every scope pop-up keeps the exact same wrapper element whether set or unset (stable Radix anchor on keepOpen toggles).
  expect(inactiveBar.match(/group\/scope/g)).toHaveLength(6);
  expect(activeBar.match(/group\/scope/g)).toHaveLength(6);

  // Every scope trigger and clear button keeps a visible focus style, and the scroll container fills the 36px bar height.
  expect(inactiveBar).toContain("flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto");
  const allScopeButtons = [...inactiveBar.matchAll(/<button[^>]*class="([^"]*)"/g), ...activeBar.matchAll(/<button[^>]*class="([^"]*)"/g)].map(([, c]) => c);
  for (const classes of allScopeButtons) {
    if (classes.includes("outline-none")) {
      expect(classes, "button with outline-none must provide a focus-visible ring").toContain("focus-visible:shadow-ring-inset");
    }
  }
});

describe("long hierarchical names everywhere in Browse (B-11)", () => {
  it("renders Deck cells with PathText so the leaf stays whole", () => {
    const html = renderToString(<CellContent columnKey="deck" text="日本語::文法::N2::助詞" end={false} />);
    expect(html).toContain("flex-wrap-reverse");
    expect(html).toContain('title="日本語::文法::N2::助詞"');
    expect(html).toContain(">助詞</span>");
  });

  it("renders Tags cells with PathText separated by 8px", () => {
    const html = renderToString(<CellContent columnKey="noteTags" text="日本語::文法::N2::助詞 敬語::謙譲語" end={false} />);
    expect(html).toContain("gap-2");
    expect(html.match(/flex-wrap-reverse/g)).toHaveLength(2);
    expect(html).toContain(">助詞</span>");
    expect(html).toContain(">謙譲語</span>");
  });

  it("uses PathText for TagEditor chips and suggestions", () => {
    const html = renderToString(<TagEditor tags={["日本語::文法::N2::助詞"]} onChange={() => undefined} />);
    expect(html).toContain("flex-wrap-reverse");
    expect(html).toContain(">助詞</span>");

    const source = readFileSync(resolve(import.meta.dirname, "../../components/editor/TagEditor.tsx"), "utf8");
    expect(source).toContain("PathText");
    expect(source).not.toContain("function TagText");
  });

  it("uses PathText in Change Deck, Find Duplicates, Preview and Add history", () => {
    const dialogsSource = readFileSync(resolve(import.meta.dirname, "dialogs.tsx"), "utf8");
    expect(dialogsSource).toContain("ChooserList");
    expect(dialogsSource).toContain("hierarchical");

    const dupesSource = readFileSync(resolve(import.meta.dirname, "FindDuplicates.tsx"), "utf8");
    expect(dupesSource).toContain("<PathText");

    const previewSource = readFileSync(resolve(import.meta.dirname, "Preview.tsx"), "utf8");
    expect(previewSource).toContain("<PathText");

    const addSource = readFileSync(resolve(import.meta.dirname, "../add/AddScreen.tsx"), "utf8");
    expect(addSource).toContain("<PathText");
  });
});
