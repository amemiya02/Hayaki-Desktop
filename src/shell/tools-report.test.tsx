// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StateCreator } from "zustand";

const { core, invoke, toast } = vi.hoisted(() => ({
  core: {
    checkDatabase: vi.fn(),
    checkMedia: vi.fn(),
    getEmptyCards: vi.fn(),
    trashMediaFiles: vi.fn(),
    addNoteTags: vi.fn(),
    emptyTrash: vi.fn(),
    restoreTrash: vi.fn(),
    removeCards: vi.fn(),
  },
  invoke: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn() },
}));

vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => false }));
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
  Button: ({ children, variant = "secondary", size = "md" }: { children: ReactNode; variant?: string; size?: string }) => (
    <button data-variant={variant} data-size={size}>
      {children}
    </button>
  ),
}));

import { EmptyCardsReportSchema } from "@/lib/anki/proto/anki/card_rendering_pb";
import { CheckMediaResponseSchema } from "@/lib/anki/proto/anki/media_pb";
import { resetQueries } from "@/lib/queries";

import { checkDatabase, checkMedia, emptyCards, parseEmptyCardsReport, ToolsHost } from "./Tools";

const settled = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  resetQueries();
  core.checkDatabase.mockReset().mockResolvedValue({ problems: [] });
  core.checkMedia.mockReset();
  core.getEmptyCards.mockReset();
  invoke.mockReset().mockResolvedValue(0);
  toast.error.mockReset();
});

describe("ReportDialog (T-07)", () => {
  it("gives each tool its own busy message and keeps a 520px dialog with >=132px body", async () => {
    core.checkMedia.mockReturnValue(new Promise(() => {}));
    void checkMedia();
    await settled();
    const mediaBusy = renderToStaticMarkup(<ToolsHost />);
    expect(mediaBusy).toContain('data-width="520"');
    expect(mediaBusy).toContain("min-h-[132px]");
    expect(mediaBusy).toContain("Checking the media folder…");
    expect(mediaBusy).not.toContain("database-check-checking-integrity");

    core.getEmptyCards.mockReturnValue(new Promise(() => {}));
    void emptyCards();
    await settled();
    const emptyBusy = renderToStaticMarkup(<ToolsHost />);
    expect(emptyBusy).toContain("Looking for empty Cards…");
    expect(emptyBusy).not.toContain("database-check-checking-integrity");
  });

  it("renders Check Media findings as rows with 28px secondary actions, Details toggle, and secondary Close", async () => {
    core.checkMedia.mockResolvedValue(
      create(CheckMediaResponseSchema, {
        unused: ["a.png", "b.png"],
        missing: ["c.mp3"],
        missingMediaNotes: [10n],
        haveTrash: true,
        report: "Unused: a.png\nUnused: b.png\nMissing: c.mp3",
      }),
    );
    await checkMedia();
    const html = renderToStaticMarkup(<ToolsHost />);
    expect(html).toContain('data-width="520"');
    expect(html).toContain("Unused files");
    expect(html).toContain("Missing files");
    expect(html).toContain("Trash");
    expect(html).toContain("media-check-delete-unused…");
    expect(html).toContain("Tag Notes");
    expect(html).toContain("Empty");
    expect(html).toContain("Restore");
    expect(html).toContain("Details");
    // Close is never primary
    expect(html).toContain('<footer><button data-variant="secondary" data-size="md">Close</button></footer>');
  });

  it("renders Empty Cards per Note Type with counts, keep-Notes switch, Details, and secondary Close", async () => {
    const report = create(EmptyCardsReportSchema, {
      report:
        "<div><b>Empty cards for Basic:</b></div><ol><li class=allempty>[anki:nid:1] 1 of 1 cards empty (Card 1).</li></ol>" +
        "<div><b>Empty cards for Cloze:</b></div><ol><li class=>[anki:nid:2] 2 of 3 cards empty (Cloze 2, 3).</li></ol>",
      notes: [
        { noteId: 1n, cardIds: [11n], willDeleteNote: true },
        { noteId: 2n, cardIds: [21n, 22n], willDeleteNote: false },
      ],
    });
    core.getEmptyCards.mockResolvedValue(report);
    await emptyCards();
    const html = renderToStaticMarkup(<ToolsHost />);
    expect(html).toContain("Basic");
    expect(html).toContain("Cloze");
    expect(html).toContain('role="switch"');
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("Details");
    expect(html).toContain('<button data-variant="secondary" data-size="md">Close</button>');
  });

  it("keeps the dialog open in a failed state with CircleX danger styling when a tool fails", async () => {
    core.checkDatabase.mockRejectedValue(new Error("database is locked"));
    await checkDatabase();
    const dbFail = renderToStaticMarkup(<ToolsHost />);
    expect(dbFail).toContain("text-danger");
    expect(dbFail).toContain("selectable");
    expect(dbFail).toContain("database is locked");
    expect(dbFail).toContain('<button data-variant="secondary" data-size="md">Close</button>');

    core.checkMedia.mockRejectedValue(new Error("permission denied"));
    await checkMedia();
    const mediaFail = renderToStaticMarkup(<ToolsHost />);
    expect(mediaFail).toContain("text-danger");
    expect(mediaFail).toContain("permission denied");

    core.getEmptyCards.mockRejectedValue(new Error("corrupt template"));
    await emptyCards();
    const emptyFail = renderToStaticMarkup(<ToolsHost />);
    expect(emptyFail).toContain("text-danger");
    expect(emptyFail).toContain("corrupt template");
  });

  it("parses EmptyCardsReport HTML into per-Note-Type groups and clean plain text", () => {
    const parsed = parseEmptyCardsReport(
      "<div><b>Empty cards for Basic &amp; Reversed:</b></div><ol><li class=allempty>[anki:nid:1] 2 of 2 cards empty (Card 1, Card 2).</li></ol>",
      [{ noteId: 1n, cardIds: [10n, 11n] }],
    );
    expect(parsed.groups).toEqual([{ notetype: "Basic & Reversed", cards: 2 }]);
    expect(parsed.plain).toContain("Empty cards for Basic & Reversed:");
    expect(parsed.plain).not.toContain("<div>");
  });
});
