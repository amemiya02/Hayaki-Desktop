// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Layout of the Browse screen, kept on this computer like Anki's window geometry. */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { tr } from "@/lib/i18n";

import type { Mode } from "./config";
import { clampZoom, type LayoutMode } from "./layout";

/** The editor pane never narrows below this. */
export const EDITOR_MIN = 260;
/** The inspector's width on first use (DESIGN.md › Layout) and after a double-click on its edge. */
export const INSPECTOR_DEFAULT = 360;
export const INSPECTOR_MAX = 720;

interface BrowseLayout {
  /** Whether the Note editor, Browse's inspector, is shown (⌥⌘I). */
  inspectorOpen: boolean;
  /** The inspector's preferred width in pixels, beside the table. */
  inspectorWidth: number;
  /** Height of the editor pane as a fraction of the body, when it sits below the table. */
  editorFractionBelow: number;
  /** Editor beside the table, below it, or by the window's shape. */
  layout: LayoutMode;
  /** Table zoom, 1 being normal. */
  zoom: number;
  /** Column widths in pixels, per mode and column key. */
  widths: Record<Mode, Record<string, number>>;
  setInspectorOpen(open: boolean): void;
  setInspectorWidth(width: number): void;
  setEditorFractionBelow(fraction: number): void;
  setLayout(layout: LayoutMode): void;
  setZoom(zoom: number): void;
  setWidth(mode: Mode, key: string, width: number): void;
}

/** The longest texts of the columns that show a date. A new Card's Due is its position; brackets mean suspended or buried. */
const DATED: Record<string, () => string[]> = {
  cardDue: () => ["(0000-00-00)", `(${tr("statistics-due-for-new-card", { number: "00000" })})`, tr("browsing-filtered")],
  cardMod: () => ["0000-00-00 @ 00:00"],
  noteCrt: () => ["0000-00-00 @ 00:00"],
  noteMod: () => ["0000-00-00 @ 00:00"],
};

export const useBrowseLayout = create<BrowseLayout>()(
  persist(
    (set) => ({
      inspectorOpen: true,
      inspectorWidth: INSPECTOR_DEFAULT,
      editorFractionBelow: 0.5,
      layout: "auto",
      zoom: 1,
      widths: { cards: {}, notes: {} },
      setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
      setInspectorWidth: (width) => set({ inspectorWidth: Math.round(Math.min(INSPECTOR_MAX, Math.max(EDITOR_MIN, width))) }),
      setEditorFractionBelow: (fraction) => set({ editorFractionBelow: Math.min(0.8, Math.max(0.2, fraction)) }),
      setLayout: (layout) => set({ layout }),
      setZoom: (zoom) => set({ zoom: clampZoom(zoom) }),
      setWidth: (mode, key, width) =>
        set((s) => ({ widths: { ...s.widths, [mode]: { ...s.widths[mode], [key]: Math.round(width) } } })),
    }),
    {
      name: "hayaki.browse",
      version: 4,
      // Version 2 narrowed the default sort-field and Deck columns; widths still at the old defaults follow.
      // Version 3 dropped the filter column and sized the editor in pixels, as an inspector.
      // Version 4 made the date columns as wide as their text.
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<BrowseLayout> & { filtersOpen?: unknown; editorFraction?: unknown };
        if (version < 3) {
          delete state.filtersOpen;
          delete state.editorFraction;
          state.inspectorOpen = true;
          state.inspectorWidth = INSPECTOR_DEFAULT;
        }
        if (version < 4 && state.widths) {
          const old: Record<string, number> = { cardDue: 100, cardMod: 100, noteCrt: 100, noteMod: 100 };
          if (version < 2) Object.assign(old, { noteFld: 240, question: 240, answer: 240, deck: 170, noteTags: 170 });
          for (const mode of ["cards", "notes"] as const) {
            const widths: Record<string, number> = { ...(state.widths[mode] ?? {}) };
            for (const [key, value] of Object.entries(old)) if (widths[key] === value) delete widths[key];
            state.widths = { ...state.widths, [mode]: widths };
          }
        }
        return state as BrowseLayout;
      },
    },
  ),
);

const WIDE = new Set(["noteFld", "question", "answer"]);
const NARROW = new Set(["cardEase", "cardReps", "cardLapses", "cardIvl", "originalPosition", "difficulty", "stability", "retrievability"]);

const measured = new Map<string, number>();

/** A date column's width: its longest text in the cells' type, whatever the language and the font, and their padding. */
function datedWidth(key: string): number {
  let width = measured.get(key);
  if (width === undefined) {
    const type = document.createElement("canvas").getContext("2d")!;
    type.font = `13px ${getComputedStyle(document.body).fontFamily}`;
    width = Math.ceil(Math.max(...DATED[key]().map((text) => type.measureText(text).width))) + 24;
    measured.set(key, width);
  }
  return width;
}

export function defaultWidth(key: string): number {
  if (key in DATED) return datedWidth(key);
  if (WIDE.has(key)) return 180;
  if (NARROW.has(key)) return 92;
  if (key === "deck" || key === "noteTags") return 160;
  if (key === "template" || key === "note") return 104;
  return 100;
}

export const MIN_WIDTH = 56;

/**
 * Column tracks. Only the sort-field column (Anki's `noteFld`, or the
 * question when it is hidden) takes the spare width, so Deck, due and the
 * other fixed columns keep their size at every window width.
 */
export function gridTemplate(columns: string[], widths: number[]): string {
  let flex = columns.indexOf("noteFld");
  if (flex < 0) flex = columns.indexOf("question");
  if (flex < 0) flex = columns.length - 1;
  return widths.map((w, i) => (i === flex ? `minmax(${w}px,1fr)` : `${w}px`)).join(" ");
}

/**
 * The inspector's width in pixels. It keeps the chosen width while the table
 * still fits its columns beside it; in a narrower window it yields down to
 * its minimum, so the table's fixed columns (Deck, due) stay whole.
 */
export function inspectorWidthFor(bodyWidth: number, preferred: number, tableNeed: number): number {
  return Math.max(EDITOR_MIN, Math.min(preferred, bodyWidth - tableNeed));
}

/** The current row's Card, for actions outside the screen (the command palette's Card Info). */
export const useBrowseCurrent = create<{ cardId: bigint | null }>(() => ({ cardId: null }));
