// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Browse's toolbar search field (DESIGN.md › Inputs / Fields): takes the free
 * room at the end of the toolbar (160 to 480px, narrowing further in tight
 * windows), fades overflowing text at rest, offers a clear button replaced by
 * a spinner after 300ms, and reports invalid queries in a popover under the
 * field without moving the table.
 */
import { CircleAlert, Search, X } from "lucide-react";
import { Popover } from "radix-ui";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";

import { cn, PopoverContent, Spinner } from "@/components/ui";
import { withChord } from "@/lib/chord";
import { isComposing } from "@/lib/dom";
import { direction, tr } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { SHORTCUTS } from "./keys";

function useDelayed(active: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), ms);
    return () => window.clearTimeout(timer);
  }, [active, ms]);
  return active && shown;
}

export interface BrowseSearchProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onClear: () => void;
  onEscape: () => void;
  onDismissError: () => void;
  searching: boolean;
  error: string | null;
  /** Override for deterministic server rendering in tests. */
  showSpinner?: boolean;
}

export const BrowseSearch = forwardRef<HTMLInputElement, BrowseSearchProps>(function BrowseSearch(
  { value, onChange, onSubmit, onClear, onEscape, onDismissError, searching, error, showSpinner },
  ref,
) {
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inputRef.current!);

  const [focused, setFocused] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const delayedSpinner = useDelayed(searching, 300);
  const spinner = showSpinner ?? delayedSpinner;
  const hasTrailing = spinner || value.length > 0;

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const measure = () => setOverflowing(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, hasTrailing]);

  const fadeMask =
    !focused && overflowing && value.length > 0
      ? `linear-gradient(${direction() === "rtl" ? "to left" : "to right"}, black calc(100% - 16px), transparent)`
      : undefined;

  return (
    <Popover.Root open={!!error} onOpenChange={(open) => !open && onDismissError()}>
      <form
        ref={formRef}
        role="search"
        className="relative h-7 min-w-[160px] max-w-[480px] flex-[1.2_9999_0px] @max-[700px]/toolbar:min-w-[120px] @max-[480px]/toolbar:min-w-[80px]"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(value);
        }}
      >
        {/* Where only a few letters have room, the field takes the title's place while it is typed in. */}
        <Popover.Anchor asChild>
          <div
            data-over-title
            className={cn(
              "absolute inset-y-0 end-0 flex w-full items-center rounded-[7px] border bg-surface transition-[border-color,box-shadow] duration-[var(--dur-fast)] @max-[480px]/toolbar:focus-within:w-[208px]",
              error
                ? "border-danger focus-within:border-danger focus-within:shadow-ring-danger"
                : "border-line hover:border-line-strong focus-within:border-accent focus-within:shadow-ring",
            )}
          >
            <Search aria-hidden className="pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
            <input
              ref={inputRef}
              value={value}
              onChange={(e) => {
                if (error) onDismissError();
                onChange(e.target.value);
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                if (inputRef.current) inputRef.current.scrollLeft = 0;
              }}
              onKeyDown={(e) => {
                if (isComposing(e.nativeEvent)) return;
                if (e.key === "Escape") {
                  e.preventDefault();
                  if (error) onDismissError();
                  onEscape();
                  return;
                }
                if (error && e.key !== "Enter" && !["Shift", "Control", "Alt", "Meta"].includes(e.key)) {
                  onDismissError();
                }
              }}
              placeholder={tr("browsing-search-bar-hint")}
              aria-label={tr("actions-search")}
              title={value || withChord(tr("actions-search"), SHORTCUTS.focusSearch)}
              aria-invalid={error ? "true" : undefined}
              aria-describedby={error ? "browse-search-error" : undefined}
              spellCheck={false}
              style={fadeMask ? { maskImage: fadeMask, WebkitMaskImage: fadeMask } : undefined}
              className={cn(
                "h-full min-w-0 flex-1 bg-transparent ps-7 text-control font-normal text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none",
                // On Windows, Segoe UI's line box sits 1px lower inside a bordered 28px input than flex-centered toolbar labels.
                "[:root[data-platform=windows]_&]:pb-px",
                hasTrailing ? "pe-1" : "pe-2.5",
              )}
            />
            {spinner ? (
              <span className="me-1 grid size-5 shrink-0 place-items-center">
                <Spinner className="size-3.5" />
              </span>
            ) : (
              value.length > 0 && (
                <button
                  type="button"
                  aria-label={tb("clearSearch")}
                  title={tb("clearSearch")}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onDismissError();
                    onClear();
                    inputRef.current?.focus();
                  }}
                  className="me-1 grid size-5 shrink-0 place-items-center rounded-[5px] text-ink-3 transition-colors duration-[var(--dur-fast)] hover:bg-hover hover:text-ink active:bg-press active:duration-0"
                >
                  <X aria-hidden className="size-3" />
                </button>
              )
            )}
          </div>
        </Popover.Anchor>
      </form>
      <PopoverContent
        id="browse-search-error"
        role="alert"
        align="start"
        side="bottom"
        sideOffset={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (formRef.current?.contains(e.target as Node)) e.preventDefault();
        }}
        className="flex w-auto max-w-[min(420px,calc(100vw-16px))] items-start gap-2 px-3 py-2.5"
      >
        <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-danger" />
        <span className="selectable min-w-0 text-caption leading-[18px] text-ink">{error}</span>
      </PopoverContent>
    </Popover.Root>
  );
});
