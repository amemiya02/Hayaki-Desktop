// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StateCreator } from "zustand";

const { core, invoke, save, toast } = vi.hoisted(() => ({
  core: {
    getDeckNames: vi.fn(),
    exportAnkiPackage: vi.fn(),
    exportNoteCsv: vi.fn(),
    exportCardCsv: vi.fn(),
  },
  invoke: vi.fn(),
  save: vi.fn(),
  toast: { loading: vi.fn(() => "t1"), success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => false }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save }));
vi.mock("sonner", () => ({ toast }));
vi.mock("zustand", async (original) => {
  const zustand = await original<typeof import("zustand")>();
  const bind = (initial: StateCreator<object>) => {
    const store = zustand.createStore(initial);
    store.getInitialState = store.getState;
    return Object.assign((select: (state: object) => unknown) => zustand.useStore(store, select), store);
  };
  return { ...zustand, create: (initial?: StateCreator<object>) => (initial ? bind(initial) : bind) };
});
vi.mock("@/components/ui", async (original) => ({
  ...(await original<object>()),
  Dialog: ({ open, title, children, footer, width }: Record<string, ReactNode>) =>
    open ? (
      <section data-width={String(width)} title={String(title)}>
        <main>{children}</main>
        <footer>{footer}</footer>
      </section>
    ) : null,
}));

import { ExportDialog, useExport } from "./ExportDialog";

function renderExport(decks: { id: bigint; name: string }[] = [], initialFormat?: "apkg" | "colpkg" | "notes" | "cards") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["deckNames"], { entries: decks });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ExportDialog initialFormat={initialFormat} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useExport.setState({ open: false, deckId: null, noteIds: null });
});

describe("ExportDialog (T-06)", () => {
  it("renders 500px dialog with File and Include groups, 260px controls, PathText for nested Decks, Switch rows, and Export… primary", () => {
    useExport.getState().show(2n);
    const html = renderExport([
      { id: 1n, name: "Default" },
      { id: 2n, name: "日本語::文法::N2" },
    ]);
    expect(html).toContain('data-width="500"');
    // File & Include groups (SettingsSection inDialog -> h3 + rounded-[10px]) with full-width File note
    expect(html).toContain(">File<");
    expect(html).toContain(">Include<");
    expect(html).toContain("rounded-[10px]");
    expect(html).toContain("max-w-[560px] text-pretty text-caption text-ink-2 mx-0");
    // 260px format control & PathText for nested Deck
    expect(html).toContain("w-[260px]");
    expect(html).toContain("flex-wrap-reverse");
    expect(html).toContain("N2");
    // Switch rows (role="switch") and no checkboxes
    expect(html).toContain('role="switch"');
    expect(html).not.toContain('type="checkbox"');
    // Only apkg options shown (not plain-text options)
    expect(html).toContain("exporting-include-scheduling-information");
    expect(html).toContain("exporting-include-deck-configs");
    expect(html).toContain("exporting-include-media");
    expect(html).not.toContain("exporting-include-html-and-media-references");
    expect(html).not.toContain("exporting-include-tags");
    // Footer has Cancel and Export…
    expect(html).toContain("Cancel");
    expect(html).toContain("…");
  });

  it("hides Deck row and non-applicable switches for colpkg, notes, and cards", () => {
    useExport.getState().show();
    const colpkg = renderExport([], "colpkg");
    expect(colpkg).not.toContain("decks-deck");
    expect(colpkg).toContain("exporting-include-media");
    expect(colpkg).not.toContain("exporting-include-scheduling-information");

    const notes = renderExport([], "notes");
    expect(notes).toContain("decks-deck");
    expect(notes).toContain("exporting-include-html-and-media-references");
    expect(notes).toContain("exporting-include-tags");
    expect(notes).toContain("exporting-include-guid");
    expect(notes).not.toContain("exporting-include-media");

    const cards = renderExport([], "cards");
    expect(cards).toContain("exporting-include-html-and-media-references");
    expect(cards).not.toContain("exporting-include-tags");
    expect(cards).not.toContain("exporting-include-media");
  });
});
