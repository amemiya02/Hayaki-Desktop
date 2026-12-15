// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Window-level state the toolbar, the menu bar and the areas share: the
 * Inspector's visibility, the New Deck prompt, and runners that live in the
 * workspace (sync, with its dialogs) but are started from anywhere.
 */
import { create } from "zustand";

/** "auto" shows the Inspector when the window is wide enough (REDESIGN-DESKTOP.md §3.1). */
export type InspectorMode = "auto" | "shown" | "hidden";

const INSPECTOR_KEY = "hayaki.inspector";

/** The window width from which the Inspector shows by default. */
export const INSPECTOR_MIN_WINDOW = 1180;

function storedInspector(): InspectorMode {
  try {
    const value = localStorage.getItem(INSPECTOR_KEY);
    return value === "shown" || value === "hidden" ? value : "auto";
  } catch {
    return "auto";
  }
}

interface Shell {
  inspector: InspectorMode;
  /** Toggles the Inspector from what is on screen now (⌥⌘I). */
  toggleInspector(visibleNow: boolean): void;
  creatingDeck: boolean;
  setCreatingDeck(open: boolean): void;
  /** Runs a sync with its dialogs; set by the workspace. */
  sync: (() => void) | null;
  setSync(sync: (() => void) | null): void;
  /** A Deck another screen asked the Decks area to select (the old Deck overview route). */
  pendingDeck: bigint | null;
  selectDeck(deckId: bigint | null): void;
}

export const useShell = create<Shell>((set) => ({
  inspector: storedInspector(),
  toggleInspector(visibleNow) {
    const inspector: InspectorMode = visibleNow ? "hidden" : "shown";
    try {
      localStorage.setItem(INSPECTOR_KEY, inspector);
    } catch {
      // Kept for this session only.
    }
    set({ inspector });
  },
  creatingDeck: false,
  setCreatingDeck: (creatingDeck) => set({ creatingDeck }),
  sync: null,
  setSync: (sync) => set({ sync }),
  pendingDeck: null,
  selectDeck: (pendingDeck) => set({ pendingDeck }),
}));

/** Whether the Inspector shows at this window width. */
export function inspectorVisible(mode: InspectorMode, windowWidth: number): boolean {
  return mode === "shown" || (mode === "auto" && windowWidth >= INSPECTOR_MIN_WINDOW);
}
