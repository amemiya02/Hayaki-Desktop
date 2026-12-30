// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The review calendar: one square per day, shaded by reviews. */
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { firstLanguage, localizedDate } from "@/lib/i18n";
import { ts } from "@/lib/strings/stats";

import { labelWidth, LABEL_SIZE } from "./axis";
import type { CalendarDay } from "./calendar";
import { countWeeks, dayShades, floorYear } from "./calendar";
import { TipCard, useShownOnce, useWidth, type Tip } from "./Chart";
import { heatColors } from "./colors";
import { trs, weekdayLabel } from "./format";

const LABEL_W = 22;
const MONTH_H = 16;
/** Smaller squares can be neither told apart nor hit. */
const MIN_CELL = 4;
const MONTH_GAP = 6;
const TIP_W = 200;

export interface HeatmapProps {
  days: CalendarDay[];
  year: number;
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
  year,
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
  const shades = useMemo(() => dayShades(days.map((d) => d.count)), [days]);

  const { months, monthW, weeks } = useMemo(() => {
    const yearStart = floorYear(new Date(year, 0, 1));
    const weekOf = (date: Date) => countWeeks(yearStart, date, firstDayOfWeek);
    const months = Array.from({ length: 12 }, (_, m) => {
      const first = new Date(year, m, 1);
      return { week: weekOf(first), label: first.toLocaleDateString(firstLanguage(), { month: "short" }) };
    });
    return {
      months,
      monthW: Math.max(...months.map((m) => labelWidth(m.label))) + MONTH_GAP,
      // 53, or 54 in a leap year that starts on the last day of a week
      weeks: weekOf(new Date(year, 11, 31)) + 1,
    };
  }, [year, firstDayOfWeek]);

  // The year fills the panel. Zoomed in, the page can be too narrow for it; it then scrolls inside the panel.
  const room = (width - LABEL_W) / weeks;
  const gap = room > 10 ? 3 : room > 7 ? 2 : 1;
  const pitch = Math.max(MIN_CELL + gap, (width - LABEL_W + gap) / weeks);
  const cell = pitch - gap;
  const height = MONTH_H + pitch * 7;
  const gridW = LABEL_W + pitch * weeks - gap;
  const scrolls = gridW - width >= 1;
  // the first days of two months can be four weeks apart
  const everyMonth = monthW <= pitch * 4;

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
  // A year opens at its latest day, where the keys start too, and is back there after a zoom step.
  useLayoutEffect(() => reveal(sorted.at(-1)), [year, width]);

  const move = (e: KeyboardEvent) => {
    if (!sorted.length) return;
    const pos = active ?? sorted.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight") next = pos + 7;
    else if (e.key === "ArrowLeft") next = pos - 7;
    else if (e.key === "ArrowDown") next = pos + 1;
    else if (e.key === "ArrowUp") next = pos - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = sorted.length - 1;
    else if (e.key === "Enter" && active !== null && sorted[active].count > 0) {
      onActivate(sorted[active]);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      const to = Math.max(0, Math.min(sorted.length - 1, next));
      setKeyboard(true);
      setActive(to);
      reveal(sorted[to]);
    }
  };

  const activeDay = active !== null ? sorted[active] : null;
  const ax = activeDay ? LABEL_W + activeDay.weekNumber * pitch : 0;
  const tipW = Math.min(TIP_W, width);
  const ay = activeDay ? MONTH_H + activeDay.weekDay * pitch : 0;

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
            aria-label={`${trs("statistics-calendar-title")} ${year}`}
            aria-describedby={descId}
            className="block overflow-visible rounded-[6px] outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            onKeyDown={move}
            onFocus={(e) => {
              if (active === null && sorted.length && e.currentTarget.matches(":focus-visible")) {
                setKeyboard(true);
                setActive(sorted.length - 1);
                reveal(sorted.at(-1));
              }
            }}
            onBlur={() => {
              setKeyboard(false);
              setActive(null);
            }}
            onPointerLeave={() => !keyboard && setActive(null)}
          >
            {months.filter((_, i) => everyMonth || i % 2 === 0).map((m) => (
              <text key={m.label + m.week} x={LABEL_W + m.week * pitch} y={11} fontSize={LABEL_SIZE} fill="var(--ink-3)">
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
            {sorted.map((d, i) => (
              <rect
                key={i}
                x={LABEL_W + d.weekNumber * pitch}
                y={MONTH_H + d.weekDay * pitch}
                width={cell}
                height={cell}
                rx={Math.min(3, cell / 4)}
                fill={heatColors[shown ? (shades.get(d.count) ?? 0) : 0]}
                stroke={active === i ? "var(--ink)" : "none"}
                strokeWidth={active === i ? 1.5 : 0}
                style={{
                  transition: `fill 300ms var(--ease-out) ${Math.min(240, d.weekNumber * 4)}ms`,
                  cursor: d.count > 0 ? "pointer" : "default",
                }}
                onPointerEnter={() => {
                  setKeyboard(false);
                  setActive(i);
                }}
                onClick={() => d.count > 0 && onActivate(d)}
              />
            ))}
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
            className="pointer-events-none absolute z-10 animate-pop-in"
            style={{
              left: Math.max(0, Math.min(width - tipW, ax - (scrolls ? scrolled : 0) + (cell - tipW) / 2)),
              top: ay,
              width: tipW,
              transform: "translateY(calc(-100% - 8px))",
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
