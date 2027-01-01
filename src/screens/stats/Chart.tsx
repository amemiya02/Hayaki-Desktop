// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Hand-drawn SVG bar charts for the Statistics screen. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";

import { cn, popoverSurface } from "@/components/ui";
import { ts } from "@/lib/strings/stats";

import { countStep, labelWidth, LABEL_SIZE, placeLabels, type RoundStep } from "./axis";
import { lineColor } from "./colors";
import { num } from "./format";
import { linear, ticks } from "./scale";

/* ------------------------------ Hooks ------------------------------ */

/** The element's content size, kept current with a ResizeObserver. */
function useSize<T extends HTMLElement>(): [RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(([{ contentRect }]) => setSize({ width: Math.floor(contentRect.width), height: Math.floor(contentRect.height) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

/** The element's content width, kept current with a ResizeObserver. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const [ref, { width }] = useSize<T>();
  return [ref, width];
}

/** False until the element first scrolls into view, then true for good. */
export function useShownOnce(ref: RefObject<Element | null>, ready: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (shown || !ready || !el) return;
    let frame = 0;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        // one frame at the start state so the transition runs
        frame = requestAnimationFrame(() => setShown(true));
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref, ready, shown]);
  return shown;
}

/* ------------------------------ Tooltip ------------------------------ */

export interface Tip {
  title: string;
  lines?: string[];
  rows?: { label: string; value: string; color?: string }[];
}

export function tipText(tip: Tip): string {
  return [tip.title, ...(tip.lines ?? []), ...(tip.rows ?? []).map((r) => `${r.label} ${r.value}`)].join(". ");
}

export function TipCard({ tip, hint }: { tip: Tip; hint?: boolean }) {
  return (
    <div className={cn(popoverSurface, "min-w-[140px] max-w-[280px] origin-bottom px-3 py-2 text-caption leading-snug")}>
      <p className="font-semibold text-ink">{tip.title}</p>
      {tip.lines?.map((line, i) => (
        <p key={i} className="mt-0.5 tabular text-ink-2">
          {line}
        </p>
      ))}
      {tip.rows && tip.rows.length > 0 && (
        <table className="mt-1.5 w-full border-collapse">
          <tbody>
            {tip.rows.map((row, i) => (
              <tr key={i}>
                <td className="py-[1px] pe-3 text-ink-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 shrink-0 rounded-[2px]"
                      style={{ background: row.color ?? "transparent" }}
                      aria-hidden="true"
                    />
                    {row.label}
                  </span>
                </td>
                <td className="py-[1px] text-end tabular font-medium text-ink">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {hint && <p className="mt-1.5 text-micro text-ink-3">{ts("browseHint")}</p>}
    </div>
  );
}

/** A tooltip anchored at (x, y) in the chart box, kept inside its width. */
function Floating({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(160);
  useLayoutEffect(() => {
    if (ref.current) setW(ref.current.offsetWidth);
  });
  const left = Math.max(0, Math.min(width - w, x - w / 2));
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute z-10"
      style={{ left, top: y, transform: "translateY(calc(-100% - 8px))" }}
    >
      {children}
    </div>
  );
}

/* ------------------------------ Bars ------------------------------ */

export interface BarSegment {
  value: number;
  color: string;
}

export interface Bar {
  x0: number;
  x1: number;
  /** Stacked bottom to top. */
  segments: BarSegment[];
  tip: Tip;
  onActivate?: () => void;
}

/** What came before the chart's first day, as one bar with a space after it. */
export interface LeadBar extends Omit<Bar, "x0" | "x1"> {
  /** Stands under the bar. */
  label: string;
}

export interface ChartLine {
  /** Points in domain units and line units. */
  points: [number, number][];
  /** The points are shares from 0 to 1, read as percentages. */
  share?: boolean;
  /** Skip points where this is false (gaps in the line). */
  defined?: (index: number) => boolean;
}

/** Between the lead bar and the first day. */
const LEAD_GAP = 12;
/** So that the lead bar can be pointed at beside many thin ones. */
const LEAD_MIN = 12;

function topRounded(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, w / 2, h));
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

const barTotal = (bar: Pick<Bar, "segments">) => bar.segments.reduce((s, seg) => s + seg.value, 0);

export interface BarChartProps {
  bars: Bar[];
  domain: [number, number];
  lead?: LeadBar;
  xTicks?: { value: number; label: string }[];
  /** What the first and the last label say, on an axis of days. */
  xEnds?: [string, string];
  xFormat?: (n: number) => string;
  /** The steps between gridlines, in the unit they are read in. */
  step?: RoundStep;
  yFormat?: (n: number, step: number) => string;
  line?: ChartLine;
  /** Space between neighbouring bars, in pixels or as a fraction of the bar's slot (below 1). */
  gap?: number;
  label: string;
}

/**
 * A bar chart that fills its container's width, and in a panel taller than its
 * content the free height. The drawing is out of the flow, so it never holds
 * the box open.
 */
export function BarChart(props: BarChartProps) {
  const [box, { width, height }] = useSize<HTMLDivElement>();
  const shown = useShownOnce(box, width > 0);
  return (
    <div ref={box} className="relative max-h-[320px] min-h-[200px] w-full flex-1 select-none">
      {width > 0 && <BarChartBody {...props} width={width} height={height} shown={shown} />}
    </div>
  );
}

/** The chart drawn at a known size; `shown` grows the bars to full height. */
export function BarChartBody({
  bars,
  domain,
  lead,
  xTicks,
  xEnds,
  xFormat = (n) => num(n),
  step = countStep,
  yFormat = (n) => num(n),
  line,
  gap = 1,
  label,
  width,
  height = 200,
  shown,
}: BarChartProps & { width: number; height?: number; shown: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const descId = useId();

  const drawn: Omit<Bar, "x0" | "x1">[] = lead ? [lead, ...bars] : bars;
  const tallest = Math.max(0, ...bars.map(barTotal));
  // A lead bar far above the rest would flatten them: it is cut, and its number printed.
  const cut = !!lead && tallest > 0 && barTotal(lead) > 2 * tallest;
  const most = (cut ? 1.15 * tallest : Math.max(tallest, lead ? barTotal(lead) : 0)) || 1;
  // Percentages have four steps, so then the bars do too: every label is on a gridline.
  const yStep = line?.share ? step(most / 4, true) : step(most / 5);
  const rows = cut ? most / yStep : line?.share ? 4 : Math.ceil(most / yStep);
  const yTicks = Array.from({ length: Math.floor(rows) + 1 }, (_, i) => i * yStep);
  const yLabels = yTicks.map((t) => yFormat(t, yStep));
  const lineStep = line ? (line.share ? 1 / rows : step(Math.max(...line.points.map(([, v]) => v)) / rows, true)) : 0;
  const lineLabels = line ? yTicks.map((_, i) => (line.share ? `${num(i * lineStep * 100, 0)}%` : yFormat(i * lineStep, lineStep))) : [];

  const top = cut ? 18 : 12;
  const bottom = height - 22;
  const left = Math.max(...yLabels.map(labelWidth)) + 10;
  const right = width - (line ? Math.max(...lineLabels.map(labelWidth)) + 10 : 0);

  // The first bar's share of the scale. The lead bar is as wide, in a slot its label fits in.
  const [first, last] = domain;
  const unit = bars[0].x1 - bars[0].x0;
  const share = unit / (last - first || 1);
  const leadSlot = lead ? Math.max(labelWidth(lead.label), ((right - left - LEAD_GAP) * share) / (1 + share)) : 0;
  const start = lead ? left + leadSlot + LEAD_GAP : left;
  const x = linear(domain, [start, right]);
  const y = linear([0, rows * yStep], [bottom, top]);
  const yl = linear([0, rows * lineStep], [bottom, top]);

  const geometry = bars.map((b) => {
    const px0 = x(b.x0);
    const px1 = x(b.x1);
    const slot = px1 - px0;
    const g = gap < 1 ? slot * gap : gap;
    const w = Math.max(0, slot - g);
    return { px0, slot, bx: px0 + (slot - w) / 2, w };
  });
  if (lead) {
    const w = Math.max(LEAD_MIN, geometry[0].w);
    geometry.unshift({ px0: left, slot: leadSlot, bx: left + (leadSlot - w) / 2, w });
  }
  const focusable = drawn.map((_, i) => i).filter((i) => geometry[i].w > 0);

  // One day's number stands under the middle of its bar.
  const middle = unit === 1 ? 0.5 : 0;
  const xLabels = placeLabels(
    xTicks?.map((t) => ({ at: x(t.value), text: t.label })) ?? [
      ...(xEnds ? [{ at: x(first + middle), text: xEnds[0] }] : []),
      ...ticks(first, last, Math.max(2, Math.floor((right - start) / 72)))
        .filter((value) => Number.isInteger(value) && value + middle <= last)
        .map((value) => ({ at: x(value + middle), text: xFormat(value) })),
      ...(xEnds ? [{ at: x(last - middle), text: xEnds[1] }] : []),
    ],
    lead ? start : 0,
    right,
  );

  const move = (e: KeyboardEvent) => {
    if (!focusable.length) return;
    const pos = active === null ? -1 : focusable.indexOf(active);
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = focusable[Math.min(focusable.length - 1, pos + 1)];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = focusable[Math.max(0, pos - 1)];
    else if (e.key === "Home") next = focusable[0];
    else if (e.key === "End") next = focusable[focusable.length - 1];
    else if ((e.key === "Enter" || e.key === " ") && active !== null && drawn[active].onActivate) {
      e.preventDefault();
      drawn[active].onActivate?.();
      return;
    }
    if (next !== null && next !== undefined) {
      e.preventDefault();
      setKeyboard(true);
      setActive(next);
    }
  };

  const linePath = line
    ? line.points
        .map(([px, v], i) => ({ px: x(px), py: yl(v), ok: line.defined ? line.defined(i) : true }))
        .reduce<{ d: string; pen: boolean }>(
          (acc, p) => {
            if (!p.ok) return { d: acc.d, pen: false };
            return { d: `${acc.d}${acc.pen ? "L" : "M"}${p.px.toFixed(1)},${p.py.toFixed(1)}`, pen: true };
          },
          { d: "", pen: false },
        ).d
    : "";

  const activeBar = active !== null ? drawn[active] : null;
  const activeGeom = active !== null ? geometry[active] : null;
  // The tooltip stands on its bar, and on the number of one that is cut.
  const activeTop = activeBar && !(cut && active === 0) ? y(barTotal(activeBar)) : 0;

  return (
    <>
        <svg
          width={width}
          height={height}
          tabIndex={0}
          role="group"
          aria-label={label}
          aria-describedby={descId}
          className="absolute inset-0 block overflow-visible rounded-[6px] outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          onKeyDown={move}
          onFocus={(e) => {
            // only for keyboard focus; a click shows the bar under the pointer
            if (active === null && focusable.length && e.currentTarget.matches(":focus-visible")) {
              setKeyboard(true);
              setActive(focusable[focusable.length - 1]);
            }
          }}
          onBlur={() => {
            setKeyboard(false);
            setActive(null);
          }}
          onPointerLeave={() => !keyboard && setActive(null)}
        >
          {/* grid */}
          {yTicks.map((t, i) => (
            <g key={`y${t}`} fontSize={LABEL_SIZE} fill="var(--ink-3)" className="tabular">
              <line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--line-strong)" : "var(--line)"} />
              <text x={left - 8} y={y(t)} dy="0.35em" textAnchor="end">
                {yLabels[i]}
              </text>
              {line && (
                <text x={right + 8} y={y(t)} dy="0.35em">
                  {lineLabels[i]}
                </text>
              )}
            </g>
          ))}
          {[...(lead ? [{ at: left + leadSlot / 2, text: lead.label }] : []), ...xLabels].map((l) => (
            <text key={`x${l.at}`} x={l.at} y={bottom + 15} textAnchor="middle" fontSize={LABEL_SIZE} fill="var(--ink-3)" className="tabular">
              {l.text}
            </text>
          ))}

          {/* hover highlight */}
          {activeGeom && activeGeom.w > 0 && (
            <rect x={activeGeom.px0} y={top} width={activeGeom.slot} height={bottom - top} fill="var(--surface-3)" />
          )}

          {/* bars */}
          <g
            style={{
              transform: `scaleY(${shown ? 1 : 0})`,
              transformOrigin: `0px ${bottom}px`,
              transition: "transform 260ms var(--ease-out)",
            }}
          >
            {drawn.map((b, i) => {
              const { bx, w } = geometry[i];
              if (w <= 0) return null;
              let base = 0;
              const visible = b.segments.filter((s) => s.value > 0);
              return (
                <g key={i}>
                  {visible.map((s, j) => {
                    const y0 = y(base);
                    base += s.value;
                    const y1 = Math.max(top, y(base));
                    const h = Math.max(0, y0 - y1);
                    const isTop = j === visible.length - 1;
                    return isTop ? (
                      <path key={j} d={topRounded(bx, y1, w, h, w > 4 ? 2 : 0)} fill={s.color} />
                    ) : (
                      <rect key={j} x={bx} y={y1} width={w} height={h} fill={s.color} />
                    );
                  })}
                </g>
              );
            })}
            {cut && <path d={`M${geometry[0].bx},${top + 18}l${geometry[0].w},-6`} stroke="var(--surface)" strokeWidth={3} />}
          </g>
          {cut && (
            <text x={left + leadSlot / 2} y={top - 6} textAnchor="middle" fontSize={LABEL_SIZE} fontWeight={600} fill="var(--ink-2)" className="tabular">
              {num(barTotal(lead))}
            </text>
          )}

          {/* the line, on an edge in the panel's colour that parts it from the bars */}
          {linePath && (
            <g
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity={shown ? 1 : 0}
              style={{ transition: "opacity 260ms var(--ease-out)" }}
            >
              <path d={linePath} stroke="var(--surface)" strokeWidth={5} />
              <path d={linePath} stroke={lineColor} strokeWidth={2} />
            </g>
          )}

          {/* hit areas */}
          {drawn.map((b, i) => {
            const { px0, slot, w } = geometry[i];
            if (w <= 0) return null;
            return (
              <rect
                key={`h${i}`}
                x={px0}
                y={top}
                width={slot}
                height={bottom - top}
                fill="transparent"
                style={{ cursor: b.onActivate ? "pointer" : "default" }}
                onPointerEnter={() => {
                  setKeyboard(false);
                  setActive(i);
                }}
                onClick={() => b.onActivate?.()}
              />
            );
          })}
        </svg>
      <p id={descId} className="sr-only">
        {ts("chartKeys")}
      </p>
      <p className="sr-only" aria-live="polite">
        {keyboard && activeBar ? tipText(activeBar.tip) : ""}
      </p>
      {activeBar && activeGeom && (
        <Floating x={activeGeom.px0 + activeGeom.slot / 2} y={activeTop} width={width}>
          <TipCard tip={activeBar.tip} hint={!!activeBar.onActivate} />
        </Floating>
      )}
    </>
  );
}

/** Where a chart would be, while there is nothing to draw. */
export function ChartEmpty({ children }: { children: ReactNode }) {
  return <div className="grid min-h-[72px] flex-1 place-items-center rounded-[8px] bg-surface-2 text-control text-ink-3">{children}</div>;
}

export interface LegendItem {
  label: string;
  color: string;
  /** Drawn as a line in the chart, not as bars. */
  line?: boolean;
  count?: number;
}

/** A colour key: the mark and name of each series, with its count when there is one. */
export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-2">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5">
          <span className={item.line ? "h-0.5 w-3.5 rounded-full" : "size-2.5 rounded-[3px]"} style={{ background: item.color }} aria-hidden="true" />
          {item.label}
          {item.count !== undefined && <span className="tabular font-medium text-ink">{num(item.count)}</span>}
        </li>
      ))}
    </ul>
  );
}
