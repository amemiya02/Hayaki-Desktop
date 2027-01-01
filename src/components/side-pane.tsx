// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useEffect, useState, type ReactNode } from "react";

import { cn } from "./ui";

interface Pane {
  open: boolean;
  /** The window's width when this was drawn, of a pane that depends on it. */
  width: number | undefined;
  /** It is on the page: open, or on its way out. */
  here: boolean;
  /** It moves to where it is going. Not at first, and not when a narrower window put it away. */
  slides: boolean;
}

export const firstPane = (open: boolean, width?: number): Pane => ({ open, width, here: open, slides: false });

/** The pane after it was drawn again, the same one if nothing about it changed. */
export function nextPane(pane: Pane, open: boolean, width?: number): Pane {
  if (pane.open === open) return pane.width === width ? pane : { ...pane, width };
  const slides = pane.width === width;
  return { open, width, slides, here: open || slides };
}

/** It has left, or ought to have. */
export const gonePane = (pane: Pane): Pane => (pane.open || !pane.here ? pane : { ...pane, here: false });

/** Longer than the way out, for a window that draws nothing and so never says that it is over. */
const GONE_MS = 300;

/**
 * A pane at the end or the bottom of a screen, which a button or a key shows
 * and hides (DESIGN.md › Layout). Its neighbour has its final size at once, so
 * it is laid out once, and the pane slides over it. On its way out it takes no
 * room, no focus and no clicks; opened again, it turns where it is.
 *
 * The parent is a flex box that clips (`overflow-hidden`), is the pane's
 * containing block (`relative`) and keeps its layers to itself (`isolate`);
 * the neighbour fills what the pane leaves.
 */
export function SidePane({
  open,
  size,
  edge = "end",
  windowWidth,
  label,
  id,
  className,
  children,
}: {
  open: boolean;
  /** In pixels: its width at the end, its height at the bottom. */
  size: number;
  edge?: "end" | "bottom";
  /** For a pane that a narrower window puts away: then it is gone at once. */
  windowWidth?: number;
  label: string;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const [pane, setPane] = useState(() => firstPane(open, windowWidth));
  const next = nextPane(pane, open, windowWidth);
  if (next !== pane) setPane(next);

  const leaving = next.here && !open;
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setPane(gonePane), GONE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  if (!next.here) return null;
  const atEnd = edge === "end";
  return (
    <aside
      id={id}
      aria-label={label}
      aria-hidden={leaving || undefined}
      inert={leaving}
      onTransitionEnd={(e) => e.target === e.currentTarget && setPane(gonePane)}
      style={atEnd ? { width: size } : { height: size }}
      className={cn(
        // Over what is sticky in its neighbour.
        "z-20 overflow-hidden bg-bg",
        open ? "relative shrink-0" : "absolute end-0",
        !open && (atEnd ? "inset-y-0" : "bottom-0 start-0"),
        next.slides && "transition-[translate]",
        next.slides && (open ? "duration-[var(--dur)] ease-out" : "duration-[var(--dur-quick)] ease-standard"),
        // Where it comes from, and goes to.
        next.slides && open && (atEnd ? "starting:translate-x-full rtl:starting:-translate-x-full" : "starting:translate-y-full"),
        !open && (atEnd ? "translate-x-full rtl:-translate-x-full" : "translate-y-full"),
        className,
      )}
    >
      {children}
    </aside>
  );
}

/**
 * The line of a divider that can be dragged, in the middle of its 8px: seen
 * once the pointer has stayed on it, and while it is dragged or has the focus.
 * The divider is its `group`, with `data-dragging` while it is.
 */
export const dividerLine =
  "pointer-events-none absolute transition-colors duration-[var(--dur-fast)] " +
  "group-hover:bg-line-strong group-hover:delay-[120ms] " +
  "group-focus-visible:bg-accent group-focus-visible:delay-0 group-data-dragging:bg-accent group-data-dragging:delay-0";
