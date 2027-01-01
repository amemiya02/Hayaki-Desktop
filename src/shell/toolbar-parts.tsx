// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Items of the main window's toolbar that more than one area has: Sync, the
 * search field that leads to Browse, Back, and a button whose menu is the
 * system's. The buttons themselves are in `components/toolbar.tsx`.
 */
import { ChevronDown, ChevronLeft, RefreshCw, Search } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Keys } from "@/components/keys";
import { ToolbarButton } from "@/components/toolbar";
import { cn, Spinner, TextField } from "@/components/ui";
import { isTyping } from "@/lib/dom";
import { tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { ts } from "@/lib/strings/shell";
import { useSync } from "@/lib/sync";

import { popupMenu, type NativeItem } from "./native-menu";
import { useShell } from "./shell-state";
import { syncPill } from "./sync-pill";
import { SyncPopoverContent } from "./SyncIndicator";

/** A toolbar pull-down button whose menu is the system's. */
export function ToolbarMenuButton({ label, items, children, iconOnly }: { label: string; items: () => NativeItem[]; children: ReactNode; iconOnly?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const opened = useRef(0);
  return (
    <ToolbarButton
      ref={ref}
      label={label}
      iconOnly={iconOnly}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => {
        const mine = ++opened.current;
        setOpen(true);
        void popupMenu(items(), ref.current).finally(() => {
          if (opened.current === mine) setOpen(false);
        });
      }}
    >
      {children}
      {!iconOnly && <ChevronDown className="-me-0.5 size-3! text-ink-3!" />}
    </ToolbarButton>
  );
}

/**
 * Sync: always a 32×28px icon button whose icon gives way to a 16px spinner
 * in place while syncing. From 1000px window width the status text expands
 * beside it (with 3px room so no focus halo is cut) and leaves first when the
 * sync ends; under 1000px it stays in the tooltip.
 */
export function SyncButton() {
  const phase = useSync((s) => s.phase);
  const progress = useSync((s) => s.progress);
  const run = useShell((s) => s.sync);
  const live = syncPill(phase, progress);
  const [open, setOpen] = useState(false);
  const last = useRef(live);
  if (live) last.current = live;
  const pill = live ?? last.current;
  const [spinning, setSpinning] = useState(!!live);

  useEffect(() => {
    if (live) {
      setSpinning(true);
      return;
    }
    setOpen(false);
    // The words leave first over --dur-quick before the spinner hands back to RefreshCw.
    const timer = window.setTimeout(() => setSpinning(false), 140);
    return () => window.clearTimeout(timer);
  }, [!!live]);

  return (
    <Popover.Root open={open && !!live} onOpenChange={setOpen}>
      <div className="inline-flex shrink-0 items-center">
        <Popover.Anchor asChild>
          <ToolbarButton
            iconOnly
            label={live ? live.full : tr("qt-misc-sync")}
            keys={live ? undefined : "Y"}
            aria-haspopup={live ? "dialog" : undefined}
            aria-expanded={live ? open : undefined}
            className="@max-[700px]/toolbar:w-8"
            onClick={() => (live ? setOpen((o) => !o) : run?.())}
          >
            <span className="grid place-items-center">
              <RefreshCw
                aria-hidden
                className={cn(
                  "col-start-1 row-start-1 transition-opacity duration-[var(--dur-fast)] ease-standard",
                  spinning ? "opacity-0" : "opacity-100",
                )}
              />
              <Spinner
                className={cn(
                  "col-start-1 row-start-1 transition-opacity duration-[var(--dur-fast)] ease-standard",
                  spinning ? "opacity-100" : "opacity-0 animate-none",
                )}
              />
            </span>
          </ToolbarButton>
        </Popover.Anchor>
        {pill && (
          <div
            inert={!live}
            aria-hidden={!live}
            className={cn(
              "-m-[3px] hidden min-[1000px]:grid transition-[grid-template-columns,opacity]",
              live
                ? "grid-cols-[1fr] opacity-100 duration-[var(--dur)] ease-out starting:grid-cols-[0fr] starting:opacity-0"
                : "grid-cols-[0fr] opacity-0 duration-[var(--dur-quick)] ease-standard",
            )}
          >
            <div className="overflow-hidden p-[3px]">
              <button
                type="button"
                tabIndex={live ? 0 : -1}
                onClick={() => setOpen((o) => !o)}
                className="ms-1 flex h-7 max-w-40 items-center whitespace-nowrap rounded-[7px] px-1.5 text-caption tabular-nums text-ink-2 transition-colors duration-[var(--dur-fast)] ease-standard hover:bg-hover hover:text-ink active:bg-press active:duration-0"
              >
                <span className="truncate">{pill.short}</span>
              </button>
            </div>
          </div>
        )}
      </div>
      {pill && <SyncPopoverContent pill={pill} />}
    </Popover.Root>
  );
}

/**
 * The search field that leads to Browse with the query (⌘F). With `folds` it is
 * only its icon where the toolbar has no room for it beside the other items;
 * with the focus it is the field again, over those before it.
 */
export function ToolbarSearch({ folds }: { folds?: boolean }) {
  const go = useNav((s) => s.go);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      // `/` is Anki's Study Deck; search keeps Ctrl/⌘+F.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !(e.ctrlKey && e.metaKey) && e.key.toLowerCase() === "f" && !isTyping(e.target)) {
        if (document.querySelector("[role=dialog]")) return;
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <form
      role="search"
      // Gives way before anything beside it, such as the title or the Study button's Deck name.
      className={cn("relative h-7 w-[220px] min-w-[140px] shrink-[9999]", folds && "@max-[550px]/toolbar:w-7 @max-[550px]/toolbar:min-w-7")}
      onSubmit={(e) => {
        e.preventDefault();
        go({ name: "browse", search: query });
        setQuery("");
        input.current?.blur();
      }}
    >
      {folds && (
        // For the pointer. Tab and a screen reader have the field itself, which is there unseen.
        <ToolbarButton iconOnly label={tr("actions-search")} keys="Ctrl+F" tabIndex={-1} aria-hidden className="hidden @max-[550px]/toolbar:inline-flex" onClick={() => input.current?.focus()}>
          <Search />
        </ToolbarButton>
      )}
      <div
        className={cn(
          "absolute inset-0",
          folds && "@max-[550px]/toolbar:start-auto @max-[550px]/toolbar:w-[220px] @max-[550px]/toolbar:not-focus-within:pointer-events-none @max-[550px]/toolbar:not-focus-within:opacity-0",
        )}
      >
        <Search aria-hidden className="pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <TextField
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && (e.currentTarget.blur(), setQuery(""))}
          placeholder={tr("actions-search")}
          aria-label={tr("actions-search")}
          className="h-7 rounded-[7px] border-line bg-surface-2 ps-7 pe-12 text-control"
        />
        <Keys keys="Ctrl+F" className="pointer-events-none absolute end-1.5 top-1/2 -translate-y-1/2" />
      </div>
    </form>
  );
}

/** The leading Back button of pages that replace an area (Deck Options, Note Types, …). */
export function BackButton() {
  const back = useNav((s) => s.back);
  return (
    <ToolbarButton iconOnly label={ts("back")} keys="Ctrl+[" className="@max-[700px]/toolbar:w-8" onClick={back}>
      <ChevronLeft className="rtl:rotate-180" />
    </ToolbarButton>
  );
}

