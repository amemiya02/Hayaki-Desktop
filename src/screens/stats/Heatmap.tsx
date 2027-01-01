// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The review calendar: one square per day, shaded by reviews. */
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { firstLanguage, localizedDate } from "@/lib/i18n";
import { ts } from "@/lib/strings/stats";

import { labelWidth, LABEL_SIZE } from "./axis";
import type { CalendarDay } from "./calendar";
import { countDays, countWeeks, dayShades, floorWeek, offsetDay } from "./calendar";
import { TipCard, useShownOnce, useWidth, type Tip } from "./Chart";
import { heatColors } from "./colors";
import { trs, weekdayLabel } from "./format";

const LABEL_W = 22;
const MONTH_H = 16;
/** Smaller squares can be neither told apart nor hit. */
const MIN_CELL = 4;
const MONTH_MIN_GAP = 28;
const JAN_YEAR_SPACE = 64;
const TIP_W = 200;

export interface HeatmapProps {
  days: CalendarDay[];
  start: Date;
  end: Date;
  weeks: number;
  periodLabel: string;
  firstDayOfWeek: number;
  onActivate: (day: CalendarDay) => void;
}

export function Heatmap(props: HeatmapProps) {
  const [box, width] = useWidth<HTMLDivElement>();
  const shown = useShownOnce(box, width > 0);
  return <div ref={box}>{width > 0 && <HeatmapBody {...props} width={width} shown={shown} />}</div>;
}

/** The calendar drawn at a known width. */
export function HeatmapBody({
  days,
  start,
  end,
  weeks,
  periodLabel,
  firstDayOfWeek,
  onActivate,
  width,
  shown,
}: HeatmapProps & { width: number; shown: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [scrolled, setScrolled] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const descId = useId();

  const sorted = useMemo(() => [...days].sort((a, b) => +a.date - +b.date), [days]);
  const interactive = useMemo(() => sorted.map((d, i) => (d.future ? -1 : i)).filter((i) => i >= 0), [sorted]);
  const shades = useMemo(() => dayShades(days.filter((d) => !d.future).map((d) => d.count)), [days]);

  // The range fills the panel. Zoomed in, the page can be too narrow for it; it then scrolls inside the panel.
  const room = (width - LABEL_W) / weeks;
  const gap = room > 10 ? 3 : room > 7 ? 2 : 1;
  const pitch = Math.max(MIN_CELL + gap, (width - LABEL_W + gap) / weeks);
  const cell = pitch - gap;
  const height = MONTH_H + pitch * 7;
  const gridW = LABEL_W + pitch * weeks - gap;
  const scrolls = gridW - width >= 1;
  const cellRadius = Math.min(2.5, cell / 4);

  const months = useMemo(() => {
    const weekday = [0, 1, 5, 6].includes(firstDayOfWeek) ? firstDayOfWeek : 0;
    const raw: { week: number; first: Date; month: number; short: string }[] = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor <= end) {
      const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const ws = floorWeek(first, weekday);
      const firstFull = countDays(ws, first) === 0 ? first : offsetDay(ws, 7);
      if (firstFull >= start && firstFull <= end) {
        const week = countWeeks(start, firstFull, weekday);
        if (week >= 0 && week < weeks) {
          raw.push({
            week,
            first,
            month: first.getMonth(),
            short: first.toLocaleDateString(firstLanguage(), { month: "short" }),
          });
        }
      }
      cursor.setMonth(cursor.getMonth() + 1);
    }

    const placed: { week: number; first: Date; month: number; x: number; label: string }[] = [];
    for (const m of raw) {
      const x = LABEL_W + m.week * pitch;
      const prev = placed.at(-1);
      if (prev && x - prev.x < Math.max(MONTH_MIN_GAP, labelWidth(prev.label) + 4)) continue;
      placed.push({ week: m.week, first: m.first, month: m.month, x, label: m.short });
    }
    return placed.map((m, i) => {
      if (m.month !== 0) return m;
      const nextX = placed[i + 1]?.x ?? gridW;
      const space = Math.min(nextX, gridW) - m.x;
      if (space < JAN_YEAR_SPACE) return m;
      return { ...m, label: m.first.toLocaleDateString(firstLanguage(), { month: "short", year: "numeric" }) };
    });
  }, [start, end, weeks, firstDayOfWeek, pitch, gridW]);

  const weekdays = Array.from({ length: 7 }, (_, i) => (firstDayOfWeek + i) % 7);

  const tipFor = (d: CalendarDay): Tip => ({
    title: localizedDate(d.date, { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
    lines: [trs("statistics-reviews", { reviews: d.count })],
  });

  /** Scrolls no further than it takes to have the day beside the weekday names or the panel's edge. */
  const reveal = (d: CalendarDay | undefined) => {
    const el = scroller.current;
    if (!el || !d) return;
    const x = LABEL_W + d.weekNumber * pitch;
    el.scrollLeft = Math.max(x + cell - width, Math.min(el.scrollLeft, x - LABEL_W));
  };
  // A narrow card opens with its end in view, and returns there when the period or zoom changes.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (scrolls) el.scrollLeft = el.scrollWidth - el.clientWidth;
    else el.scrollLeft = 0;
    setScrolled(el.scrollLeft);
  }, [periodLabel, width, scrolls]);

  const move = (e: KeyboardEvent) => {
    if (!interactive.length) return;
    const pos = active === null ? interactive.length - 1 : interactive.indexOf(active);
    let next: number | null = null;
    if (e.key === "ArrowRight") next = pos + 7;
    else if (e.key === "ArrowLeft") next = pos - 7;
    else if (e.key === "ArrowDown") next = pos + 1;
    else if (e.key === "ArrowUp") next = pos - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = interactive.length - 1;
    else if (e.key === "Enter" && active !== null && sorted[active] && !sorted[active].future && sorted[active].count > 0) {
      onActivate(sorted[active]);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      const clamped = Math.max(0, Math.min(interactive.length - 1, next));
      const idx = interactive[clamped];
      setKeyboard(true);
      setActive(idx);
      reveal(sorted[idx]);
    }
  };

  const activeDay = active !== null ? (sorted[active] ?? null) : null;
  const ax = activeDay ? LABEL_W + activeDay.weekNumber * pitch : 0;
  const tipW = Math.min(TIP_W, width);

  return (
    <div>
      <div className="relative flow-root w-full select-none">
        {/* 6px of its own around the grid, or it would cut the mark of a day at the edge */}
        <div
          ref={scroller}
          dir="ltr"
          className={scrolls ? "-m-1.5 overflow-x-auto p-1.5" : undefined}
          onScroll={(e) => setScrolled(e.currentTarget.scrollLeft)}
        >
          <svg
            width={gridW}
            height={height}
            tabIndex={0}
            role="group"
            aria-label={`${trs("statistics-calendar-title")} ${periodLabel}`}
            aria-describedby={descId}
            className="block overflow-visible rounded-[6px] outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            onKeyDown={move}
            onFocus={(e) => {
              if (active === null && interactive.length && e.currentTarget.matches(":focus-visible")) {
                const idx = interactive[interactive.length - 1];
                setKeyboard(true);
                setActive(idx);
                reveal(sorted[idx]);
              }
            }}
            onBlur={() => {
              setKeyboard(false);
              setActive(null);
            }}
            onPointerLeave={() => !keyboard && setActive(null)}
          >
            {months.map((m) => (
              <text key={`${m.first.getFullYear()}-${m.month}`} x={m.x} y={11} fontSize={LABEL_SIZE} fill="var(--ink-3)">
                {m.label}
              </text>
            ))}
            {weekdays.map((d, i) =>
              i % 2 === 1 || pitch >= 12 ? (
                <text
                  key={d}
                  x={LABEL_W - 6}
                  y={MONTH_H + i * pitch + cell / 2}
                  dy="0.35em"
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--ink-3)"
                >
                  {weekdayLabel(d)}
                </text>
              ) : null,
            )}
            {sorted.map((d, i) => {
              const x = LABEL_W + d.weekNumber * pitch;
              const y = MONTH_H + d.weekDay * pitch;
              const fill = d.future ? "var(--surface-2)" : heatColors[shown ? (shades.get(d.count) ?? 0) : 0];
              return (
                <g key={`${d.weekNumber}-${d.weekDay}`}>
                  <rect
                    x={x}
                    y={y}
                    width={cell}
                    height={cell}
                    rx={cellRadius}
                    fill={fill}
                    stroke={active === i ? "var(--ink)" : "none"}
                    strokeWidth={active === i ? 1.5 : 0}
                    style={{
                      transition: "fill var(--dur) var(--ease-out)",
                      cursor: !d.future && d.count > 0 ? "pointer" : "default",
                    }}
                    onPointerEnter={
                      d.future
                        ? undefined
                        : () => {
                            setKeyboard(false);
                            setActive(i);
                          }
                    }
                    onClick={!d.future && d.count > 0 ? () => onActivate(d) : undefined}
                  />
                  {d.today && active !== i && (
                    <rect
                      x={x + 0.5}
                      y={y + 0.5}
                      width={Math.max(0, cell - 1)}
                      height={Math.max(0, cell - 1)}
                      rx={Math.max(0, cellRadius - 0.5)}
                      fill="none"
                      stroke="var(--line-strong)"
                      strokeWidth={1}
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
        <p id={descId} className="sr-only">
          {ts("chartKeys")}
        </p>
        <p className="sr-only" aria-live="polite">
          {keyboard && activeDay ? `${tipFor(activeDay).title}. ${tipFor(activeDay).lines?.[0]}` : ""}
        </p>
        {activeDay && (
          <div
            className="pointer-events-none absolute z-10"
            style={{
              left: Math.max(0, Math.min(width - tipW, ax - (scrolls ? scrolled : 0) + (cell - tipW) / 2)),
              top: 0,
              width: tipW,
              transform: "translateY(calc(-100% - 8px))",
              transition: "left var(--dur-fast) var(--ease-out)",
            }}
          >
            <div className="flex justify-center">
              <TipCard tip={tipFor(activeDay)} hint={activeDay.count > 0} />
            </div>
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5 text-micro text-ink-3" aria-hidden="true">
        {ts("less")}
        {heatColors.map((color) => (
          <span key={color} className="size-2.5 rounded-[3px]" style={{ background: color }} />
        ))}
        {ts("more")}
      </div>
    </div>
  );
}
