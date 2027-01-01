// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * A 24px edge fade for scrollable picker lists (the command palette and Study
 * Deck), applied only on an edge that still has more items out of view.
 */
import { useEffect, useState, type CSSProperties, type RefCallback } from "react";

export function scrollFadeMask(top: boolean, bottom: boolean): string | undefined {
  if (top && bottom) return "linear-gradient(to bottom, transparent 0, black 24px, black calc(100% - 24px), transparent 100%)";
  if (top) return "linear-gradient(to bottom, transparent 0, black 24px, black 100%)";
  if (bottom) return "linear-gradient(to bottom, black 0, black calc(100% - 24px), transparent 100%)";
  return undefined;
}

/**
 * Returns a callback ref and mask style. Using a callback ref ensures lists
 * mounted inside a Radix Portal (which attaches after the parent's initial
 * render) measure their scroll edges as soon as the node enters the DOM.
 */
export function useScrollFade(watch: unknown): [RefCallback<HTMLElement>, CSSProperties | undefined] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });

  useEffect(() => {
    if (!el) return;
    const update = () => {
      const top = el.scrollTop > 1;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [el, watch]);

  const mask = scrollFadeMask(edges.top, edges.bottom);
  return [setEl, mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined];
}
