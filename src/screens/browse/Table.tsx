// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The card and note table: virtualized 32px rows with a sticky header,
 * sortable and resizable columns, a column picker on the header's context
 * menu, and Finder-style multi-selection from the pointer and the keyboard.
 */
import { useVirtualizer } from "@tanstack/react-virtual";
import { BookmarkMinus, ChevronDown, ChevronUp, CirclePause, Flag, Star } from "lucide-react";
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { PathText } from "@/components/path-text";
import { cn, LateSpinner } from "@/components/ui";
import {
  BrowserColumns_Sorting,
  BrowserRow_Color,
  type BrowserColumns_Column,
} from "@/lib/anki/proto/anki/search_pb";
import { direction, tr } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { FLAG_KEYS, type Mode, type Sort } from "./config";
import { columnAlignment, columnWidths, defaultWidth, gridTemplate, MIN_WIDTH } from "./layout";
import { CtxCheck, CtxContent, CtxLabel, CtxRoot, CtxTrigger } from "./menus";
import { useRow } from "./rows";
import { clickRow, contextRow, moveCursor, selectAll, type Selection } from "./selection";
import { useBrowseLayout } from "./store";

export const ROW_HEIGHT = 32;

/** Row height at a zoom factor; the header and rows scale with it, as in Anki's table. */
export function rowHeightAt(zoom: number): number {
  return Math.round(ROW_HEIGHT * zoom);
}

const FLAG_TINTS: Partial<Record<BrowserRow_Color, number>> = {
  [BrowserRow_Color.FLAG_RED]: 1,
  [BrowserRow_Color.FLAG_ORANGE]: 2,
  [BrowserRow_Color.FLAG_GREEN]: 3,
  [BrowserRow_Color.FLAG_BLUE]: 4,
  [BrowserRow_Color.FLAG_PINK]: 5,
  [BrowserRow_Color.FLAG_TURQUOISE]: 6,
  [BrowserRow_Color.FLAG_PURPLE]: 7,
};

export interface RowMarker {
  kind: "flag" | "marked" | "suspended" | "buried";
  flag?: number;
  stripe: string;
  tint: string;
  name: string;
}

/** A row's marker (stripe, tint and accessible name), in Anki's precedence order. */
export function rowMarker(color: BrowserRow_Color | undefined, flagLabels?: string[]): RowMarker | null {
  if (color === undefined || color === BrowserRow_Color.DEFAULT) return null;
  const flag = FLAG_TINTS[color];
  if (flag) {
    return {
      kind: "flag",
      flag,
      stripe: `var(--flag-${flag})`,
      tint: `color-mix(in oklab, var(--flag-${flag}) var(--tint-row), var(--bg))`,
      name: flagLabels?.[flag - 1] ?? tr(FLAG_KEYS[flag - 1]),
    };
  }
  switch (color) {
    case BrowserRow_Color.MARKED:
      return { kind: "marked", stripe: "var(--marked)", tint: "color-mix(in oklab, var(--marked) var(--tint-mark), var(--bg))", name: tb("rowMarked") };
    case BrowserRow_Color.SUSPENDED:
      return { kind: "suspended", stripe: "var(--suspended)", tint: "color-mix(in oklab, var(--suspended) var(--tint-mark), var(--bg))", name: tr("browsing-suspended") };
    case BrowserRow_Color.BURIED:
      return { kind: "buried", stripe: "var(--buried)", tint: "color-mix(in oklab, var(--buried) var(--tint-mark), var(--bg))", name: tr("browsing-buried") };
    default:
      return null;
  }
}

/** A tinted row's ground at rest, on hover, selected and selected idle (DESIGN.md › Colors). */
export function rowBackground(tint: string, state: "plain" | "hover" | "selected" | "selected-idle"): string {
  switch (state) {
    case "plain":
      return tint;
    case "hover":
      return `color-mix(in oklab, var(--selected-idle) 50%, ${tint})`;
    case "selected":
      return `color-mix(in oklab, var(--selected) 75%, ${tint})`;
    case "selected-idle":
      return `color-mix(in oklab, var(--selected-idle) 75%, ${tint})`;
  }
}

function MarkerGlyph({ marker }: { marker: RowMarker }) {
  switch (marker.kind) {
    case "flag":
      return <Flag aria-hidden data-row-marker="flag" className="size-3.5 shrink-0" style={{ color: marker.stripe, fill: marker.stripe }} />;
    case "marked":
      return <Star aria-hidden data-row-marker="marked" className="size-3.5 shrink-0 fill-marked text-marked" />;
    case "suspended":
      return <CirclePause aria-hidden data-row-marker="suspended" className="size-3.5 shrink-0 text-ink-2" />;
    case "buried":
      return <BookmarkMinus aria-hidden data-row-marker="buried" className="size-3.5 shrink-0 text-ink-2" />;
  }
}

/** Over the table's edge, where columns run on out of view. */
const fade = "pointer-events-none absolute inset-y-0 z-10 w-3 from-bg";

export interface TableHandle {
  focus(): void;
  scrollToId(id: bigint): void;
}

interface Props {
  mode: Mode;
  /** Active column keys, in order. */
  columns: string[];
  allColumns: BrowserColumns_Column[];
  ids: bigint[] | null;
  generation: number;
  /** Rows are fetched only once the core has this mode's columns. */
  ready: boolean;
  selection: Selection;
  onSelection: (selection: Selection) => void;
  sort: Sort;
  onSort: (column: string) => void;
  onToggleColumn: (column: string) => void;
  /** The page-drawn row menu. */
  rowMenu: ReactNode;
  /** Custom flag labels from the collection, for row marker announcements. */
  flagLabels?: string[];
  /** Old rows stay visible but dimmed while an invalid search error is shown. */
  dimmed?: boolean;
  /**
   * Shows the system's menu for a right-clicked row instead; resolves false
   * when it could not, and the page-drawn menu opens in its place.
   */
  onRowMenu?: (id: bigint) => Promise<boolean>;
  onEnter: () => void;
  empty: ReactNode;
}

export const Table = forwardRef<TableHandle, Props>(function Table(
  { mode, columns, allColumns, ids, generation, ready, selection, onSelection, sort, onSort, onToggleColumn, rowMenu, flagLabels, dimmed, onRowMenu, onEnter, empty },
  ref,
) {
  const scroller = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [usedKeys, setUsedKeys] = useState(false);
  const storedWidths = useBrowseLayout((s) => s.widths[mode]);
  const setWidth = useBrowseLayout((s) => s.setWidth);
  const resetWidth = useBrowseLayout((s) => s.resetWidth);
  const zoom = useBrowseLayout((s) => s.zoom);
  const rowHeight = rowHeightAt(zoom);
  const [drag, setDrag] = useState<{ key: string; width: number } | null>(null);
  const [available, setAvailable] = useState(0);

  const byKey = useMemo(() => new Map(allColumns.map((c) => [c.key, c])), [allColumns]);
  const draggedWidths = useMemo(
    () => (drag ? { ...storedWidths, [drag.key]: drag.width } : storedWidths),
    [storedWidths, drag],
  );
  const baseWidth = useCallback((key: string) => defaultWidth(key, zoom), [zoom]);
  const widths = useMemo(() => columnWidths(columns, draggedWidths, available, baseWidth), [columns, draggedWidths, available, baseWidth]);
  const total = widths.reduce((a, b) => a + b, 0);
  const template = useMemo(() => gridTemplate(columns, draggedWidths, available, baseWidth), [columns, draggedWidths, available, baseWidth]);

  const list = ids ?? [];
  const idIndex = useMemo(() => {
    const map = new Map<bigint, number>();
    for (let i = 0; i < list.length; i++) map.set(list[i], i);
    return map;
  }, [list]);
  const virtualizer = useVirtualizer({
    count: list.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    initialRect: { width: 800, height: 400 },
    overscan: 10,
    // The sticky header sits above the first row.
    paddingStart: rowHeight,
    scrollPaddingStart: rowHeight,
    getItemKey: (index) => String(list[index]),
  });

  // A new zoom changes every row's size.
  useEffect(() => virtualizer.measure(), [rowHeight, virtualizer]);

  const scrollToIndex = useCallback((index: number) => virtualizer.scrollToIndex(index, { align: "auto" }), [virtualizer]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => scroller.current?.focus(),
      scrollToId: (id) => {
        setUsedKeys(true);
        const index = idIndex.get(id) ?? -1;
        if (index >= 0) scrollToIndex(index);
      },
    }),
    [idIndex, scrollToIndex],
  );

  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  const onRowPointer = useCallback(
    (index: number, e: ReactMouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      setUsedKeys(false);
      scroller.current?.focus({ preventScroll: true });
      onSelection(clickRow(selectionRef.current, list, index, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey }, idIndex));
    },
    [list, idIndex, onSelection],
  );

  const onRowContext = useCallback(
    (index: number) => {
      setUsedKeys(false);
      scroller.current?.focus({ preventScroll: true });
      onSelection(contextRow(selectionRef.current, list, index));
    },
    [list, onSelection],
  );

  // A right-click asks for the system menu; if that fails, the same event is
  // sent again and lets the page-drawn menu open where the pointer was.
  const passToPageMenu = useRef(false);
  const onMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!onRowMenu) return;
    if (passToPageMenu.current) {
      passToPageMenu.current = false;
      return;
    }
    const target = e.target as Element;
    const row = target.closest<HTMLElement>("[data-row-id]");
    if (!row?.dataset.rowId) return;
    e.preventDefault();
    const { clientX, clientY } = e;
    void onRowMenu(BigInt(row.dataset.rowId)).then((shown) => {
      if (shown || !target.isConnected) return;
      passToPageMenu.current = true;
      target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY, button: 2 }));
    });
  };

  // Which sides have columns out of view, for the fade there; the end one stands clear of the scroll bar.
  const [moreBefore, setMoreBefore] = useState(false);
  const [moreAfter, setMoreAfter] = useState(false);
  const [scrollBar, setScrollBar] = useState(0);
  useEffect(() => {
    const el = scroller.current!;
    const look = () => {
      const before = Math.abs(el.scrollLeft);
      setAvailable((prev) => (prev === el.clientWidth ? prev : el.clientWidth));
      setMoreBefore(before > 1);
      setMoreAfter(el.scrollWidth - el.clientWidth - before > 1);
      setScrollBar(el.offsetWidth - el.clientWidth);
    };
    const observer = new ResizeObserver(look);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, []);

  const pageRows = () => Math.max(1, Math.floor((scroller.current?.clientHeight ?? 320) / rowHeight) - 2);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || list.length === 0) return;
    const mod = e.ctrlKey || e.metaKey;
    let delta: number | null = null;
    switch (e.key) {
      case "ArrowDown":
        delta = 1;
        break;
      case "ArrowUp":
        delta = -1;
        break;
      case "PageDown":
        delta = pageRows();
        break;
      case "PageUp":
        delta = -pageRows();
        break;
      case "Home":
        delta = -list.length;
        break;
      case "End":
        delta = list.length;
        break;
      case "a":
      case "A":
        if (mod && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          onSelection(selectAll(selection, list));
        }
        return;
      case "Enter":
        e.preventDefault();
        onEnter();
        return;
      default:
        return;
    }
    if (mod) return;
    e.preventDefault();
    setUsedKeys(true);
    const next = moveCursor(selection, list, delta, e.shiftKey, idIndex);
    onSelection(next);
    if (next.current !== null) {
      const idx = idIndex.get(next.current);
      if (idx !== undefined) scrollToIndex(idx);
    }
  };

  // Keep the current row visible when the list changes under it (a new sort).
  useEffect(() => {
    if (selection.current === null || !ids) return;
    const index = ids.indexOf(selection.current);
    if (index >= 0) scrollToIndex(index);
    // Only when the list itself changes.
  }, [ids]);

  const startResize = (key: string, startWidth: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    // A column ends on its left in a right-to-left language.
    const outward = direction() === "rtl" ? -1 : 1;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let width = startWidth;
    const move = (ev: PointerEvent) => {
      width = Math.max(MIN_WIDTH, startWidth + (ev.clientX - startX) * outward);
      setDrag({ key, width });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      setWidth(mode, key, width);
      setDrag(null);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const label = (c: BrowserColumns_Column | undefined, key: string) =>
    c ? (mode === "notes" ? c.notesModeLabel : c.cardsModeLabel) : key;
  const tooltip = (c: BrowserColumns_Column | undefined) => (c ? (mode === "notes" ? c.notesModeTooltip : c.cardsModeTooltip) : "");
  const sortingOf = (c: BrowserColumns_Column | undefined) =>
    c ? (mode === "notes" ? c.sortingNotes : c.sortingCards) : BrowserColumns_Sorting.NONE;

  const pickerColumns = useMemo(
    () => [...allColumns].sort((a, b) => label(a, a.key).localeCompare(label(b, b.key))),
    [allColumns, mode],
  );

  const header = (
    <CtxRoot>
      <CtxTrigger asChild>
        <div
          role="row"
          className="sticky top-0 z-10 grid h-[var(--row-h)] border-b border-line bg-surface-2 text-[length:var(--head-font)] font-semibold leading-[1.45] text-ink-3"
          style={{ gridTemplateColumns: template }}
        >
          {columns.map((key, i) => {
            const c = byKey.get(key);
            const sorted = sort.column === key;
            const sortable = sortingOf(c) !== BrowserColumns_Sorting.NONE;
            const end = columnAlignment(key, mode) === "end";
            const last = i === columns.length - 1;
            return (
              <div
                key={key}
                role="columnheader"
                aria-sort={sorted ? (sort.reverse ? "descending" : "ascending") : undefined}
                className="relative min-w-0"
              >
                <button
                  tabIndex={-1}
                  onClick={() => onSort(key)}
                  title={tooltip(c) || label(c, key)}
                  className={cn(
                    "flex h-full w-full min-w-0 items-center gap-1 outline-none transition-colors duration-[var(--dur-fast)]",
                    i === 0 ? "ps-4 pe-3" : "px-3",
                    end ? "justify-end" : "justify-start",
                    sortable ? "hover:bg-selected-idle hover:text-ink" : "cursor-default",
                    sorted && "text-ink",
                  )}
                >
                  <span className="truncate">{label(c, key)}</span>
                  {sorted &&
                    (sort.reverse ? (
                      <ChevronDown aria-label={tb("sortDescending")} className="size-3 shrink-0 text-ink-2" />
                    ) : (
                      <ChevronUp aria-label={tb("sortAscending")} className="size-3 shrink-0 text-ink-2" />
                    ))}
                </button>
                {!last && <span aria-hidden className="pointer-events-none absolute end-0 top-2 h-4 w-px bg-line" />}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={tb("resizeColumn")}
                  onPointerDown={startResize(key, widths[i])}
                  onDoubleClick={() => resetWidth(mode, key)}
                  // The inspector's own handle covers the table's last 4px. Past the edge, a table that fits would scroll sideways.
                  className={cn("absolute top-0 z-10 h-full w-2 cursor-col-resize", last ? "end-1" : "-end-1")}
                />
              </div>
            );
          })}
        </div>
      </CtxTrigger>
      <CtxContent>
        <CtxLabel>{tb("columns")}</CtxLabel>
        {pickerColumns.map((c) => (
          <CtxCheck key={c.key} keepOpen checked={columns.includes(c.key)} onSelect={() => onToggleColumn(c.key)}>
            {label(c, c.key)}
          </CtxCheck>
        ))}
      </CtxContent>
    </CtxRoot>
  );

  const items = virtualizer.getVirtualItems();

  return (
    <div className="relative h-full">
      <div
        ref={scroller}
        role="grid"
        tabIndex={0}
        data-focus-home
        data-focused={focused ? "" : undefined}
        data-keys={focused && usedKeys ? "" : undefined}
        aria-multiselectable
        aria-rowcount={list.length + 1}
        aria-activedescendant={selection.current !== null && ids ? `browse-row-${selection.current}` : undefined}
        onKeyDown={onKeyDown}
        onPointerDown={() => setUsedKeys(false)}
        onFocus={(e) => {
          if (e.target !== e.currentTarget) return;
          setFocused(true);
          if (e.currentTarget.matches?.(":focus-visible")) setUsedKeys(true);
        }}
        onBlur={(e) => e.target === e.currentTarget && setFocused(false)}
        className="group/table tabular @container relative h-full overflow-auto outline-none [contain:strict]"
        style={{ "--row-h": `${rowHeight}px`, "--cell-font": `${13 * zoom}px`, "--head-font": `${11 * zoom}px` } as CSSProperties}
      >
        <div style={{ minWidth: total, height: ids && list.length > 0 ? virtualizer.getTotalSize() : "100%" }} className="relative">
          {header}
          {ids === null ? (
            <InView busy>
              <LateSpinner className="size-5" />
            </InView>
          ) : list.length === 0 ? (
            <InView>{empty}</InView>
          ) : (
            <CtxRoot>
              <CtxTrigger asChild onContextMenu={onMenu}>
                <div
                  role="rowgroup"
                  className={cn("absolute inset-x-0 top-0 transition-opacity duration-[var(--dur-fast)]", dimmed && "opacity-45")}
                  style={{ height: virtualizer.getTotalSize() }}
                >
                  {items.map((item) => {
                    const id = list[item.index];
                    return (
                      <Row
                        key={item.key}
                        id={id}
                        index={item.index}
                        start={item.start}
                        mode={mode}
                        template={template}
                        columns={columns}
                        byKey={byKey}
                        flagLabels={flagLabels}
                        generation={generation}
                        ready={ready}
                        selected={selection.selected.has(id)}
                        multi={selection.selected.size > 1}
                        current={selection.current === id}
                        focused={focused}
                        onPointer={onRowPointer}
                        onContext={onRowContext}
                      />
                    );
                  })}
                </div>
              </CtxTrigger>
              <CtxContent>{rowMenu}</CtxContent>
            </CtxRoot>
          )}
        </div>
      </div>
      {moreBefore && <span aria-hidden className={cn(fade, "start-0 bg-linear-to-r rtl:bg-linear-to-l")} />}
      {moreAfter && <span aria-hidden className={cn(fade, "bg-linear-to-l rtl:bg-linear-to-r")} style={{ insetInlineEnd: scrollBar }} />}
    </div>
  );
});

/** What stands in place of rows: in the middle of what is seen of the table, however wide its columns are and wherever it is scrolled. */
function InView({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <div aria-busy={busy} className="absolute inset-x-0 bottom-0 top-[var(--row-h)]">
      <div className="sticky start-0 grid h-full w-[100cqw] place-items-center px-6">{children}</div>
    </div>
  );
}

const Row = memo(function Row({
  id,
  index,
  start,
  mode,
  template,
  columns,
  byKey,
  flagLabels,
  generation,
  ready,
  selected,
  multi,
  current,
  focused,
  onPointer,
  onContext,
}: {
  id: bigint;
  index: number;
  start: number;
  mode: Mode;
  template: string;
  columns: string[];
  byKey: Map<string, BrowserColumns_Column>;
  flagLabels?: string[];
  generation: number;
  ready: boolean;
  selected: boolean;
  multi: boolean;
  current: boolean;
  focused: boolean;
  onPointer: (index: number, e: ReactMouseEvent) => void;
  onContext: (index: number) => void;
}) {
  const { data, isError, isPending } = useRow(generation, id, ready);
  const marker = rowMarker(data?.color, flagLabels);
  const font = data?.fontName || undefined;
  const rowLabel = marker && data ? [...data.cells.map((cell) => cell.text).filter(Boolean), marker.name].join(", ") : undefined;
  const style: CSSProperties & Record<`--${string}`, string | undefined> = {
    gridTemplateColumns: template,
    transform: `translateY(${start}px)`,
    ...(marker && {
      "--row-bg": selected ? rowBackground(marker.tint, focused ? "selected" : "selected-idle") : rowBackground(marker.tint, "plain"),
      "--row-bg-inactive": selected ? rowBackground(marker.tint, "selected-idle") : undefined,
      "--row-hover": !selected ? rowBackground(marker.tint, "hover") : undefined,
    }),
  };

  return (
    <div
      id={`browse-row-${id}`}
      data-row-id={String(id)}
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selected}
      aria-label={rowLabel}
      onMouseDown={(e) => onPointer(index, e)}
      onContextMenu={() => onContext(index)}
      className={cn(
        "group absolute inset-x-0 top-0 grid h-[var(--row-h)] items-center text-[length:var(--cell-font)] leading-[1.45] text-ink",
        "border-b border-line-soft",
        // A neutral fill that preserves the row's marker tint under selection and hover (DESIGN.md › Colors).
        marker
          ? selected
            ? "bg-(--row-bg) inactive:bg-(--row-bg-inactive)"
            : "bg-(--row-bg) hover:bg-(--row-hover)"
          : selected
            ? focused
              ? "bg-selected inactive:bg-selected-idle"
              : "bg-selected-idle"
            : "hover:bg-[color-mix(in_oklab,var(--selected-idle)_50%,var(--bg))]",
        current && (multi || !selected ? "group-data-focused/table:shadow-[inset_0_0_0_1px_var(--accent)]" : "group-data-keys/table:shadow-ring-row"),
      )}
      style={style}
    >
      {marker && <span aria-hidden className="pointer-events-none absolute inset-y-0 start-0 z-[1] w-[3px]" style={{ background: marker.stripe }} />}
      {isError ? (
        <div role="gridcell" className="col-span-full truncate ps-4 pe-3 text-ink-3">
          {tr("browsing-row-deleted")}
        </div>
      ) : isPending || !data ? (
        // A row arrives in milliseconds: it stays blank until then.
        columns.map((key, i) => <div key={key} role="gridcell" className={i === 0 ? "ps-4 pe-3" : "px-3"} />)
      ) : (
        columns.map((key, i) => {
          const cell = data.cells[i];
          const c = byKey.get(key);
          const text = cell?.text ?? "";
          const end = columnAlignment(key, mode) === "end";
          return (
            <div
              key={key}
              role="gridcell"
              title={key === "deck" ? undefined : text || undefined}
              dir={cell?.isRtl ? "rtl" : undefined}
              className={cn(
                "min-w-0",
                i === 0 ? "flex items-center gap-2 ps-4 pe-3 text-ink" : "overflow-hidden px-3 text-ink-2",
                end && (i === 0 ? "justify-end" : "text-end"),
              )}
              style={c?.usesCellFont && font ? { fontFamily: font } : undefined}
            >
              {i === 0 ? (
                <>
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <CellContent columnKey={key} text={text} end={end} />
                  </div>
                  {marker && <MarkerGlyph marker={marker} />}
                </>
              ) : (
                <CellContent columnKey={key} text={text} end={end} />
              )}
            </div>
          );
        })
      )}
    </div>
  );
});

/** One cell's text: hierarchical Deck and Tag values follow the Path Rule, with tags 8px apart. */
export function CellContent({ columnKey, text, end }: { columnKey: string; text: string; end: boolean }) {
  if (!text) return null;
  if (columnKey === "deck") return <PathText name={text} className={end ? "justify-end" : undefined} />;
  if (columnKey === "noteTags") {
    const tags = text.trim().split(/\s+/).filter(Boolean);
    return (
      <span className={cn("flex min-w-0 items-center gap-2 overflow-hidden", end && "justify-end")}>
        {tags.map((tag, idx) => (
          <PathText key={`${tag}-${idx}`} name={tag} className="max-w-full shrink-0" />
        ))}
      </span>
    );
  }
  return <span className={cn("block min-w-0 truncate", end && "text-end")}>{text}</span>;
}
