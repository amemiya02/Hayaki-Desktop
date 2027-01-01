// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BrowserRow_Color, BrowserRowSchema } from "@/lib/anki/proto/anki/search_pb";
import { tr } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { rowKey } from "./rows";
import { emptySelection, type Selection } from "./selection";
import { rowBackground, rowMarker, Table } from "./Table";

const nothing = () => undefined;

function html({
  columns = ["noteFld"],
  rows,
  selection = emptySelection,
  flagLabels,
  ...rest
}: {
  columns?: string[];
  ids?: bigint[];
  rows?: Map<bigint, { color: BrowserRow_Color; cells: string[] }>;
  selection?: Selection;
  flagLabels?: string[];
  empty?: ReactNode;
}): string {
  const client = new QueryClient();
  if (rows) {
    for (const [id, row] of rows) {
      client.setQueryData(
        rowKey(1, id),
        create(BrowserRowSchema, {
          color: row.color,
          cells: row.cells.map((text) => ({ text, isRtl: false })),
        }),
      );
    }
  }
  return renderToString(
    <QueryClientProvider client={client}>
      <Table
        mode="cards"
        columns={columns}
        allColumns={[]}
        ids={rows ? [...rows.keys()] : null}
        generation={rows ? 1 : 0}
        ready={!!rows}
        selection={selection}
        onSelection={nothing}
        sort={{ column: "noteFld", reverse: false }}
        onSort={nothing}
        onToggleColumn={nothing}
        rowMenu={null}
        flagLabels={flagLabels}
        onEnter={nothing}
        empty={null}
        {...rest}
      />
    </QueryClientProvider>,
  );
}

/** How many pixels inside a column's end edge its resize handle starts and stops. */
function handles(columns: string[]): [number, number][] {
  const table = html({ columns });
  expect(/role="row"[^>]*class="([^"]*)"/.exec(table)![1], "nothing in the header is cut off").not.toMatch(/clip|overflow/);
  return [...table.matchAll(/role="separator"[^>]*class="([^"]*)"/g)].map(([, classes]) => {
    const [, minus, end] = / (-?)(?:end|right)-(\d+)/.exec(` ${classes}`)!;
    const outer = Number(`${minus}${end}`) * 4;
    return [outer, outer + Number(/ w-(\d+)/.exec(` ${classes}`)![1]) * 4];
  });
}

it("keeps the last column's resize handle whole beside the inspector, whose own handle covers the table's last 4px", () => {
  expect(handles(["noteFld", "template", "deck"])).toEqual([
    [-4, 4],
    [-4, 4],
    [4, 12],
  ]);
});

it("says that nothing was found in the middle of what is seen of it, not of its columns", () => {
  const table = html({ ids: [], empty: <p>nothing</p> });
  const [, box] = /class="([^"]*)"><p>nothing/.exec(table)!;
  // As wide as the scroller, whose width `cqw` measures, and staying there when it is scrolled sideways.
  expect(box.split(" ")).toEqual(expect.arrayContaining(["sticky", "start-0", "w-[100cqw]", "px-6"]));
  expect(/role="grid"[^>]*class="([^"]*)"/.exec(table)![1].split(" ")).toContain("@container");
});

describe("row markers (B-01)", () => {
  const MARKERS: [BrowserRow_Color, string, string, string][] = [
    [BrowserRow_Color.FLAG_RED, "flag", "var(--flag-1)", tr("actions-flag-red")],
    [BrowserRow_Color.FLAG_ORANGE, "flag", "var(--flag-2)", tr("actions-flag-orange")],
    [BrowserRow_Color.FLAG_GREEN, "flag", "var(--flag-3)", tr("actions-flag-green")],
    [BrowserRow_Color.FLAG_BLUE, "flag", "var(--flag-4)", tr("actions-flag-blue")],
    [BrowserRow_Color.FLAG_PINK, "flag", "var(--flag-5)", tr("actions-flag-pink")],
    [BrowserRow_Color.FLAG_TURQUOISE, "flag", "var(--flag-6)", tr("actions-flag-turquoise")],
    [BrowserRow_Color.FLAG_PURPLE, "flag", "var(--flag-7)", tr("actions-flag-purple")],
    [BrowserRow_Color.MARKED, "marked", "var(--marked)", tb("rowMarked")],
    [BrowserRow_Color.SUSPENDED, "suspended", "var(--suspended)", tr("browsing-suspended")],
    [BrowserRow_Color.BURIED, "buried", "var(--buried)", tr("browsing-buried")],
  ];

  it("maps every marker to its stripe colour, tint and accessible name", () => {
    expect(rowMarker(BrowserRow_Color.DEFAULT)).toBeNull();
    expect(rowMarker(undefined)).toBeNull();
    for (const [color, kind, stripe, name] of MARKERS) {
      const marker = rowMarker(color);
      expect(marker, name).not.toBeNull();
      expect(marker!.kind).toBe(kind);
      expect(marker!.stripe).toBe(stripe);
      expect(marker!.name).toBe(name);
      expect(marker!.tint).toContain(kind === "flag" ? "--tint-row" : "--tint-mark");
    }
    expect(rowMarker(BrowserRow_Color.FLAG_RED, ["Urgent"])?.name).toBe("Urgent");
  });

  it("renders a 3px stripe, a 14px glyph in the first column and the marker name on the row, even when selected", () => {
    for (const [color, kind, stripe, name] of MARKERS) {
      const out = html({
        columns: ["noteFld", "deck"],
        rows: new Map([[1n, { color, cells: ["alleviate", "English"] }]]),
        selection: { selected: new Set([1n]), current: 1n, anchor: 1n },
      });
      expect(out, `${name} stripe`).toContain(`background:${stripe}`);
      expect(out, `${name} glyph`).toContain(`data-row-marker="${kind}"`);
      expect(out, `${name} row aria-label`).toContain(`aria-label="alleviate, English, ${name}"`);
    }
  });

  it("draws no cursor line after a click on one selected row, ring-row on arrow keys, and 1px accent on multi-select or outside cursor", () => {
    const rows = new Map([
      [1n, { color: BrowserRow_Color.DEFAULT, cells: ["one"] }],
      [2n, { color: BrowserRow_Color.DEFAULT, cells: ["two"] }],
    ]);
    // Single selected row: uses group-data-keys/table:shadow-ring-row (never shadow-ring-inset).
    const single = html({ rows, selection: { selected: new Set([1n]), current: 1n, anchor: 1n } });
    expect(single).toContain("group-data-keys/table:shadow-ring-row");
    expect(single).not.toContain("shadow-ring-inset");

    // Multi-select: cursor gets inset 1px accent at full strength.
    const multi = html({ rows, selection: { selected: new Set([1n, 2n]), current: 2n, anchor: 1n } });
    expect(multi).toContain("shadow-[inset_0_0_0_1px_var(--accent)]");

    // Cursor outside selection: cursor gets inset 1px accent at full strength.
    const outside = html({ rows, selection: { selected: new Set([1n]), current: 2n, anchor: 1n } });
    expect(outside).toContain("shadow-[inset_0_0_0_1px_var(--accent)]");
  });

  // Contrast check matching src/styles/contrast.test.ts: ink >= 7, ink-2 >= 4.5 on every marker ground across Light, Dark and Black.
  const { "/src/styles/app.css": css } = import.meta.glob<string>("/src/styles/app.css", { query: "?raw", import: "default", eager: true });
  type Tokens = Record<string, string>;
  type Colour = [number, number, number, number];
  const readTokens = (selector: string): Tokens => {
    const rules = css.split(`\n${selector} {`).slice(1);
    return Object.fromEntries(rules.flatMap((rule) => [...rule.slice(0, rule.indexOf("}")).matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, n, v]) => [n, v])));
  };
  const light = readTokens(":root");
  const dark = { ...light, ...readTokens(":root.dark") };
  const black = { ...dark, ...readTokens(':root[data-appearance="black"]') };
  const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const times = (m: number[][], [x, y, z]: number[]) => m.map(([a, b, c]) => a * x + b * y + c * z);
  const toOklab = (rgb: number[]) => {
    const lms = times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], rgb.map(toLinear));
    return times([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]], lms.map(Math.cbrt));
  };
  const fromOklab = (lab: number[]) => {
    const lms = times([[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728], [1, -0.0894841775, -1.291485548]], lab).map((c) => c ** 3);
    return times([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.707614701]], lms).map((c) => toGamma(Math.min(1, Math.max(0, c))));
  };
  const splitArgs = (text: string) => {
    let depth = 0;
    return [...text].reduce<string[]>((parts, c) => {
      if (c === "(") depth++;
      if (c === ")") depth--;
      if (c === "," && depth === 0) parts.push("");
      else parts[parts.length - 1] += c;
      return parts;
    }, [""]).map((p) => p.trim());
  };
  const resolve = (value: string, colors: Tokens): Colour => {
    const text = value.trim();
    const variable = text.match(/^var\(--([\w-]+)\)$/);
    if (variable) return resolve(colors[variable[1]], colors);
    if (/^#\w{6}$/.test(text)) return [...([1, 3, 5].map((at) => Number.parseInt(text.slice(at, at + 2), 16) / 255) as [number, number, number]), 1];
    const mix = text.match(/^color-mix\((.+)\)$/s);
    if (!mix) throw new Error(`Unknown colour: ${text}`);
    const [space, first, back] = splitArgs(mix[1]);
    const at = first.lastIndexOf(" ");
    const strength = first.slice(at + 1).match(/^var\(--([\w-]+)\)$/);
    const share = Number.parseFloat(strength ? colors[strength[1]] : first.slice(at + 1)) / 100;
    const [to, from] = space === "in oklab" ? [toOklab, fromOklab] : [(c: number[]) => c, (c: number[]) => c];
    const [a, b] = [resolve(first.slice(0, at), colors), resolve(back, colors)];
    const alpha = a[3] * share + b[3] * (1 - share);
    const [la, lb] = [to(a.slice(0, 3)), to(b.slice(0, 3))];
    const mixed = from(la.map((c, i) => (c * a[3] * share + lb[i] * b[3] * (1 - share)) / alpha));
    return [mixed[0], mixed[1], mixed[2], alpha];
  };
  const luminance = ([r, g, b]: Colour) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  const contrast = (a: string, b: string, colors: Tokens) => {
    const [la, lb] = [a, b].map((v) => luminance(resolve(v, colors)) + 0.05);
    return Math.max(la / lb, lb / la);
  };

  it.each([
    ["Light", light],
    ["Dark", dark],
    ["Black", black],
  ] as const)("keeps ink >= 7 and ink-2 >= 4.5 on every marker ground in %s", (_name, colors) => {
    const states = ["plain", "hover", "selected", "selected-idle"] as const;
    for (const [color, , , label] of MARKERS) {
      const marker = rowMarker(color)!;
      for (const state of states) {
        const ground = rowBackground(marker.tint, state);
        expect(contrast("var(--ink)", ground, colors), `ink on ${label} (${state})`).toBeGreaterThanOrEqual(7);
        expect(contrast("var(--ink-2)", ground, colors), `ink-2 on ${label} (${state})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
