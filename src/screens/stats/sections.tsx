// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Each Statistics section, with upstream's titles, descriptions and figures. */
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { cn, IconButton, Menu, MenuCheckItem, MenuContent, MenuLabel, MenuTrigger, Segmented } from "@/components/ui";
import type { GraphsResponse } from "@/lib/anki/proto/anki/stats_pb";
import { tr } from "@/lib/i18n";
import { ts } from "@/lib/strings/stats";

import { timeStep } from "./axis";
import { ankiToday, buildCalendar, calendarRange, dailyTotals } from "./calendar";
import { BarChart, ChartEmpty, Legend, type Bar, type ChartLine, type LegendItem, type Tip } from "./Chart";
import { answerColor, filteredColor, lineColor, measureColor, overdueColor, stateColor } from "./colors";
import {
  addedQuery,
  buildAdded,
  buildButtons,
  buildCardCounts,
  buildEase,
  buildFutureDue,
  buildHours,
  buildIntervalsFromMap,
  buildPercentage,
  buildReviews,
  buildToday,
  buildTrueRetention,
  cumulative,
  easePercentLabel,
  easeQuery,
  futureDueDays,
  futureDueQuery,
  gatherFutureDue,
  gatherReviews,
  intervalQuery,
  OVERDUE_QUERY,
  overdueCount,
  percentQuery,
  retentionRatio,
  reviewDays,
  studiedPercentPrecision,
  totalOf,
  type ButtonGroup,
  type CardState,
  type GraphRange,
  type Histogram,
  type IntervalRange,
  type PercentageRange,
  type RetentionPeriod,
  type RevlogRange,
} from "./data";
import {
  beforeFigures,
  capitalize,
  dayLabel,
  hasOwnWords,
  HOURS_UNIT,
  intervalLabel,
  MINUTES_UNIT,
  MONTH,
  num,
  percentFormat,
  SECONDS_UNIT,
  studiedToday as studiedTodayText,
  timeSpan,
  timeTick,
  trs,
  weekdayLabel,
} from "./format";
import { Heatmap } from "./Heatmap";
import { Figures, Panel, Toggle } from "./Panel";

export interface Prefs {
  calendarFirstDayOfWeek: number;
  cardCountsSeparateInactive: boolean;
  futureDueShowBacklog: boolean;
}

export interface SectionProps {
  data: GraphsResponse;
  range: GraphRange;
  revlogRange: RevlogRange;
  prefs: Prefs;
  setPref: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
  /** Opens Browse with the screen's search narrowed by `query`. */
  browse: (query: string) => void;
}

const noData = () => <ChartEmpty>{ts("noData")}</ChartEmpty>;

/** A number that says there is nothing steps back behind those that count something. */
const figureClass = (value: number, weight = "font-medium") => (value > 0 ? `${weight} text-ink` : "text-ink-3");

/** The first and the last label of an axis of days. */
const dayEnds = (first: number, last: number): [string, string] => [dayLabel(first, first + 1), dayLabel(last, last + 1)];

/** Past days on an axis read as plain numbers, with "days ago" at the end. */
const absDay = (n: number) => num(Math.abs(n));

/** The total so far at the end of each bin, unless it would only repeat a single bar. */
function runningLine(bins: { x0: number; x1: number; value: number }[], running: number[], before = 0): ChartLine | undefined {
  if (bins.filter((b) => b.value > 0).length + (before ? 1 : 0) < 2) return undefined;
  const points: [number, number][] = [[bins[0].x0, before], ...bins.map((b, i): [number, number] => [b.x1, running[i]])];
  // Anki's last bin has no width; its Cards belong to the end of the bar before it.
  return { points: points.filter(([x], i) => x !== points[i + 1]?.[0]), area: true };
}

const runningTotalRow = (value: string) => ({ label: tr("statistics-running-total"), value, color: lineColor, line: true });

const runningTotalKey = (): LegendItem => ({ label: tr("statistics-running-total"), color: lineColor, line: true });

/** Bars for a one-colour histogram with an optional running total, which starts at what came `before` them. */
function histogramBars(
  h: Histogram,
  color: (x0: number) => string,
  tip: (b: Histogram["bins"][number], running: number) => Tip,
  query?: (b: Histogram["bins"][number]) => string,
  browse?: (q: string) => void,
  before = 0,
): { bars: Bar[]; line?: ChartLine } {
  const running = cumulative(h.bins).map((n) => before + n);
  const bars = h.bins.map((b, i) => ({
    x0: b.x0,
    x1: b.x1,
    segments: [{ value: b.value, color: color(b.x0) }],
    tip: tip(b, running[i]),
    onActivate: query && browse && b.entries > 0 ? () => browse(query(b)) : undefined,
  }));
  return { bars, line: h.showArea ? runningLine(h.bins, running, before) : undefined };
}

/* ------------------------------ Today ------------------------------ */

export function TodaySection({ data }: SectionProps) {
  const t = buildToday(data);
  const own = hasOwnWords();
  const mature = t && trs("statistics-today-correct-mature", { correct: t.matureCorrect, total: t.matureCount, percent: t.maturePercent });
  const kinds = t
    ? [
        { label: tr("card-stats-review-log-type-learn"), color: stateColor.learn, count: t.learnCount },
        { label: tr("card-stats-review-log-type-review"), color: stateColor.young, count: t.reviewCount },
        { label: tr("card-stats-review-log-type-relearn"), color: stateColor.relearn, count: t.relearnCount },
        { label: tr("card-stats-review-log-type-filtered"), color: filteredColor, count: t.filteredCount },
      ].filter((kind) => kind.count > 0)
    : [];
  return (
    <section aria-label={tr("statistics-today-title")} className="min-w-0 @min-[1280px]:col-span-2">
      <h2 className="text-title font-semibold text-ink">{tr("statistics-today-title")}</h2>
      {t ? (
        <div className="selectable mt-1.5">
          {/* Anki's sentences, for a screen reader; the figures are the same numbers to look at. */}
          <div className="sr-only">
            <p>{studiedLine(t.answerCount, t.answerSecs)}</p>
            <p>
              {tr("statistics-today-again-count")} {t.againCount} ({num(t.againPercent)}%)
            </p>
            <p>
              {trs("statistics-today-type-counts", {
                learnCount: t.learnCount,
                reviewCount: t.reviewCount,
                relearnCount: t.relearnCount,
                filteredCount: t.filteredCount,
              })}
            </p>
            <p>{t.matureCount ? mature : tr("statistics-today-no-mature-cards")}</p>
          </div>
          <div aria-hidden="true" className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-control text-ink-2">
            <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
              <TodayFigure
                label={own ? ts("studied") : tr("browsing-studied-today")}
                value={num(t.answerCount)}
                detail={own ? ts("studiedUnit") : tr("browsing-cards")}
              />
              <TodayFigure
                label={tr("statistics-reviews-time-checkbox")}
                value={timeSpan(t.answerSecs, true, true, MINUTES_UNIT)}
                detail={
                  own
                    ? ts("perCard", { time: timeSpan(t.answerSecs / t.answerCount, true, true, SECONDS_UNIT) })
                    : answerTime(t.answerSecs, t.answerCount)
                }
              />
              <TodayFigure label={tr("studying-again")} value={num(t.againCount)} detail={`${num(t.againPercent)}%`} />
              <TodayFigure
                label={own ? ts("matureCorrect") : beforeFigures(mature!)}
                value={t.matureCount ? `${num(t.matureCorrect)}/${num(t.matureCount)}` : "–"}
                detail={t.matureCount ? `${num(t.maturePercent)}%` : tr("statistics-today-no-mature-cards")}
              />
            </dl>
            {kinds.length > 0 && (
              <ul className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-2">
                {kinds.map((kind) => (
                  <li key={kind.label} className="inline-flex items-center gap-1.5">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: kind.color }} aria-hidden="true" />
                    {kind.label}
                    <span className="tabular font-medium text-ink">{num(kind.count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-1 text-control text-ink-2">{tr("statistics-today-no-cards")}</p>
      )}
    </section>
  );
}

function TodayFigure({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="inline-flex items-baseline gap-1.5">
      <dt className="text-ink-2">{label}</dt>
      <dd className="whitespace-nowrap font-semibold tabular text-ink">{value}</dd>
      <dd className="whitespace-nowrap tabular text-ink-2">{detail}</dd>
    </div>
  );
}

/** Such as "16.8s (3.6 cards/minute)". */
function answerTime(secs: number, cards: number): string {
  return trs("statistics-average-answer-time", { "average-seconds": secs / cards, "cards-per-minute": (cards * 60) / secs });
}

function studiedLine(cards: number, secs: number): string {
  // Anki's sentence spans lines in its source; show it as one.
  return studiedTodayText(cards, secs).replace(/\s*\n\s*/g, " ");
}

/* ------------------------------ Future due ------------------------------ */

export function FutureDueSection({ data, range, prefs, setPref, browse }: SectionProps) {
  const source = useMemo(() => gatherFutureDue(data), [data]);
  // Anki's figures, whose average spreads the backlog over the days it was due on.
  const r = buildFutureDue(source, range, prefs.futureDueShowBacklog);
  // The chart has one bar for all of those days, or they would leave the coming ones a sliver.
  const overdue = prefs.futureDueShowBacklog ? overdueCount(source) : 0;
  const coming = r && (buildFutureDue(source, range, false) ?? buildFutureDue({ ...source, dueCounts: new Map([[0, 0]]) }, range, false));
  const dueTip = (title: string, cards: number, running: number): Tip => ({
    title,
    lines: [trs("statistics-cards-due", { cards })],
    rows: [runningTotalRow(num(running))],
  });
  const chart =
    coming &&
    histogramBars(
      coming.histogram,
      () => stateColor.young,
      (b, running) => dueTip(dayLabel(...futureDueDays(b, coming.xMax)), b.value, running),
      (b) => futureDueQuery(b, coming.xMax),
      browse,
      overdue,
    );
  const overdueLabel = tr("browsing-sidebar-overdue");
  return (
    <Panel
      title={tr("statistics-future-due-title")}
      description={tr("statistics-future-due-subtitle")}
      controls={
        source.haveBacklog && (
          <Toggle label={tr("statistics-backlog-checkbox")} checked={prefs.futureDueShowBacklog} onChange={(v) => setPref("futureDueShowBacklog", v)} />
        )
      }
    >
      {r && coming && chart ? (
        <>
          <BarChart
            label={tr("statistics-future-due-title")}
            bars={chart.bars}
            domain={coming.histogram.domain}
            lead={
              overdue > 0
                ? {
                    label: overdueLabel,
                    segments: [{ value: overdue, color: overdueColor }],
                    tip: dueTip(overdueLabel, overdue, overdue),
                    onActivate: () => browse(OVERDUE_QUERY),
                  }
                : undefined
            }
            xEnds={dayEnds(0, lastDay(coming.histogram.bins))}
            line={chart.line}
          />
          {chart.line && <Legend items={[runningTotalKey()]} />}
          <Figures
            items={[
              { label: tr("statistics-total"), value: trs("statistics-reviews", { reviews: r.total }) },
              ...(overdue > 0 ? [{ label: overdueLabel, value: trs("statistics-reviews", { reviews: overdue }) }] : []),
              { label: tr("statistics-average"), value: trs("statistics-reviews-per-day", { count: r.averagePerDay }) },
              { label: tr("statistics-due-tomorrow"), value: trs("statistics-reviews", { reviews: r.dueTomorrow }) },
              { label: tr("statistics-daily-load"), value: trs("statistics-reviews-per-day", { count: r.dailyLoad }) },
            ]}
          />
        </>
      ) : (
        noData()
      )}
    </Panel>
  );
}

/** The day the last bar is labelled with: its own when it covers one, otherwise the end of its range. */
function lastDay(bins: Histogram["bins"]): number {
  const last = bins.filter((b) => b.x1 > b.x0).pop();
  return last ? (last.x1 - last.x0 === 1 ? last.x0 : last.x1) : 0;
}

/* ------------------------------ Calendar ------------------------------ */

const WEEK_STARTS = [0, 1, 5, 6];

export function CalendarSection({ data, revlogRange, prefs, setPref, browse }: SectionProps) {
  const now = new Date();
  const today = ankiToday(now, data.rolloverHour);
  const maxYear = today.getFullYear();
  const totals = useMemo(() => dailyTotals(data.reviews?.count ?? {}), [data]);
  const minYear = useMemo(() => {
    if (revlogRange === "year") return maxYear - 1;
    const oldest = Math.min(0, ...totals.keys());
    return Math.min(maxYear, ankiToday(new Date(+now + oldest * 864e5), data.rolloverHour).getFullYear());
  }, [revlogRange, totals, maxYear, data.rolloverHour]);
  const [year, setYear] = useState<number | null>(null);
  const target = year === null ? null : Math.max(minYear, Math.min(maxYear, year));
  const { start, end } = calendarRange(target, today);
  const cal = buildCalendar(totals, data.rolloverHour, prefs.calendarFirstDayOfWeek, start, end, revlogRange, now);
  const periodLabel = target === null ? ts("lastTwelveMonths") : String(target);
  const weekStarts = ts("weekStarts", { day: weekdayLabel(prefs.calendarFirstDayOfWeek, "long") });

  return (
    <Panel
      title={tr("statistics-calendar-title")}
      description={ts("calendarLead")}
      wide
      controls={
        <>
          <div className="inline-flex items-center gap-0.5" dir="ltr">
            <IconButton
              label={ts("previousPeriod")}
              size="sm"
              disabled={target !== null && target <= minYear}
              onClick={() => setYear(target === null ? maxYear : target - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <span className="min-w-[96px] text-center text-control font-medium tabular text-ink">{periodLabel}</span>
            <IconButton
              label={ts("nextPeriod")}
              size="sm"
              disabled={target === null}
              onClick={() => setYear(target !== null && target < maxYear ? target + 1 : null)}
            >
              <ChevronRight />
            </IconButton>
          </div>
          <WeekStartMenu value={prefs.calendarFirstDayOfWeek} onChange={(d) => setPref("calendarFirstDayOfWeek", d)}>
            <IconButton label={weekStarts} size="sm">
              <CalendarDays />
            </IconButton>
          </WeekStartMenu>
        </>
      }
    >
      {cal ? (
        <Heatmap
          days={cal.days}
          start={cal.start}
          end={cal.end}
          weeks={cal.weeks}
          periodLabel={periodLabel}
          firstDayOfWeek={prefs.calendarFirstDayOfWeek}
          onActivate={(d) => browse(`"prop:rated=${d.day}"`)}
        />
      ) : (
        noData()
      )}
    </Panel>
  );
}

function WeekStartMenu({ value, onChange, children }: { value: number; onChange: (day: number) => void; children: ReactNode }) {
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent>
        <MenuLabel>{ts("weekStart")}</MenuLabel>
        {WEEK_STARTS.map((d) => (
          <MenuCheckItem key={d} choice checked={value === d} onSelect={() => onChange(d)}>
            {weekdayLabel(d, "long")}
          </MenuCheckItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

/* ------------------------------ Reviews ------------------------------ */

const REVIEW_KINDS: { key: "learn" | "relearn" | "young" | "mature" | "filtered"; label: string; color: string }[] = [
  { key: "learn", label: "statistics-counts-learning-cards", color: stateColor.learn },
  { key: "relearn", label: "statistics-counts-relearning-cards", color: stateColor.relearn },
  { key: "young", label: "statistics-counts-young-cards", color: stateColor.young },
  { key: "mature", label: "statistics-counts-mature-cards", color: stateColor.mature },
  { key: "filtered", label: "statistics-counts-filtered-cards", color: filteredColor },
];

export function ReviewsSection({ data, range }: SectionProps) {
  const [showTime, setShowTime] = useState(false);
  const source = useMemo(() => gatherReviews(data), [data]);
  const r = buildReviews(source, range, showTime);

  const valueLabel = (n: number) => (showTime ? timeSpan(n / 1000, false, true, HOURS_UNIT) : trs("statistics-reviews", { reviews: n }));

  let content = noData();
  if (r) {
    const running = cumulative(r.bins);
    const bars: Bar[] = r.bins.map((b, i) => {
      const [s, e] = reviewDays(r, b);
      return {
        x0: b.x0,
        x1: b.x1,
        // bottom to top: the most settled Cards form the base
        segments: [...REVIEW_KINDS].reverse().map((k) => ({ value: b.totals[k.key], color: k.color })),
        tip: {
          title: `${dayLabel(s, e)} · ${valueLabel(totalOf(b.totals))}`,
          rows: [
            ...REVIEW_KINDS.map((k) => ({ label: tr(k.label), value: valueLabel(b.totals[k.key]), color: k.color })),
            runningTotalRow(valueLabel(running[i])),
          ],
        },
      };
    });
    const line = runningLine(r.bins, running);
    const precision = studiedPercentPrecision(r.studiedPercent);
    const figures = [
      {
        label: tr("statistics-days-studied"),
        value: trs("statistics-amount-of-total-with-percentage", {
          amount: r.studiedDays,
          total: r.periodDays,
          percent: precision === "100" ? "100" : num(r.studiedPercent, precision),
        }),
      },
      { label: tr("statistics-total"), value: showTime ? timeSpan(r.total / 1000, false, true, HOURS_UNIT) : trs("statistics-reviews", { reviews: r.total }) },
      {
        label: tr("statistics-average-over-period"),
        value: showTime
          ? trs("statistics-minutes-per-day", { count: Math.round(r.periodAverage / 1000 / 60) })
          : trs("statistics-reviews-per-day", { count: Math.round(r.periodAverage) }),
      },
    ];
    if (r.studiedPercent < 100) {
      figures.push({
        label: tr("statistics-average-for-days-studied"),
        value: showTime
          ? trs("statistics-minutes-per-day", { count: Math.round(r.studiedAverage / 1000 / 60) })
          : trs("statistics-reviews-per-day", { count: Math.round(r.studiedAverage) }),
      });
    }
    if (showTime) {
      figures.push({
        label: tr("statistics-average-answer-time-label"),
        value: answerTime(r.total / 1000, r.totalReviews),
      });
    }
    content = (
      <>
        <BarChart
          label={tr("statistics-reviews-title")}
          bars={bars}
          domain={r.domain}
          xEnds={dayEnds(r.originalXMin, 0)}
          xFormat={absDay}
          {...(showTime && { step: timeStep, yFormat: timeTick })}
          line={line}
        />
        <Legend
          items={[
            ...REVIEW_KINDS.filter((k) => r.bins.some((b) => b.totals[k.key] > 0)).map((k) => ({ label: tr(k.label), color: k.color })),
            ...(line ? [runningTotalKey()] : []),
          ]}
        />
        <Figures items={figures} />
      </>
    );
  }

  return (
    <Panel
      title={tr("statistics-reviews-title")}
      description={tr(showTime ? "statistics-reviews-time-subtitle" : "statistics-reviews-count-subtitle")}
      controls={
        <Segmented
          label={tr("statistics-reviews-title")}
          size="sm"
          value={showTime ? "time" : "count"}
          onChange={(v) => setShowTime(v === "time")}
          options={[
            { value: "count", label: tr("statistics-true-retention-count") },
            { value: "time", label: tr("statistics-reviews-time-checkbox") },
          ]}
        />
      }
    >
      {content}
    </Panel>
  );
}

/* ------------------------------ Card counts ------------------------------ */

const STATE_LABEL: Record<CardState, string> = {
  new: "statistics-counts-new-cards",
  learn: "statistics-counts-learning-cards",
  relearn: "statistics-counts-relearning-cards",
  young: "statistics-counts-young-cards",
  mature: "statistics-counts-mature-cards",
  suspended: "statistics-counts-suspended-cards",
  buried: "statistics-counts-buried-cards",
};

export function CardCountsSection({ data, prefs, setPref, browse }: SectionProps) {
  const { counts, total, xMax } = buildCardCounts(data, prefs.cardCountsSeparateInactive);
  const shown = counts.filter((c) => c.show);
  return (
    <Panel
      title={tr("statistics-counts-title")}
      description={ts("countsLead")}
      controls={
        <Toggle
          label={tr("statistics-counts-separate-suspended-buried-cards")}
          checked={prefs.cardCountsSeparateInactive}
          onChange={(v) => setPref("cardCountsSeparateInactive", v)}
        />
      }
    >
      <div className="flex h-3 gap-0.5 overflow-hidden bg-surface-2" style={{ borderRadius: 3 }} aria-hidden="true">
        {shown
          .filter((c) => c.count > 0)
          .map((c) => (
            <span
              key={c.state}
              className="h-full min-w-[3px] transition-[flex-grow] duration-[var(--dur-slow)] ease-out"
              style={{ flexGrow: c.count / xMax, background: stateColor[c.state] }}
            />
          ))}
      </div>
      <div className="-mx-2 mt-4 flex flex-col gap-0.5 @min-[560px]/panel:grid @min-[560px]/panel:grid-cols-4 @min-[560px]/panel:gap-1">
        {shown.map((c) => {
          const share = `${num((c.count / xMax) * 100, 2, c.count > 0 ? 2 : 0)}%`;
          return (
            <button
              key={c.state}
              type="button"
              data-state-query={c.query}
              onClick={() => browse(c.query)}
              className="flex min-h-7 items-center gap-2 rounded-[8px] px-2 text-start transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0 @min-[560px]/panel:flex-col @min-[560px]/panel:items-start @min-[560px]/panel:gap-0.5 @min-[560px]/panel:py-2"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 text-caption text-ink-2">
                <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: stateColor[c.state] }} aria-hidden="true" />
                <span className="truncate">{tr(STATE_LABEL[c.state])}</span>
              </span>
              <span className="ms-auto inline-flex items-baseline gap-1.5 tabular @min-[560px]/panel:ms-0">
                <span className={cn("text-control @min-[560px]/panel:text-heading", c.count > 0 ? "font-semibold text-ink" : "font-normal text-ink-3")}>
                  {num(c.count)}
                </span>
                <span className="w-[56px] text-end text-caption text-ink-3 @min-[560px]/panel:w-auto @min-[560px]/panel:text-start">
                  {share}
                </span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          data-state-query=""
          onClick={() => browse("")}
          className="flex min-h-7 items-center gap-2 rounded-[8px] px-2 text-start transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0 @min-[560px]/panel:flex-col @min-[560px]/panel:items-start @min-[560px]/panel:gap-0.5 @min-[560px]/panel:py-2"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 text-caption text-ink-2">
            <span className="size-2.5 shrink-0 @min-[560px]/panel:hidden" aria-hidden="true" />
            <span className="truncate">{tr("statistics-counts-total-cards")}</span>
          </span>
          <span className="ms-auto inline-flex items-baseline gap-1.5 tabular @min-[560px]/panel:ms-0">
            <span className={cn("text-control @min-[560px]/panel:text-heading", total > 0 ? "font-semibold text-ink" : "font-normal text-ink-3")}>
              {num(total)}
            </span>
            <span className="w-[56px] @min-[560px]/panel:hidden" aria-hidden="true" />
          </span>
        </button>
      </div>
      {/* Screen-reader table keeping the full breakdown with counts and percentages. */}
      <table className="sr-only">
        <tbody>
          {shown.map((c) => (
            <tr key={c.state}>
              <th scope="row">{tr(STATE_LABEL[c.state])}</th>
              <td className={figureClass(c.count)}>{num(c.count)}</td>
              <td>{num((c.count / xMax) * 100, 2, c.count > 0 ? 2 : 0)}%</td>
            </tr>
          ))}
          <tr>
            <th scope="row">{tr("statistics-counts-total-cards")}</th>
            <td className={figureClass(total, "font-semibold")}>{num(total)}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </Panel>
  );
}

/* ------------------------------ Intervals and stability ------------------------------ */

function IntervalRangeControl({ value, onChange }: { value: IntervalRange; onChange: (v: IntervalRange) => void }) {
  return (
    <Segmented
      label={ts("period")}
      size="sm"
      value={value}
      onChange={onChange}
      options={[
        { value: "month", label: capitalize(timeSpan(MONTH)) },
        { value: "p50", label: "50%" },
        { value: "p95", label: "95%" },
        { value: "all", label: capitalize(tr("statistics-range-all-time")) },
      ]}
    />
  );
}

function IntervalsLike({ data, browse, fsrs }: SectionProps & { fsrs: boolean }) {
  const [range, setRange] = useState<IntervalRange>("p95");
  const raw = fsrs ? data.stability?.intervals : data.intervals?.intervals;
  const r = useMemo(() => buildIntervalsFromMap(raw, range, fsrs), [raw, range, fsrs]);
  const title = tr(fsrs ? "statistics-card-stability-title" : "statistics-intervals-title");
  const color = (days: number) => (fsrs ? measureColor : days >= 21 ? stateColor.mature : stateColor.young);
  const chart =
    r &&
    histogramBars(
      r.histogram,
      color,
      (b, running) => ({
        title: intervalLabel(b.x0, b.x1, b.value, fsrs),
        rows: [runningTotalRow(`‎${num((running / r.histogram.total) * 100, 1)}%`)],
      }),
      (b) => intervalQuery(b, fsrs),
      browse,
    );
  return (
    <Panel
      title={title}
      description={tr(fsrs ? "statistics-card-stability-subtitle" : "statistics-intervals-subtitle")}
      controls={<IntervalRangeControl value={range} onChange={setRange} />}
    >
      {r && chart ? (
        <>
          <BarChart
            label={title}
            bars={chart.bars}
            domain={r.histogram.domain}
            grow={!fsrs}
            line={chart.line && { ...chart.line, points: chart.line.points.map(([day, cards]) => [day, cards / r.histogram.total]), share: true }}
          />
          {chart.line && (
            <Legend
              items={[
                ...(["young", "mature"] as const)
                  .filter((state) => r.histogram.bins.some((b) => b.value > 0 && color(b.x0) === stateColor[state]))
                  .map((state) => ({ label: tr(STATE_LABEL[state]), color: stateColor[state] })),
                runningTotalKey(),
              ]}
            />
          )}
          <Figures
            items={[
              {
                label: tr(fsrs ? "statistics-median-stability" : "statistics-median-interval"),
                value: timeSpan(r.median * 86400, false),
              },
            ]}
          />
        </>
      ) : (
        noData()
      )}
    </Panel>
  );
}

export function IntervalsSection(props: SectionProps) {
  return <IntervalsLike {...props} fsrs={false} />;
}

export function StabilitySection(props: SectionProps) {
  return <IntervalsLike {...props} fsrs />;
}

/* ------------------------------ Ease, difficulty, retrievability ------------------------------ */

const pct = (n: number) => `${num(n, 0)}%`;

export function EaseSection({ data, browse }: SectionProps) {
  const h = buildEase(data.eases?.eases);
  const chart =
    h &&
    histogramBars(
      h,
      () => measureColor,
      (b) => ({ title: trs("statistics-card-ease-tooltip", { cards: b.value, percent: easePercentLabel(b) }) }),
      easeQuery,
      browse,
    );
  return (
    <Panel title={tr("statistics-card-ease-title")} description={tr("statistics-card-ease-subtitle")}>
      {h && chart ? (
        <>
          <BarChart label={tr("statistics-card-ease-title")} bars={chart.bars} domain={h.domain} xFormat={pct} grow />
          <Figures items={[{ label: tr("statistics-median-ease"), value: pct(data.eases?.average ?? 0) }]} />
        </>
      ) : (
        noData()
      )}
    </Panel>
  );
}

function PercentageRangeControl({ value, onChange }: { value: PercentageRange; onChange: (v: PercentageRange) => void }) {
  return (
    <Segmented
      label={ts("period")}
      size="sm"
      value={value}
      onChange={onChange}
      options={[
        { value: "p50", label: "50%" },
        { value: "p95", label: "95%" },
        { value: "p100", label: "100%" },
        { value: "all", label: capitalize(tr("statistics-range-all-time")) },
      ]}
    />
  );
}

export function DifficultySection({ data, browse }: SectionProps) {
  const [range, setRange] = useState<PercentageRange>("all");
  const h = buildPercentage(data.difficulty?.eases, range);
  const chart =
    h &&
    histogramBars(
      h,
      () => measureColor,
      (b) => ({ title: trs("statistics-card-difficulty-tooltip", { cards: b.value, percent: `${b.x0}%-${b.x1}%` }) }),
      (b) => percentQuery("d", b),
      browse,
    );
  return (
    <Panel
      title={tr("statistics-card-difficulty-title")}
      description={tr("statistics-card-difficulty-subtitle2")}
      controls={<PercentageRangeControl value={range} onChange={setRange} />}
    >
      {h && chart ? (
        <>
          <BarChart label={tr("statistics-card-difficulty-title")} bars={chart.bars} domain={h.domain} xFormat={pct} />
          <Figures items={[{ label: tr("statistics-median-difficulty"), value: pct(data.difficulty?.average ?? 0) }]} />
        </>
      ) : (
        noData()
      )}
    </Panel>
  );
}

export function RetrievabilitySection({ data, browse }: SectionProps) {
  const [range, setRange] = useState<PercentageRange>("all");
  const h = buildPercentage(data.retrievability?.retrievability, range);
  const chart =
    h &&
    histogramBars(
      h,
      () => measureColor,
      (b) => ({ title: trs("statistics-retrievability-tooltip", { cards: b.value, percent: `${b.x0}%-${b.x1}%` }) }),
      (b) => percentQuery("r", b),
      browse,
    );
  const r = data.retrievability;
  return (
    <Panel
      title={tr("statistics-card-retrievability-title")}
      description={tr("statistics-retrievability-subtitle")}
      controls={<PercentageRangeControl value={range} onChange={setRange} />}
    >
      {h && chart ? (
        <>
          <BarChart label={tr("statistics-card-retrievability-title")} bars={chart.bars} domain={h.domain} xFormat={pct} grow />
          <Figures
            items={[
              { label: tr("statistics-average-retrievability"), value: pct(r?.average ?? 0) },
              {
                label: tr("statistics-estimated-total-knowledge"),
                value: `${trs("statistics-cards", { cards: +(r?.sumByCard ?? 0).toFixed(0) })} / ${trs("statistics-notes", {
                  notes: +(r?.sumByNote ?? 0).toFixed(0),
                })}`,
              },
            ]}
          />
        </>
      ) : (
        noData()
      )}
    </Panel>
  );
}

/* ------------------------------ True retention ------------------------------ */

const PERIOD_LABEL: Record<RetentionPeriod, string> = {
  today: "statistics-true-retention-today",
  yesterday: "statistics-true-retention-yesterday",
  week: "statistics-true-retention-week",
  month: "statistics-true-retention-month",
  year: "statistics-true-retention-year",
  allTime: "statistics-true-retention-all-time",
};

function retention(passed: number, failed: number): string {
  const ratio = retentionRatio(passed, failed);
  return ratio === null ? "–" : percentFormat(ratio);
}

export function TrueRetentionSection({ data, revlogRange }: SectionProps) {
  const [mode, setMode] = useState<"young" | "mature" | "summary">("summary");
  const rows = buildTrueRetention(data, revlogRange);
  const th = "pb-2 text-end text-micro font-semibold text-ink-3";
  const td = "py-1.5 text-end tabular";
  return (
    <Panel
      title={tr("statistics-true-retention-title")}
      description={tr("statistics-true-retention-subtitle")}
      controls={
        <Segmented
          label={tr("statistics-true-retention-title")}
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: "young", label: tr("statistics-true-retention-young") },
            { value: "mature", label: tr("statistics-true-retention-mature") },
            { value: "summary", label: tr("statistics-true-retention-all") },
          ]}
        />
      }
    >
      {rows ? (
        <>
          <table className="w-full max-w-[640px] table-fixed border-collapse text-control">
            <colgroup>
              <col className="w-[28%]" />
              {mode === "summary" ? (
                <>
                  <col className="w-[18%]" />
                  <col className="w-[18%]" />
                  <col className="w-[18%]" />
                  <col className="w-[18%]" />
                </>
              ) : (
                <>
                  <col className="w-[24%]" />
                  <col className="w-[24%]" />
                  <col className="w-[24%]" />
                </>
              )}
            </colgroup>
            <thead>
              <tr className="border-b border-line">
                <td />
                {mode === "summary" ? (
                  <>
                    <th scope="col" className={th}>
                      {tr("statistics-true-retention-young")}
                    </th>
                    <th scope="col" className={th}>
                      {tr("statistics-true-retention-mature")}
                    </th>
                    <th scope="col" className={th}>
                      {tr("statistics-true-retention-total")}
                    </th>
                    <th scope="col" className={th}>
                      {tr("statistics-true-retention-count")}
                    </th>
                  </>
                ) : (
                  <>
                    <th scope="col" className={th}>
                      {tr("statistics-true-retention-pass")}
                    </th>
                    <th scope="col" className={th}>
                      {tr("statistics-true-retention-fail")}
                    </th>
                    <th scope="col" className={th}>
                      {tr("statistics-true-retention-retention")}
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const passed = mode === "young" ? row.youngPassed : row.maturePassed;
                const failed = mode === "young" ? row.youngFailed : row.matureFailed;
                const totalPassed = row.youngPassed + row.maturePassed;
                const totalFailed = row.youngFailed + row.matureFailed;
                return (
                  <tr key={row.period} className="border-b border-line last:border-b-0">
                    <th scope="row" className="py-1.5 pe-3 text-start font-normal text-ink-2">
                      {tr(PERIOD_LABEL[row.period])}
                    </th>
                    {mode === "summary" ? (
                      <>
                        <td className={`${td} ${figureClass(row.youngPassed + row.youngFailed, "")}`}>{retention(row.youngPassed, row.youngFailed)}</td>
                        <td className={`${td} ${figureClass(row.maturePassed + row.matureFailed, "")}`}>{retention(row.maturePassed, row.matureFailed)}</td>
                        <td className={`${td} ${figureClass(totalPassed + totalFailed, "font-semibold")}`}>{retention(totalPassed, totalFailed)}</td>
                        <td className={`${td} text-ink-3`}>{num(totalPassed + totalFailed)}</td>
                      </>
                    ) : (
                      <>
                        <td className={`${td} ${figureClass(passed, "")}`}>{num(passed)}</td>
                        <td className={`${td} ${figureClass(failed, "")}`}>{num(failed)}</td>
                        <td className={`${td} ${figureClass(passed + failed, "font-semibold")}`}>{retention(passed, failed)}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-caption leading-relaxed text-ink-3">{tr("statistics-true-retention-tooltip")}</p>
        </>
      ) : (
        noData()
      )}
    </Panel>
  );
}

/* ------------------------------ Hours ------------------------------ */

export function HoursSection({ data, range }: SectionProps) {
  const r = buildHours(data, range);
  let content = noData();
  if (r) {
    const bars: Bar[] = r.hours.map((h) => ({
      x0: h.hour,
      x1: h.hour + 1,
      segments: [{ value: h.total, color: measureColor }],
      tip: {
        title: trs("statistics-hours-range", { hourStart: h.hour, hourEnd: h.hour + 1 }),
        lines: [
          trs("statistics-reviews", { reviews: h.total }),
          trs("statistics-hours-correct", {
            correct: h.correct,
            total: h.total,
            percent: h.total ? (h.correct / h.total) * 100 : 0,
          }),
        ],
      },
    }));
    const points = r.hours.map((h): [number, number] => [h.hour + 0.5, h.total ? h.correct / h.total : 0]);
    content = (
      <>
        <BarChart
          label={tr("statistics-hours-title")}
          bars={bars}
          domain={[0, 24]}
          xTicks={r.hours.filter((h) => h.hour % 2 === 0).map((h) => ({ value: h.hour + 0.5, label: String(h.hour) }))}
          line={{ points, share: true, defined: (i) => r.hours[i].total > 0 }}
        />
        <Legend
          items={[
            { label: tr("statistics-reviews-title"), color: measureColor },
            { label: hasOwnWords() ? ts("correct") : tr("statistics-true-retention-pass"), color: lineColor, line: true },
          ]}
        />
      </>
    );
  }
  return (
    <Panel title={tr("statistics-hours-title")} description={tr("statistics-hours-subtitle")}>
      {content}
    </Panel>
  );
}

/* ------------------------------ Answer buttons ------------------------------ */

const GROUP_LABEL: Record<ButtonGroup, string> = {
  learning: "statistics-counts-learning-cards",
  young: "statistics-counts-young-cards",
  mature: "statistics-counts-mature-cards",
};
const BUTTON_LABEL = ["studying-again", "studying-hard", "studying-good", "studying-easy"];

export function ButtonsSection({ data, range }: SectionProps) {
  const r = buildButtons(data, range);
  let content = noData();
  if (r) {
    const groups: ButtonGroup[] = ["learning", "young", "mature"];
    // each group spans 6 slots: padding, four buttons, padding
    const bars: Bar[] = r.data.map((d) => {
      const g = groups.indexOf(d.group);
      const groupTotal = r.groups[d.group].total;
      const x0 = g * 6 + d.button;
      return {
        x0,
        x1: x0 + 1,
        segments: [{ value: d.count, color: answerColor[d.button - 1] }],
        tip: {
          title: `${tr("statistics-answer-buttons-button-number")}: ${d.button} (${tr(BUTTON_LABEL[d.button - 1])})`,
          lines: [
            `${tr("statistics-answer-buttons-button-pressed")}: ${num(d.count)} (${groupTotal ? num((d.count / groupTotal) * 100) : "0"}%)`,
            `${trs("statistics-hours-correct", {
              correct: r.groups[d.group].correct,
              total: groupTotal,
              percent: r.groups[d.group].total ? num(r.groups[d.group].percent) : "0",
            })} ${tr("statistics-hours-correct-info")}`,
          ],
        },
      };
    });
    content = (
      <>
        <BarChart
          label={tr("statistics-answer-buttons-title")}
          bars={bars}
          domain={[0, 18]}
          xTicks={groups.map((g, i) => ({ value: i * 6 + 3, label: tr(GROUP_LABEL[g]) }))}
        />
        <Legend items={BUTTON_LABEL.map((key, i) => ({ label: tr(key), color: answerColor[i] }))} />
        <Figures
          items={groups.map((g) => ({
            label: tr(GROUP_LABEL[g]),
            value: trs("statistics-hours-correct", {
              correct: r.groups[g].correct,
              total: r.groups[g].total,
              percent: r.groups[g].total ? num(r.groups[g].percent) : "0",
            }),
          }))}
        />
      </>
    );
  }
  return (
    <Panel title={tr("statistics-answer-buttons-title")} description={tr("statistics-answer-buttons-subtitle")}>
      {content}
    </Panel>
  );
}

/* ------------------------------ Added ------------------------------ */

export function AddedSection({ data, range, browse }: SectionProps) {
  const r = buildAdded(data.added?.added ?? {}, range);
  const chart =
    r &&
    histogramBars(
      r.histogram,
      () => stateColor.new,
      (b, running) => ({
        title: dayLabel(b.x0, b.x1),
        lines: [trs("statistics-cards", { cards: b.value })],
        rows: [runningTotalRow(trs("statistics-cards", { cards: running }))],
      }),
      addedQuery,
      browse,
    );
  return (
    <Panel title={tr("statistics-added-title")} description={tr("statistics-added-subtitle")} wide>
      {r && chart ? (
        <>
          <BarChart
            label={tr("statistics-added-title")}
            bars={chart.bars}
            domain={r.histogram.domain}
            xEnds={dayEnds(r.histogram.domain[0], 0)}
            xFormat={absDay}
            line={chart.line}
          />
          {chart.line && <Legend items={[runningTotalKey()]} />}
          <Figures
            items={[
              { label: tr("statistics-total"), value: trs("statistics-cards", { cards: r.total }) },
              { label: tr("statistics-average"), value: trs("statistics-cards-per-day", { count: r.perDay }) },
            ]}
          />
        </>
      ) : (
        noData()
      )}
    </Panel>
  );
}
