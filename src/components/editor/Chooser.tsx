// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The unified searchable chooser for Decks and Note Types (DESIGN.md › Inputs /
 * Fields): one virtualized 320px list (36px search row, 28px r6 items with
 * PathText and leading check, at most ten rows before scrolling) paired with
 * either a 28px toolbar PopUpButton or a 32px bordered field trigger.
 */
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, Search } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { PathText } from "@/components/path-text";
import { PopUpButton } from "@/components/toolbar";
import { cn, menuRowClass, menuSeparatorClass, MenuTick, PopoverContent, Spinner, Tooltip } from "@/components/ui";
import { ariaChord } from "@/lib/chord";
import { isComposing } from "@/lib/dom";
import { te } from "@/lib/strings/editor";

export interface ChooserItem {
  id: bigint;
  name: string;
}

export interface ChooserAction {
  id: string;
  label: string;
  icon?: ReactNode;
  run: () => void;
}

const ROW_HEIGHT = 28;
const MAX_VISIBLE_ROWS = 10;

/** Filters items by any case-insensitive substring of their full path. */
export function filterChooserItems(items: readonly ChooserItem[], query: string): ChooserItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items as ChooserItem[];
  return items.filter((item) => item.name.toLowerCase().includes(needle));
}

export function ChooserList({
  items,
  value,
  searchLabel,
  hierarchical,
  actions,
  loading,
  inputId,
  listHeight,
  commitOnClick = true,
  onSelect,
  onPick,
  onAction,
  className,
}: {
  items: readonly ChooserItem[];
  value: bigint | null;
  searchLabel: string;
  hierarchical?: boolean;
  actions?: readonly ChooserAction[];
  loading?: boolean;
  inputId?: string;
  /** Fixed pixel height for dialog lists; defaults to at most 10 rows (280px). */
  listHeight?: number;
  /** False in dialogs where single-click picks and Enter / double-click / footer confirms. */
  commitOnClick?: boolean;
  onSelect: (id: bigint) => void;
  /** Updates committed selection on initial load, filter, keyboard move or click — never on pointer hover. */
  onPick?: (item: ChooserItem | null) => void;
  onAction?: (action: ChooserAction) => void;
  className?: string;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterChooserItems(items, query), [items, query]);
  const actionCount = actions?.length ?? 0;
  const totalCount = filtered.length + actionCount;

  const initialIndex = useMemo(() => {
    if (value === null) return 0;
    const idx = items.findIndex((item) => item.id === value);
    return idx >= 0 ? idx : 0;
  }, [items, value]);

  const [active, setActive] = useState(initialIndex);
  const scroller = useRef<HTMLDivElement>(null);

  // Reset active row when filter changes; keep chosen item focused on initial open.
  const queryRef = useRef(query);
  useEffect(() => {
    if (query !== queryRef.current) {
      queryRef.current = query;
      setActive(0);
      scroller.current?.scrollTo({ top: 0 });
      onPick?.(filtered[0] ?? null);
    }
  }, [query, filtered, onPick]);

  // Seed dialog selection once items arrive (or if the chosen item disappeared).
  const seeded = useRef(false);
  useEffect(() => {
    if (!onPick) return;
    if (!seeded.current && filtered.length > 0 && value === null) {
      seeded.current = true;
      onPick(filtered[0]);
    } else if (filtered.length === 0 && value !== null) {
      onPick(null);
    }
  }, [filtered, value, onPick]);

  // Clamp active index if the list shrinks.
  const clampedActive = totalCount === 0 ? -1 : Math.min(active, totalCount - 1);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    initialRect: { width: 312, height: listHeight ?? ROW_HEIGHT * MAX_VISIBLE_ROWS },
    overscan: 6,
    getItemKey: (index) => String(filtered[index].id),
  });

  // Scroll the chosen item into view when the list opens.
  const scrolledInitial = useRef(false);
  useEffect(() => {
    if (scrolledInitial.current || filtered.length === 0) return;
    scrolledInitial.current = true;
    if (initialIndex > 0 && initialIndex < filtered.length) {
      virtualizer.scrollToIndex(initialIndex, { align: "center" });
    }
  }, [filtered.length, initialIndex, virtualizer]);

  const move = (next: number) => {
    if (totalCount === 0) return;
    const wrapped = (next + totalCount) % totalCount;
    setActive(wrapped);
    if (wrapped < filtered.length) {
      virtualizer.scrollToIndex(wrapped, { align: "auto" });
      onPick?.(filtered[wrapped]);
    }
  };

  const activate = (index: number) => {
    if (!commitOnClick && value !== null && filtered.some((item) => item.id === value)) {
      onSelect(value);
      return;
    }
    if (index < 0 || index >= totalCount) return;
    if (index < filtered.length) {
      onSelect(filtered[index].id);
    } else if (actions) {
      const action = actions[index - filtered.length];
      if (action) onAction ? onAction(action) : action.run();
    }
  };

  const virtualItems = virtualizer.getVirtualItems();
  const maxHeight = listHeight ?? ROW_HEIGHT * MAX_VISIBLE_ROWS + 8;

  return (
    <div className={cn("flex flex-col overflow-hidden", className)}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
        <input
          id={inputId}
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={clampedActive >= 0 ? `${listId}-opt-${clampedActive}` : undefined}
          value={query}
          placeholder={searchLabel}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (isComposing(e.nativeEvent)) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              move(clampedActive + 1);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              move(clampedActive - 1);
            } else if (e.key === "Enter") {
              e.preventDefault();
              activate(clampedActive);
            }
          }}
          className="h-9 w-full bg-transparent text-control font-normal text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none"
        />
      </div>

      <div
        ref={scroller}
        id={listId}
        role="listbox"
        aria-label={searchLabel}
        style={listHeight ? { height: listHeight } : { maxHeight: `min(${maxHeight}px, 60vh)` }}
        className="min-h-0 overflow-y-auto overscroll-contain p-1 [--menu-lead:32px]"
      >
        {loading ? (
          <div className="grid h-24 place-items-center">
            <Spinner />
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex h-9 items-center justify-center px-3 text-control text-ink-3">{te("noMatches")}</div>
        ) : (
          <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
            {virtualItems.map((row) => {
              const item = filtered[row.index];
              const chosen = item.id === value;
              const highlighted = row.index === clampedActive;
              return (
                <div
                  key={row.key}
                  id={`${listId}-opt-${row.index}`}
                  role="option"
                  aria-selected={chosen}
                  data-highlighted={highlighted ? "" : undefined}
                  onMouseMove={() => active !== row.index && setActive(row.index)}
                  onClick={() => {
                    setActive(row.index);
                    if (commitOnClick) onSelect(item.id);
                    else onPick?.(item);
                  }}
                  onDoubleClick={() => {
                    if (!commitOnClick) {
                      onPick?.(item);
                      onSelect(item.id);
                    }
                  }}
                  style={{ height: ROW_HEIGHT, transform: `translateY(${row.start}px)` }}
                  className={cn(menuRowClass, "absolute inset-x-0 top-0", highlighted && "bg-highlight")}
                >
                  {chosen && <MenuTick />}
                  {hierarchical ? <PathText name={item.name} /> : <span className="truncate">{item.name}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {actions && actions.length > 0 && (
        <div className="shrink-0 p-1 pt-0 [--menu-lead:32px]">
          <div role="separator" className={cn(menuSeparatorClass, "mt-0")} />
          {actions.map((action, i) => {
            const index = filtered.length + i;
            const highlighted = index === clampedActive;
            return (
              <button
                key={action.id}
                id={`${listId}-opt-${index}`}
                type="button"
                data-highlighted={highlighted ? "" : undefined}
                onMouseMove={() => active !== index && setActive(index)}
                onClick={() => (onAction ? onAction(action) : action.run())}
                className={cn(menuRowClass, "w-full text-start", highlighted && "bg-highlight")}
              >
                {action.icon}
                <span className="truncate">{action.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Chooser({
  trigger = "field",
  label,
  shortcut,
  items,
  value,
  onSelect,
  open,
  onOpenChange,
  searchLabel,
  hierarchical,
  actions,
  disabled,
  className,
}: {
  trigger?: "field" | "toolbar";
  label: string;
  shortcut?: string;
  items: readonly ChooserItem[];
  value: bigint | null;
  onSelect: (id: bigint) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  searchLabel: string;
  hierarchical?: boolean;
  actions?: readonly ChooserAction[];
  disabled?: boolean;
  className?: string;
}) {
  const current = items.find((item) => item.id === value);
  const shownValue = !current ? "—" : hierarchical ? <PathText name={current.name} title="" /> : current.name;

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Tooltip content={label} keys={shortcut}>
        <Popover.Trigger asChild disabled={disabled}>
          {trigger === "toolbar" ? (
            <PopUpButton
              label={label}
              value={shownValue}
              aria-keyshortcuts={ariaChord(shortcut)}
              aria-label={current ? `${label}: ${current.name}` : label}
              className={cn("shrink", className)}
            />
          ) : (
            <button
              type="button"
              aria-keyshortcuts={ariaChord(shortcut)}
              aria-label={current ? `${label}: ${current.name}` : label}
              className={cn(
                "flex h-8 min-w-0 max-w-[320px] items-center gap-2 rounded-[8px] border border-line bg-surface ps-2.5 pe-2 text-control",
                "transition-[border-color,box-shadow] duration-[var(--dur-fast)] hover:border-line-strong",
                "data-[state=open]:border-accent data-[state=open]:shadow-ring disabled:opacity-45",
                className,
              )}
            >
              <span className="shrink-0 text-ink-3">{label}</span>
              <span className="min-w-0 truncate font-medium text-ink">{shownValue}</span>
              <ChevronDown aria-hidden className="ms-auto size-3 shrink-0 text-ink-3" />
            </button>
          )}
        </Popover.Trigger>
      </Tooltip>
      <PopoverContent
        align="start"
        sideOffset={trigger === "toolbar" ? 8 : 6}
        onCloseAutoFocus={(e) => {
          // Another chooser took this one's place (e.g. Ctrl+D while Ctrl+N is open): keep focus there.
          if (document.querySelector("[role=dialog][data-state=open]")) e.preventDefault();
        }}
        className="w-[320px] max-w-[calc(100vw-16px)] overflow-hidden p-0"
      >
        <ChooserList
          items={items}
          value={value}
          searchLabel={searchLabel}
          hierarchical={hierarchical}
          actions={actions}
          onSelect={(id) => {
            onSelect(id);
            onOpenChange(false);
          }}
          onAction={(action) => {
            onOpenChange(false);
            action.run();
          }}
        />
      </PopoverContent>
    </Popover.Root>
  );
}
