// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The FSRS forgetting curve, drawn as a plain SVG line chart matching Statistics' T-02 style. */
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { Segmented } from "@/components/ui";
import type { CardStatsResponse_StatsRevlogEntry as RevlogEntry } from "@/lib/anki/proto/anki/stats_pb";
import { languages, tr } from "@/lib/i18n";
import { tci } from "@/lib/strings/card-info";
import { TipCard, tipText, useWidth, type Tip } from "@/screens/stats/Chart";
import { lineColor } from "@/screens/stats/colors";
import { timeSpan } from "@/screens/stats/format";
import { linear, ticks } from "@/screens/stats/scale";

import { availableRanges, calculateMaxDays, filterRevlog, prepareData, thin, TimeRange, type CurvePoint } from "./curve";

const HEIGHT = 240;
const MARGIN = { top: 16, right: 16, bottom: 30, left: 44 };

const rangeKeys: Record<TimeRange, string> = {
  [TimeRange.Week]: "card-stats-fsrs-forgetting-curve-first-week",
  [TimeRange.Month]: "card-stats-fsrs-forgetting-curve-first-month",
  [TimeRange.Year]: "card-stats-fsrs-forgetting-curve-first-year",
  [TimeRange.AllTime]: "card-stats-fsrs-forgetting-curve-all-time",
};

export interface ForgettingCurveProps {
  revlog: RevlogEntry[];
  desiredRetention: number;
  decay: number;
  /** Fixed SVG width for tests without layout. */
  width?: number;
  /** Initial hovered point index for tests. */
  initialHover?: number | null;
}

export function ForgettingCurve({
  revlog,
  desiredRetention,
  decay,
  width: fixedWidth,
  initialHover = null,
}: ForgettingCurveProps) {
  // Fixed for the dialog's life so the curve does not creep while it is open.
  const [now] = useState(() => Date.now() / 1000);
  const filtered = useMemo(() => filterRevlog(revlog), [revlog]);
  const allDays = useMemo(() => calculateMaxDays(filtered, TimeRange.AllTime, now), [filtered, now]);
  const { ranges, initial } = useMemo(() => availableRanges(allDays), [allDays]);
  const [range, setRange] = useState<TimeRange>(initial);
  const [ref, measuredWidth] = useWidth<HTMLDivElement>();
  const width = fixedWidth ?? measuredWidth;
  const [hover, setHover] = useState<number | null>(initialHover);
  const tipRef = useRef<HTMLDivElement>(null);
  const [tipW, setTipW] = useState(200);
  const [tipReady, setTipReady] = useState(false);
  const titleId = useId();

  useLayoutEffect(() => {
    if (tipRef.current) {
      setTipW(tipRef.current.offsetWidth);
      setTipReady(true);
    } else {
      setTipReady(false);
    }
  }, [hover]);

  const data = useMemo(() => {
    const maxDays = calculateMaxDays(filtered, range, now);
    return thin(prepareData(filtered, maxDays, decay, now), Math.max(200, width));
  }, [filtered, range, decay, now, width]);

  if (filtered.length === 0) return null;

  const inner = Math.max(0, width - MARGIN.left - MARGIN.right);
  const bottom = HEIGHT - MARGIN.bottom;
  const t0 = data[0]?.time ?? now;
  const t1 = data[data.length - 1]?.time ?? now + 1;
  const minR = data.length ? Math.min(...data.map((d) => d.retrievability)) : 0;
  const yMin = Math.max(0, 100 - 1.2 * (100 - minR));
  const x = linear([t0, t1 === t0 ? t0 + 1 : t1], [MARGIN.left, MARGIN.left + inner]);
  const y = linear([yMin, 100], [bottom, MARGIN.top]);
  const path = (points: CurvePoint[]) =>
    points.map((d, i) => `${i ? "L" : "M"}${x(d.time).toFixed(1)},${y(d.retrievability).toFixed(1)}`).join("");
  const past = data.filter((d) => d.time <= now);
  const future = data.filter((d) => d.time >= now);
  const areaPath =
    data.length >= 2
      ? `M${x(data[0].time).toFixed(1)},${bottom}` +
        data.map((d) => `L${x(d.time).toFixed(1)},${y(d.retrievability).toFixed(1)}`).join("") +
        `L${x(data[data.length - 1].time).toFixed(1)},${bottom}Z`
      : "";
  const yTicks = ticks(yMin, 100, 5);
  const xTicks = ticks(t0, t1, Math.max(2, Math.min(6, Math.floor(inner / 110))));
  const spanDays = (t1 - t0) / 86400;
  const dateFormat = (seconds: number) =>
    new Date(seconds * 1000).toLocaleDateString(languages(), spanDays > 365 ? { year: "numeric", month: "short" } : { month: "short", day: "numeric" });
  const desired = desiredRetention * 100;

  const point = hover !== null ? (data[hover] ?? null) : null;

  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0;
    let bestDist = Infinity;
    data.forEach((d, i) => {
      const dist = Math.abs(x(d.time) - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    setHover(best);
  };

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const stepSize = Math.max(1, Math.round(data.length / 50));
    let next: number | null = null;
    if (e.key === "ArrowRight") next = Math.min(data.length - 1, (hover ?? -1) + stepSize);
    else if (e.key === "ArrowLeft") next = Math.max(0, (hover ?? data.length) - stepSize);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = data.length - 1;
    else if (e.key === "Escape" && hover !== null) {
      e.stopPropagation();
      setHover(null);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      setHover(next);
    }
  };

  const tip: Tip | null = point
    ? {
        title: new Date(point.time * 1000).toLocaleString(
          languages(),
          spanDays >= 365 ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" },
        ),
        rows: [
          { label: tr("card-stats-review-log-elapsed-time"), value: timeSpan(point.elapsedDaysSinceLastReview * 86400) },
          { label: tr("card-stats-fsrs-retrievability"), value: `${point.retrievability.toFixed(2)}%` },
          { label: tr("card-stats-fsrs-stability"), value: timeSpan(point.stability * 86400) },
        ],
      }
    : null;

  const px = point ? x(point.time) : 0;
  const secondHalf = px > MARGIN.left + inner / 2;
  const tipLeft = Math.max(0, Math.min(width - tipW, secondHalf ? px - 10 - tipW : px + 10));

  return (
    <section aria-labelledby={titleId}>
      <div className="mb-2 flex flex-wrap items-center gap-3 px-1">
        <h3 id={titleId} className="me-auto text-control font-semibold text-ink">
          {tr("card-stats-fsrs-forgetting-curve-title")}
        </h3>
        {ranges.length > 0 && (
          <Segmented
            label={tci("timeRange")}
            size="sm"
            value={String(range)}
            options={ranges.map((r) => ({ value: String(r), label: tr(rangeKeys[r]) }))}
            onChange={(v) => {
              setHover(null);
              setRange(Number(v) as TimeRange);
            }}
          />
        )}
      </div>
      <div className="rounded-[12px] border border-line bg-surface px-3 pb-3 pt-3">
        <p className="mb-2 px-1 text-caption text-ink-2">{tci("curveLead")}</p>
        <div ref={ref} className="relative">
          {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-labelledby={titleId}
            aria-describedby={`${titleId}-keys`}
            className="block overflow-visible rounded-[6px] outline-offset-2"
            onPointerMove={onPointer}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onKey}
            onFocus={(e) => {
              if (hover === null && data.length && e.currentTarget.matches(":focus-visible")) setHover(data.length - 1);
            }}
            onBlur={() => setHover(null)}
          >
            <g className="text-ink-3" fontSize={11}>
              {yTicks.map((v) => (
                <g key={`y${v}`}>
                  <line x1={MARGIN.left} x2={MARGIN.left + inner} y1={y(v)} y2={y(v)} stroke="var(--line-soft)" />
                  <text x={MARGIN.left - 8} y={y(v)} dy="0.32em" textAnchor="end" fill="currentColor" className="tabular">
                    {v}%
                  </text>
                </g>
              ))}
              {xTicks.map((v) => (
                <text key={`x${v}`} x={x(v)} y={bottom + 18} textAnchor="middle" fill="currentColor" className="tabular">
                  {dateFormat(v)}
                </text>
              ))}
              <line x1={MARGIN.left} x2={MARGIN.left + inner} y1={bottom} y2={bottom} stroke="var(--line-strong)" />
            </g>

            {areaPath && <path d={areaPath} fill="var(--ink)" fillOpacity={0.05} pointerEvents="none" />}

            {desired > yMin && (
              <g>
                <line
                  x1={MARGIN.left}
                  x2={MARGIN.left + inner}
                  y1={y(desired)}
                  y2={y(desired)}
                  stroke="var(--ink-3)"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                <text x={MARGIN.left + inner} y={y(desired) - 5} textAnchor="end" fontSize={11} fill="var(--ink-3)" className="tabular">
                  {tr("card-stats-fsrs-forgetting-curve-desired-retention")} {desired.toFixed(0)}%
                </text>
              </g>
            )}

            {now >= t0 && now <= t1 && (
              <line x1={x(now)} x2={x(now)} y1={MARGIN.top} y2={bottom} stroke="var(--line-strong)" />
            )}

            <g fill="none" strokeLinejoin="round" strokeLinecap="round" pointerEvents="none">
              <path d={path(past)} stroke="var(--surface)" strokeWidth={3.5} />
              <path d={path(past)} stroke={lineColor} strokeWidth={1.5} />
              {future.length > 1 && (
                <>
                  <path d={path(future)} stroke="var(--surface)" strokeWidth={3.5} strokeDasharray="4 4" />
                  <path d={path(future)} stroke={lineColor} strokeWidth={1.5} strokeDasharray="4 4" />
                </>
              )}
            </g>

            {point && (
              <g pointerEvents="none">
                <line x1={px} x2={px} y1={MARGIN.top} y2={bottom} stroke="var(--line-strong)" />
                <circle cx={px} cy={y(point.retrievability)} r={5.5} fill="var(--surface)" />
                <circle cx={px} cy={y(point.retrievability)} r={3.5} fill={lineColor} />
              </g>
            )}
          </svg>
          )}
          {width > 0 && tip && (
            <div
              ref={tipRef}
              className="pointer-events-none absolute z-10"
              style={{
                left: tipLeft,
                top: 8,
                transition: tipReady ? "left var(--dur-fast) var(--ease-out)" : undefined,
              }}
            >
              <TipCard tip={tip} />
            </div>
          )}
        </div>
        <p id={`${titleId}-keys`} className="sr-only">
          {tci("curveKeys")}
        </p>
        <p className="sr-only" aria-live="polite">
          {tip ? tipText(tip) : ""}
        </p>
      </div>
    </section>
  );
}
