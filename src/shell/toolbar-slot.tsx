// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The main window has one unified toolbar (DESIGN.md › Navigation). The
 * shell draws its leading part: the sidebar toggle, Back, and what the page is
 * headed by, which the page says with `usePageTitle`. The areas and pages in
 * `toolbar-routes.ts` put their own items after it with `<ToolbarItems>`.
 */
import { useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";

export interface PageTitle {
  /** What the page is about, such as a Deck or a file. Without it the toolbar names the area. */
  title?: string;
  /** What kind of page it is, or a count, such as Browse's "1 204 Cards". */
  subtitle?: string | null;
  /** There are changes that are not saved: the toolbar says so in the subtitle's place. */
  edited?: boolean;
}

interface ToolbarSlot {
  /** The element the trailing items render into; null while the toolbar is folded away (Focus). */
  element: HTMLElement | null;
  page: PageTitle;
  setElement(element: HTMLElement | null): void;
}

const NOTHING: PageTitle = {};

export const useToolbarSlot = create<ToolbarSlot>((set) => ({
  element: null,
  page: NOTHING,
  setElement: (element) => set({ element }),
}));

/** Renders the items of an area or page at the trailing end of the window toolbar, as items of its one row. */
export function ToolbarItems({ children }: { children: ReactNode }) {
  const element = useToolbarSlot((s) => s.element);
  return element ? createPortal(children, element) : null;
}

/** Heads the toolbar while the calling screen is shown. It is there in the first frame of the screen, and goes with it. */
export function usePageTitle({ title, subtitle, edited }: PageTitle): void {
  useLayoutEffect(() => {
    const page = { title, subtitle, edited };
    useToolbarSlot.setState({ page });
    return () => {
      if (useToolbarSlot.getState().page === page) useToolbarSlot.setState({ page: NOTHING });
    };
  }, [title, subtitle, edited]);
}
