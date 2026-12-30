// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Server rendering has no layout, so draw the charts at a fixed width.
vi.mock("./Chart", async (importOriginal) => {
  const { createElement } = await import("react");
  const m = await importOriginal<typeof import("./Chart")>();
  return {
    ...m,
    BarChart: (p: import("./Chart").BarChartProps) => createElement(m.BarChartBody, { ...p, width: 600, shown: true }),
  };
});
vi.mock("./Heatmap", async (importOriginal) => {
  const { createElement } = await import("react");
  const m = await importOriginal<typeof import("./Heatmap")>();
  return { ...m, Heatmap: (p: import("./Heatmap").HeatmapProps) => createElement(m.HeatmapBody, { ...p, width: 900, shown: true }) };
});

import { TooltipProvider } from "@/components/ui";
import type { GraphsResponse } from "@/lib/anki/proto/anki/stats_pb";

import { CalendarSection, type SectionProps } from "./sections";

const props: Omit<SectionProps, "data"> = {
  range: "month",
  revlogRange: "all",
  prefs: { calendarFirstDayOfWeek: 0, cardCountsSeparateInactive: true, futureDueShowBacklog: true },
  setPref: () => {},
  browse: () => {},
};

/** The section's markup. */
function draw(Section: (props: SectionProps) => React.ReactNode, fields: Record<string, unknown>, over: Partial<SectionProps> = {}) {
  const html = renderToString(
    <TooltipProvider>
      <Section {...props} data={fields as unknown as GraphsResponse} {...over} />
    </TooltipProvider>,
  ).replaceAll("<!-- -->", "");
  return { html };
}

describe("Calendar", () => {
  /** How many days wear each shade, darkest last; the empty shade is left out. */
  const shades = (perDay: number[]) => {
    const now = new Date();
    // days of this year only, and never the day that may not have rolled over yet
    const days = perDay.map((n, i) => [-1 - i, { learn: 0, relearn: 0, young: n, mature: 0, filtered: 0 }]);
    vi.useFakeTimers({ now: new Date(now.getFullYear(), 10, 21, 12) });
    try {
      const { html } = draw(CalendarSection, { rolloverHour: 4, reviews: { count: Object.fromEntries(days), time: {} } });
      const counts = new Map<string, number>();
      for (const [, fill] of html.matchAll(/<rect[^>]*fill="(color-mix[^"]*|var\(--accent\))"/g)) counts.set(fill, (counts.get(fill) ?? 0) + 1);
      const strength = (fill: string) => Number(fill.match(/(\d+)%/)?.[1] ?? 100);
      return [...counts].sort(([a], [b]) => strength(a) - strength(b));
    } finally {
      vi.useRealTimers();
    }
  };

  it("splits a steady year into four even shades", () => {
    expect(shades(Array.from({ length: 200 }, (_, i) => 350 + i)).map(([, n]) => n)).toEqual([50, 50, 50, 50]);
  });

  it("gives days that are alike one shade, neither light nor dark", () => {
    const [[third, days], ...others] = shades(Array(30).fill(40));
    expect(days).toBe(30);
    expect(others).toEqual([]);
    expect(third).toBe(shades(Array.from({ length: 200 }, (_, i) => 350 + i))[2][0]);
  });

  it("keeps days with the same count together", () => {
    const tied = shades([...Array(30).fill(10), ...Array(5).fill(20), ...Array(5).fill(90)]);
    expect(tied.map(([, n]) => n)).toEqual([30, 10]);
  });

  it("measures under ten days against the busiest", () => {
    expect(shades([1, 25, 26, 50, 75, 100]).map(([, n]) => n)).toEqual([2, 2, 1, 1]);
  });
});
