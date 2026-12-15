// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The main window has one unified toolbar (REDESIGN-DESKTOP.md §3.3). The
 * shell draws its leading part (sidebar toggle, title, subtitle); each area
 * puts its own trailing items into it with `<ToolbarItems>`, and may set a
 * subtitle such as Browse's "1 204 Cards shown".
 */
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";

interface ToolbarSlot {
  /** The element the trailing items render into; null while the toolbar is folded away (Focus). */
  element: HTMLElement | null;
  subtitle: string | null;
  /** How many screens currently supply items: the shell's default items show only at zero. */
  owners: number;
  setElement(element: HTMLElement | null): void;
  setSubtitle(subtitle: string | null): void;
  claim(): () => void;
}

export const useToolbarSlot = create<ToolbarSlot>((set) => ({
  element: null,
  subtitle: null,
  owners: 0,
  setElement: (element) => set({ element }),
  setSubtitle: (subtitle) => set({ subtitle }),
  claim() {
    set((s) => ({ owners: s.owners + 1 }));
    return () => set((s) => ({ owners: Math.max(0, s.owners - 1) }));
  },
}));

/**
 * Renders the area's toolbar items at the trailing end of the window toolbar.
 * While any screen renders it, the shell's default items (Add, New, Search,
 * Study) step aside.
 */
export function ToolbarItems({ children }: { children: ReactNode }) {
  const element = useToolbarSlot((s) => s.element);
  useEffect(() => useToolbarSlot.getState().claim(), []);
  return element ? createPortal(children, element) : null;
}

/** Sets the toolbar subtitle while the calling screen is shown. */
export function useToolbarSubtitle(subtitle: string | null): void {
  useEffect(() => {
    useToolbarSlot.getState().setSubtitle(subtitle);
    return () => {
      if (useToolbarSlot.getState().subtitle === subtitle) useToolbarSlot.getState().setSubtitle(null);
    };
  }, [subtitle]);
}
