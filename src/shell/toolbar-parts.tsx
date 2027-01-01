// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Items of the main window's toolbar that more than one area has: Sync, the
 * search field that leads to Browse, Back, and a button whose menu is the
 * system's. The buttons themselves are in `components/toolbar.tsx`.
 */
import { ChevronDown, ChevronLeft, RefreshCw, Search } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Keys } from "@/components/keys";
import { ToolbarButton } from "@/components/toolbar";
import { TextField } from "@/components/ui";
import { isTyping } from "@/lib/dom";
import { tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { ts } from "@/lib/strings/shell";
import { useSync } from "@/lib/sync";

import { popupMenu, type NativeItem } from "./native-menu";
import { useShell } from "./shell-state";
import { SyncIndicator } from "./SyncIndicator";

/** A toolbar pull-down button whose menu is the system's. */
export function ToolbarMenuButton({ label, items, children, iconOnly }: { label: string; items: () => NativeItem[]; children: ReactNode; iconOnly?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <ToolbarButton
      ref={ref}
      label={label}
      iconOnly={iconOnly}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => {
        setOpen(true);
        void popupMenu(items(), ref.current).finally(() => setOpen(false));
      }}
    >
      {children}
      {!iconOnly && <ChevronDown className="-me-0.5 size-3! text-ink-3!" />}
    </ToolbarButton>
  );
}

/** Sync: a quiet icon while idle (Y), the progress pill while it runs. */
export function SyncButton() {
  const syncing = useSync((s) => s.phase !== "idle");
  const run = useShell((s) => s.sync);
  if (syncing) return <SyncIndicator />;
  return (
    <ToolbarButton iconOnly label={tr("qt-misc-sync")} keys="Y" onClick={() => run?.()}>
      <RefreshCw />
    </ToolbarButton>
  );
}

/** The search field that leads to Browse with the query (⌘F). */
export function ToolbarSearch() {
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
      className="relative w-[220px] min-w-[140px] shrink-[9999]"
      onSubmit={(e) => {
        e.preventDefault();
        go({ name: "browse", search: query });
        setQuery("");
        input.current?.blur();
      }}
    >
      <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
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

