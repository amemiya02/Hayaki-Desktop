// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Where the editor sits, how large the table is drawn, and how columns share its width. */
import { tr } from "@/lib/i18n";

import type { Mode } from "./config";

export type LayoutMode = "auto" | "vertical" | "horizontal";

/** Anki's Auto layout puts the editor below the table in a window taller than it is wide. */
export function editorBelow(mode: LayoutMode, width: number, height: number): boolean {
  if (mode === "vertical") return true;
  if (mode === "horizontal") return false;
  return height > 0 && width / height < 1;
}

export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 2;
const ZOOM_STEP = 0.1;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(zoom * 100) / 100));
}

/** One step in or out; `0` goes back to the normal size. */
export function stepZoom(zoom: number, direction: 1 | -1 | 0): number {
  return direction === 0 ? 1 : clampZoom(zoom + direction * ZOOM_STEP);
}

/* ------------------------------ Columns ------------------------------ */

export const MIN_WIDTH = 56;

const WIDE = new Set(["noteFld", "question", "answer"]);
const NUMERIC = new Set(["cardEase", "cardReps", "cardLapses", "cardIvl", "originalPosition", "difficulty", "stability", "retrievability"]);

/** The longest texts of the columns that show a date. A new Card's Due is its position; brackets mean suspended or buried. */
const DATED: Record<string, () => string[]> = {
  cardDue: () => ["(0000-00-00)", `(${tr("statistics-due-for-new-card", { number: "00000" })})`, tr("browsing-filtered")],
  cardMod: () => ["0000-00-00 @ 00:00"],
  noteCrt: () => ["0000-00-00 @ 00:00"],
  noteMod: () => ["0000-00-00 @ 00:00"],
};

const measured = new Map<string, number>();

/** A date column's width: its longest text in the cells' type, whatever the language and the font, plus its padding. */
function datedWidth(key: string, zoom = 1): number {
  if (typeof document === "undefined") return Math.ceil((key === "cardDue" ? 132 : 148) * zoom) + 28;
  const family = getComputedStyle(document.body).fontFamily;
  const cacheKey = `${key}:${zoom}:${family}`;
  let width = measured.get(cacheKey);
  if (width === undefined) {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return Math.ceil((key === "cardDue" ? 132 : 148) * zoom) + 28;
    ctx.font = `${13 * zoom}px ${family}`;
    // 28px covers first-column padding (16 + 12) so a date is never cut in any slot.
    width = Math.ceil(Math.max(...DATED[key]().map((text) => ctx.measureText(text).width))) + 28;
    measured.set(cacheKey, width);
  }
  return width;
}

export function defaultWidth(key: string, zoom = 1): number {
  if (key in DATED) return datedWidth(key, zoom);
  if (WIDE.has(key)) return 180;
  if (NUMERIC.has(key)) return 92;
  if (key === "deck" || key === "noteTags") return 160;
  if (key === "template" || key === "note") return 104;
  return 100;
}

/** Dates and text start-align; counts, percentages and intervals end-align with tabular figures. */
export function columnAlignment(key: string, mode: Mode): "start" | "end" {
  if (NUMERIC.has(key) || (key === "template" && mode === "notes")) return "end";
  return "start";
}

const GROW_CAPS: Record<string, number> = {
  deck: 320,
  noteTags: 320,
  note: 320,
  template: 200,
  question: 320,
  answer: 320,
};

const SHRINK_FLOORS: Record<string, number> = {
  noteFld: 140,
  question: 140,
  answer: 140,
  deck: 120,
  noteTags: 120,
  note: 88,
  template: 76,
};

/** Distributes an integer `amount` across `indices` proportionally to `weights`, bounded by `caps`. */
function distribute(indices: number[], weights: number[], caps: number[], amount: number): number[] {
  const added = indices.map(() => 0);
  let left = amount;
  let active = indices.map((_, k) => k).filter((k) => caps[k] > 0 && weights[k] > 0);
  while (left > 0 && active.length > 0) {
    const totalWeight = active.reduce((s, k) => s + weights[k], 0);
    let cappedAny = false;
    const raw = active.map((k) => (left * weights[k]) / totalWeight);
    for (let j = 0; j < active.length; j++) {
      const k = active[j];
      if (raw[j] >= caps[k] - added[k]) {
        const room = caps[k] - added[k];
        added[k] += room;
        left -= room;
        cappedAny = true;
      }
    }
    if (cappedAny) {
      active = active.filter((k) => added[k] < caps[k]);
      continue;
    }
    // No column hits its cap: allocate integer floors, then hand out remainders by largest fraction.
    const floors = raw.map((v) => Math.floor(v));
    let used = 0;
    for (let j = 0; j < active.length; j++) {
      added[active[j]] += floors[j];
      used += floors[j];
    }
    let rem = left - used;
    const order = active
      .map((k, j) => ({ k, frac: raw[j] - floors[j] }))
      .sort((a, b) => b.frac - a.frac);
    for (const { k } of order) {
      if (rem <= 0) break;
      if (added[k] < caps[k]) {
        added[k] += 1;
        rem -= 1;
      }
    }
    left = rem;
    break;
  }
  return added;
}

/**
 * Pixel widths for every visible column (DESIGN.md › Layout). Widths a person
 * dragged stay fixed. Spare room goes to the sort field up to 420px, then to
 * Deck, Tags, Note Type, Card Type, Question and Answer in proportion up to
 * their caps (320px; Card Type 200px), then the rest to the sort field. When
 * room is short, flexible columns shrink down to their floors while dated
 * columns keep their full date width, after which the table scrolls sideways.
 */
export function columnWidths(
  columns: string[],
  dragged: Partial<Record<string, number>>,
  available: number,
  baseWidth: (key: string) => number = defaultWidth,
): number[] {
  const bases = columns.map((key) => baseWidth(key));
  const pinned = columns.map((key) => dragged[key] !== undefined);
  const widths = columns.map((key, i) => (pinned[i] ? Math.round(dragged[key]!) : Math.round(bases[i])));
  const target = Math.floor(available);
  if (target <= 0 || columns.length === 0) return widths;

  const total = widths.reduce((a, b) => a + b, 0);
  if (target > total) {
    let extra = target - total;
    const sf = columns.indexOf("noteFld");
    if (sf >= 0 && !pinned[sf] && widths[sf] < 420) {
      const give = Math.min(extra, 420 - widths[sf]);
      widths[sf] += give;
      extra -= give;
    }
    if (extra > 0) {
      const second = columns.map((key, i) => (!pinned[i] && key in GROW_CAPS ? i : -1)).filter((i) => i >= 0);
      if (second.length > 0) {
        const caps = second.map((i) => Math.max(0, GROW_CAPS[columns[i]] - widths[i]));
        const weights = second.map((i) => bases[i]);
        const added = distribute(second, weights, caps, extra);
        second.forEach((colIndex, j) => {
          widths[colIndex] += added[j];
          extra -= added[j];
        });
      }
    }
    if (extra > 0) {
      // Rest goes back to sort field, or to the first unpinned flexible column if sort field is hidden/dragged.
      let sink = sf >= 0 && !pinned[sf] ? sf : -1;
      if (sink < 0) sink = columns.findIndex((key, i) => !pinned[i] && (key === "question" || key === "answer"));
      if (sink < 0) sink = columns.findIndex((key, i) => !pinned[i] && key in GROW_CAPS);
      if (sink >= 0) widths[sink] += extra;
    }
  } else if (target < total) {
    const deficit = total - target;
    const shrinkable: number[] = [];
    const slacks: number[] = [];
    columns.forEach((key, i) => {
      if (pinned[i] || key in DATED) return;
      const floor = SHRINK_FLOORS[key];
      if (floor === undefined) return;
      const slack = Math.max(0, widths[i] - floor);
      if (slack > 0) {
        shrinkable.push(i);
        slacks.push(slack);
      }
    });
    if (shrinkable.length > 0) {
      const taken = distribute(shrinkable, slacks, slacks, deficit);
      shrinkable.forEach((colIndex, j) => {
        widths[colIndex] -= taken[j];
      });
    }
  }
  return widths;
}

function flexTemplate(columns: string[], widths: number[]): string {
  let flex = columns.indexOf("noteFld");
  if (flex < 0) flex = columns.indexOf("question");
  if (flex < 0) flex = columns.length - 1;
  return widths.map((w, i) => (i === flex ? `minmax(${w}px,1fr)` : `${w}px`)).join(" ");
}

export function gridTemplate(columns: string[], widths: number[]): string;
export function gridTemplate(
  columns: string[],
  widths: Partial<Record<string, number>>,
  available: number,
  baseWidth?: (key: string) => number,
): string;
export function gridTemplate(
  columns: string[],
  widths: number[] | Partial<Record<string, number>>,
  available = 0,
  baseWidth: (key: string) => number = defaultWidth,
): string {
  if (Array.isArray(widths)) return flexTemplate(columns, widths);
  const resolved = columnWidths(columns, widths, available, baseWidth);
  if (available <= 0) return flexTemplate(columns, resolved);
  return resolved.map((w) => `${w}px`).join(" ");
}
