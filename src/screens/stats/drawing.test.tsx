// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const charts: import("./Chart").BarChartProps[] = [];

// Server rendering has no layout, so draw the charts at a fixed width, and keep what each was given.
vi.mock("./Chart", async (importOriginal) => {
  const { createElement } = await import("react");
  const m = await importOriginal<typeof import("./Chart")>();
  return {
    ...m,
    BarChart: (p: import("./Chart").BarChartProps) => {
      charts.push(p);
      return createElement(m.BarChartBody, { ...p, width: 600, shown: true });
    },
  };
});
vi.mock("./Heatmap", async (importOriginal) => {
  const { createElement } = await import("react");
  const m = await importOriginal<typeof import("./Heatmap")>();
  return { ...m, Heatmap: (p: import("./Heatmap").HeatmapProps) => createElement(m.HeatmapBody, { ...p, width: 900, shown: true }) };
});

// Hayaki's own words in the language that a test asks for, which are English where it has none; Anki's stay their keys.
const interfaceLanguage = vi.hoisted(() => ({ now: "en-US" }));
vi.mock("@/lib/i18n", async (original) => ({
  ...(await original<object>()),
  firstLanguage: () => interfaceLanguage.now,
  makeStrings: (tables: Record<string, Record<string, string>>) => (key: string, args: Record<string, string> = {}) =>
    (tables[interfaceLanguage.now.slice(0, 2)] ?? tables.en)[key].replace(/\{(\w+)\}/g, (_, name) => args[name]),
}));

import { TooltipProvider } from "@/components/ui";
import type { GraphsResponse } from "@/lib/anki/proto/anki/stats_pb";

import { ankiToday, buildCalendar, calendarRange } from "./calendar";
import { BarChartBody, barLayout, TipCard, type ChartLine } from "./Chart";
import { buildFutureDue, gatherFutureDue, type GraphRange } from "./data";
import { HeatmapBody } from "./Heatmap";
import {
  AddedSection,
  CalendarSection,
  CardCountsSection,
  FutureDueSection,
  HoursSection,
  IntervalsSection,
  ReviewsSection,
  TodaySection,
  TrueRetentionSection,
  type SectionProps,
} from "./sections";

const browse = vi.fn();
const props: Omit<SectionProps, "data"> = {
  range: "month",
  revlogRange: "all",
  prefs: { calendarFirstDayOfWeek: 0, cardCountsSeparateInactive: true, futureDueShowBacklog: true },
  setPref: () => {},
  browse,
};

/** The section's markup and, when it has one, what its bar chart was given. */
function draw(Section: (props: SectionProps) => React.ReactNode, fields: Record<string, unknown>, over: Partial<SectionProps> = {}) {
  const html = renderToString(
    <TooltipProvider>
      <Section {...props} data={fields as unknown as GraphsResponse} {...over} />
    </TooltipProvider>,
  ).replaceAll("<!-- -->", "");
  const texts = [...html.matchAll(/<text[^>]*>([^<]*)</g)].map(([, text]) => text);
  return { html, texts, chart: charts.at(-1)! };
}

const total = (bar: { segments: { value: number }[] }) => bar.segments.reduce((sum, s) => sum + s.value, 0);
const ends = (line: ChartLine) => [line.points[0][1], line.points.at(-1)![1]];

beforeEach(() => {
  interfaceLanguage.now = "en-US";
  charts.length = 0;
  browse.mockClear();
});

describe("Future Due", () => {
  const due = { [-340]: 7, [-2]: 3, [-1]: 11, 0: 9, 1: 5, 10: 2, 60: 4, 200: 6, 400: 1 };
  const futureDue = (futureDue: Record<number, number>) => ({ futureDue: { futureDue, haveBacklog: true, dailyLoad: 3 } });
  const ranges: GraphRange[] = ["month", "threeMonths", "year", "all"];

  it.each(ranges)("draws what is overdue as one bar and leaves the coming days alone: %s", (range) => {
    const { chart, html } = draw(FutureDueSection, futureDue(due), { range });
    const source = gatherFutureDue(futureDue(due) as unknown as GraphsResponse);
    const coming = buildFutureDue(source, range, false)!;
    expect(total(chart.lead!)).toBe(7 + 3 + 11);
    expect(chart.bars.map((b) => [b.x0, b.x1, total(b)])).toEqual(coming.histogram.bins.map((b) => [b.x0, b.x1, b.value]));
    expect(chart.domain).toEqual(coming.histogram.domain);
    expect(ends(chart.line!)).toEqual([21, buildFutureDue(source, range, true)!.total]);
    expect(html).toContain("browsing-sidebar-overdue");
  });

  it("opens the overdue Cards in Browse", () => {
    draw(FutureDueSection, futureDue(due)).chart.lead!.onActivate!();
    expect(browse).toHaveBeenCalledWith('"prop:due<0"');
  });

  it("has no such bar with Backlog off or nothing overdue", () => {
    const off = { ...props.prefs, futureDueShowBacklog: false };
    expect(draw(FutureDueSection, futureDue(due), { prefs: off }).chart.lead).toBeUndefined();
    expect(draw(FutureDueSection, futureDue({ 0: 4, 3: 1 })).chart.lead).toBeUndefined();
  });

  it("cuts the bar above twice the busiest coming day, and then prints its number", () => {
    const read = (overdue: number) => {
      const { html } = draw(FutureDueSection, futureDue({ [-5]: overdue, 0: 1000, 3: 10 }));
      const gridlines = [...html.matchAll(/<text[^>]*text-anchor="end"[^>]*>([^<]*)</g)].map(([, text]) => text);
      return { gridlines, printed: html.match(/<text[^>]*font-weight="600"[^>]*>([^<]*)</)?.[1] };
    };
    expect(read(2000)).toEqual({ gridlines: ["0", "500", "1,000", "1,500", "2,000"], printed: undefined });
    expect(read(2001)).toEqual({ gridlines: ["0", "500", "1,000"], printed: "2,001" });
  });

  it.each(ranges)("still draws a backlog with nothing after it: %s", (range) => {
    const { chart, html } = draw(FutureDueSection, futureDue({ [-5]: 12, [-3]: 1 }), { range });
    expect(total(chart.lead!)).toBe(13);
    expect(chart.line).toBeUndefined();
    expect(html).not.toContain("NaN");
  });
});

describe("axes", () => {
  it("never reads above 100% on a running share, in even steps on the gridlines", () => {
    const { texts } = draw(IntervalsSection, { intervals: { intervals: { 1: 3, 5: 2, 30: 1, 80: 7 } } });
    expect(texts.filter((text) => text.endsWith("%"))).toEqual(["0%", "25%", "50%", "75%", "100%"]);
  });

  it("has no parts of a day", () => {
    const { texts } = draw(IntervalsSection, { intervals: { intervals: { 1: 3, 2: 2 } } });
    expect(texts.filter((text) => /\d\.\d/.test(text))).toEqual([]);
  });

  it("puts a one-day bar's number under the middle of it, names the ends, and uses plain positive past days", () => {
    const { chart, html } = draw(AddedSection, { added: { added: { 0: 2, [-3]: 1, [-9]: 4 } } });
    expect(chart.xEnds).toHaveLength(2);
    expect(html).toContain("statistics-days-ago-single");
    const bar = [...html.matchAll(/<rect x="([\d.]+)" y="12" width="([\d.]+)"[^>]*fill="transparent"/g)].map(([, x, w]) => +x + +w / 2);
    const label = +html.match(/<text x="([\d.]+)"[^>]*>10</)![1];
    expect(bar.some((middle) => Math.abs(middle - label) < 0.01)).toBe(true);
    expect(html).not.toMatch(/<text[^>]*>-\d+</);
  });
});

describe("bars, stacks, running total, mask and browse hint (T-02)", () => {
  it("computes bar gap, width (max 40px) and top corner radius at 4, 9, 20 and 60px slots", () => {
    expect(barLayout(4)).toEqual({ gap: 1, width: 3, radius: 0 });
    expect(barLayout(9)).toEqual({ gap: 2, width: 7, radius: 2 });
    expect(barLayout(20)).toEqual({ gap: 3, width: 17, radius: 3 });
    expect(barLayout(60)).toEqual({ gap: 4, width: 40, radius: 3 });
  });

  it("renders stacked bars with 1px surface dividers from 6px height and uses line-soft gridlines", () => {
    const html = renderToString(
      <BarChartBody
        label="Stacked"
        domain={[0, 2]}
        width={240}
        height={200}
        shown
        bars={[
          {
            x0: 0,
            x1: 1,
            segments: [
              { value: 50, color: "var(--mature)" },
              { value: 50, color: "var(--count-due)" },
            ],
            tip: { title: "Tall" },
          },
          {
            x0: 1,
            x1: 2,
            segments: [
              { value: 1, color: "var(--mature)" },
              { value: 99, color: "var(--count-due)" },
            ],
            tip: { title: "Short bottom" },
          },
        ]}
      />,
    );
    // Tall bottom segment (~83px >= 6px) gets a 1px surface divider; 1-unit bottom (~1.6px < 6px) does not
    const dividers = [...html.matchAll(/<rect[^>]*height="1" fill="var\(--surface\)"/g)];
    expect(dividers).toHaveLength(1);
    expect(html).toContain('stroke="var(--line-soft)"');
    expect(html).toContain('stroke="var(--line-strong)"');
  });

  it("draws running total with a 5% ink area behind bars, 1.5px ink-2 line with 3.5px surface edge, and tooltip row", () => {
    const { html, chart } = draw(FutureDueSection, {
      futureDue: { futureDue: { 0: 10, 1: 20, 2: 15 }, haveBacklog: false, dailyLoad: 5 },
    });
    expect(html).toContain('fill="var(--ink)" fill-opacity="0.05"');
    expect(html).toContain('stroke="var(--surface)" stroke-width="3.5"');
    expect(html).toContain('stroke="var(--ink-2)" stroke-width="1.5"');
    expect(chart.bars[0].tip.rows?.some((r) => r.label === "statistics-running-total")).toBe(true);
  });

  it("fades the top 10px of a cut overdue bar with an SVG mask", () => {
    const { html } = draw(FutureDueSection, {
      futureDue: { futureDue: { [-5]: 2500, 0: 100, 1: 50 }, haveBacklog: true, dailyLoad: 5 },
    });
    expect(html).toContain("<mask ");
    expect(html).toContain('mask="url(#');
    expect(html).toContain('stop-opacity="0"');
    expect(html).toContain('stop-opacity="1"');
  });

  it("shows the Browse hint only when stored count is under 3", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    try {
      expect(renderToString(<TipCard tip={{ title: "Day" }} hint />)).toContain("Click to show these Cards in Browse.");
      store.set("hayaki.stats.browseHint", "2");
      expect(renderToString(<TipCard tip={{ title: "Day" }} hint />)).toContain("Click to show these Cards in Browse.");
      store.set("hayaki.stats.browseHint", "3");
      expect(renderToString(<TipCard tip={{ title: "Day" }} hint />)).not.toContain("Click to show these Cards in Browse.");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the line and the legend", () => {
  const day = (young: number, learn = 0) => ({ learn, relearn: 0, young, mature: 0, filtered: 0 });

  it("names the kinds that have reviews and the line", () => {
    const { html } = draw(ReviewsSection, { reviews: { count: { 0: day(3, 1), [-1]: day(4) }, time: {} } });
    const legend = html.match(/<ul.*?<\/ul>/s)![0];
    expect(legend.match(/statistics-[\w-]+/g)).toEqual(["statistics-counts-learning-cards", "statistics-counts-young-cards", "statistics-running-total"]);
  });

  it("leaves out a running total that would repeat the only bar", () => {
    expect(draw(AddedSection, { added: { added: { 0: 8 } } }).chart.line).toBeUndefined();
    expect(draw(ReviewsSection, { reviews: { count: { 0: day(3) }, time: {} } }).chart.line).toBeUndefined();
    expect(draw(AddedSection, { added: { added: { 0: 8, [-4]: 1 } } }).chart.line).toBeDefined();
  });

  it.each([
    ["en-US", "Correct"],
    ["de", "statistics-true-retention-pass"],
  ])("says which mark of Hourly Breakdown is the success rate: %s", (language, correct) => {
    interfaceLanguage.now = language;
    const hours = Array.from({ length: 24 }, (_, i) => ({ total: i, correct: Math.floor(i / 2) }));
    const { html } = draw(HoursSection, { hours: { oneMonth: hours } });
    const [legend] = html.match(/<ul.*<\/ul>/s)!;
    expect([...legend.matchAll(/>([^<>]+)</g)].map(([, text]) => text)).toEqual(["statistics-reviews-title", correct]);
  });
});

describe("Today", () => {
  const today = { answerCount: 57, answerMillis: 647_400, correctCount: 51, matureCorrect: 15, matureCount: 19, learnCount: 0, reviewCount: 57, relearnCount: 0, earlyReviewCount: 0 };
  /** The figures as label, value, detail. */
  const figures = (html: string) => [...html.matchAll(/<dt[^>]*>([^<]*)<\/dt><dd[^>]*>([^<]*)<\/dd>(?:<dd[^>]*>([^<]*)<\/dd>)?/g)].map(([, ...cells]) => cells);

  it("shows the Engine's numbers as figures and keeps its sentences", () => {
    const { html } = draw(TodaySection, { today });
    expect(figures(html).map(([, value]) => value)).toEqual(["57", "statistics-elapsed-time-minutes", "6", "15/19"]);
    expect(figures(html).map(([, , detail]) => detail).slice(2)).toEqual(["10.53%", "78.95%"]);
    for (const sentence of ["statistics-studied-today", "statistics-today-again-count", "statistics-today-type-counts", "statistics-today-correct-mature"]) expect(html).toContain(sentence);
  });

  it.each([
    ["en-US", ["Studied", "57", "Cards"]],
    ["zh-CN", ["今天学习", "57", "张卡片"]],
    ["ja", ["学習済み", "57", "枚"]],
  ] as const)("reads as a phrase from label to unit: %s", (language, studied) => {
    interfaceLanguage.now = language;
    const { html } = draw(TodaySection, { today });
    expect(figures(html)[0]).toEqual(studied);
    expect(html).toContain("<p>statistics-studied-today</p>");
  });

  it.each(["de", "fr", "zh-TW", "zh-HK"])("is in Anki's words where Hayaki has none: %s", (language) => {
    interfaceLanguage.now = language;
    expect(figures(draw(TodaySection, { today }).html)).toEqual([
      ["browsing-studied-today", "57", "browsing-cards"],
      ["statistics-reviews-time-checkbox", "statistics-elapsed-time-minutes", "statistics-average-answer-time"],
      ["studying-again", "6", "10.53%"],
      ["statistics-today-correct-mature", "15/19", "78.95%"],
    ]);
  });

  it("lists only the kinds that were studied", () => {
    const kinds = draw(TodaySection, { today }).html.match(/card-stats-review-log-type-\w+ ?\d*/g);
    expect(kinds).toEqual(["card-stats-review-log-type-review"]);
  });

  it("draws Today outside a panel box as a single line of 13px figures", () => {
    const { html } = draw(TodaySection, { today });
    expect(html).not.toContain("bg-surface p-5");
    expect(html).toContain("text-title font-semibold text-ink");
    expect(html).toContain("text-control");
  });

  it("strips trailing full stop from panel descriptions, renders empty states without a grey block, and divides figures by space", () => {
    const emptyHtml = draw(FutureDueSection, {}).html;
    expect(emptyHtml).not.toContain("bg-surface-2");
    expect(emptyHtml).toContain("No data for this period");
    const withData = draw(FutureDueSection, { futureDue: { futureDue: { 0: 5, 1: 4 }, haveBacklog: false, dailyLoad: 2 } }).html;
    expect(withData).not.toContain("border-t border-line pt-4");
    expect(withData).toContain("gap-x-6");
    expect(withData).toContain("flex-wrap");
    expect(withData).not.toContain("flex-nowrap");
    expect(withData).toContain("text-title font-semibold text-ink");
    const calHtml = draw(CalendarSection, {}).html;
    expect(calHtml).toContain("Reviews on each day of the year<");
    expect(calHtml).not.toContain("Reviews on each day of the year.<");
  });

  it("says so in the Engine's words when no mature Card was studied", () => {
    const { html } = draw(TodaySection, { today: { ...today, matureCorrect: 0, matureCount: 0 } });
    expect(figures(html)[3].slice(1)).toEqual(["–", "statistics-today-no-mature-cards"]);
  });
});

describe("zeros", () => {
  it("are quiet in Card Counts, and percentages line up", () => {
    const counts = { newCards: 1, learn: 0, relearn: 0, young: 3, mature: 4, suspended: 0, buried: 0 };
    const { html } = draw(CardCountsSection, { cardCounts: { excludingInactive: counts, includingInactive: counts } });
    const rows = [...html.matchAll(/<td class="([^"]*)">([\d.]+)<\/td><td>([\d.]+%)<\/td>/g)].map(([, cls, count, percent]) => [count, percent, /\btext-ink-3\b/.test(cls), /\bfont-medium\b/.test(cls)]);
    expect(rows).toEqual([
      ["1", "12.50%", false, true],
      ["0", "0%", true, false],
      ["0", "0%", true, false],
      ["3", "37.50%", false, true],
      ["4", "50.00%", false, true],
      ["0", "0%", true, false],
      ["0", "0%", true, false],
    ]);
  });

  it("are quiet in Retention, dashes included", () => {
    const none = { youngPassed: 0, youngFailed: 0, maturePassed: 0, matureFailed: 0 };
    const { html } = draw(TrueRetentionSection, { trueRetention: { today: none, yesterday: none, week: none, month: none, year: none, allTime: none } });
    const cells = [...html.matchAll(/<td class="([^"]*)">–</g)].map(([, cls]) => cls);
    expect(cells).toHaveLength(18);
    expect(cells.filter((cls) => !/\btext-ink-3\b/.test(cls) || /\bfont-(?:medium|semibold)\b/.test(cls))).toEqual([]);
  });
});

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
      for (const [, fill] of html.matchAll(/<rect[^>]*fill="var\(--heat-(\d)\)"/g)) counts.set(fill, (counts.get(fill) ?? 0) + 1);
      return [...counts].sort(([a], [b]) => Number(a) - Number(b));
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

  /** A whole year in a panel of this width: the grid, its squares, and whether it scrolls inside the panel. */
  const grid = (width: number, year: number | null = 2025, clock = new Date((year ?? 2026) + 1, 0, 1, 12)) => {
    const { start, end } = calendarRange(year, ankiToday(clock, 4));
    const cal = buildCalendar(new Map([[-1, 5]]), 4, 0, start, end, "all", clock)!;
    const html = renderToString(
      <HeatmapBody
        days={cal.days}
        start={cal.start}
        end={cal.end}
        weeks={cal.weeks}
        periodLabel={year === null ? "Last 12 months" : String(year)}
        firstDayOfWeek={0}
        onActivate={() => {}}
        width={width}
        shown
      />,
    );
    const squares = [...html.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+" rx="[\d.]+" fill="([^"]+)"/g)].map(([, x, size, fill]) => ({
      end: Number(x) + Number(size),
      size: Number(size),
      fill,
    }));
    return {
      html,
      drawn: Math.max(Number(html.match(/<svg width="([\d.]+)"/)![1]), ...squares.map((s) => s.end)),
      set: Math.max(0, ...[...html.matchAll(/<div[^>]*style="[^"]*\bwidth:([\d.]+)px/g)].map(([, w]) => Number(w))),
      size: Math.min(...squares.map((s) => s.size)),
      scrolls: /<div[^>]*class="[^"]*overflow-x-auto/.test(html),
      months: [...html.matchAll(/<text[^>]*y="11"[^>]*>([^<]*)</g)].map(([, text]) => text),
      squares,
    };
  };

  it("opens on the last 12 months with today inset and no future squares", () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 1, 12) });
    try {
      const { html } = draw(CalendarSection, { rolloverHour: 4, reviews: { count: { [-1]: { learn: 0, relearn: 0, young: 5, mature: 0, filtered: 0 } }, time: {} } });
      expect(html).toContain("Last 12 months");
      expect(html).toContain('stroke="var(--line-strong)"');
      expect(html).not.toContain('fill="var(--surface-2)"');
      expect(html).toContain("fill var(--dur) var(--ease-out)");
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws future days in surface-2 for a calendar year and includes the year on January when 64px wide", () => {
    const yearView = grid(900, 2026, new Date(2026, 5, 15, 12));
    expect(yearView.squares.some((s) => s.fill === "var(--surface-2)")).toBe(true);
    expect(yearView.months[0]).toContain("2026");
  });

  it("never runs out of its panel, however far the page is zoomed in", () => {
    // the content widths of the panel in an 880px window at 100 to 270%, and a year of 54 weeks
    for (const year of [2025, 2028]) {
      for (const width of [542, 462, 395, 366, 339, 338, 302, 249, 165, 102, 14]) {
        const { drawn, set, scrolls } = grid(width, year);
        expect(scrolls || drawn <= width + 0.01, `${year} at ${width}px draws ${drawn}px`).toBe(true);
        expect(set, `${year} at ${width}px`).toBeLessThanOrEqual(width);
      }
    }
  });

  it("shows the whole year while its squares can be 4px, and then scrolls rather than shrink them", () => {
    expect([1496, 542, 339, 302].map((width) => grid(width).scrolls)).toEqual([false, false, false, false]);
    expect([249, 102].map((width) => grid(width).scrolls)).toEqual([true, true]);
    for (const width of [1496, 542, 395, 339, 302, 249, 14]) expect(grid(width).size).toBeGreaterThanOrEqual(4);
  });

  it("names every other month where twelve have no room", () => {
    expect(grid(542).months).toHaveLength(12);
    expect(grid(302).months).toEqual(["Jan", "Mar", "May", "Jul", "Sep", "Nov"]);
  });
});
