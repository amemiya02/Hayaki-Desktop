// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "zustand";

export type Route =
  | { name: "decks" }
  | { name: "deck"; deckId: bigint }
  | { name: "deck-options"; deckId: bigint }
  | { name: "study"; deckId: bigint | null }
  | { name: "browse"; search?: string }
  | { name: "stats"; deckId?: bigint }
  | { name: "add" }
  | { name: "settings" }
  | { name: "notetypes" }
  | { name: "notetype"; notetypeId: bigint; tab?: "fields" | "templates" | "styling" }
  | { name: "change-notetype"; noteIds: bigint[] }
  | { name: "import-csv"; path: string }
  | { name: "plugins" }
  | { name: "plugin"; pluginId: string; panelId: string }
  | { name: "image-occlusion"; mode: { kind: "add"; imagePath?: string; notetypeId?: bigint } | { kind: "edit"; noteId: bigint } };

/**
 * A screen with unsaved work registers a guard. Before any navigation the guard
 * is asked: it returns true to let navigation happen now, or false after
 * taking over (for example showing a discard dialog) and calling `proceed`
 * once the person chooses to leave, or `stay` when they keep their work.
 */
export type LeaveGuard = (proceed: () => void, stay: () => void) => boolean;

let leaveGuard: LeaveGuard | null = null;

/** Registers the guard; returns a function that removes it. */
export function setLeaveGuard(guard: LeaveGuard): () => void {
  leaveGuard = guard;
  return () => {
    if (leaveGuard === guard) leaveGuard = null;
  };
}

function guarded(navigate: () => void, stay: () => void = () => undefined): void {
  const guard = leaveGuard;
  const leave = () => {
    if (leaveGuard === guard) leaveGuard = null;
    navigate();
  };
  if (!guard || guard(leave, stay)) navigate();
}

/**
 * Some routes are windows rather than pages (Settings, Add), and a secondary
 * window hands most routes to the main window. The shell installs a redirect
 * that takes such a route before it reaches the store and says it did.
 */
let redirect: ((route: Route) => boolean) | null = null;

export function setRouteRedirect(next: ((route: Route) => boolean) | null): void {
  redirect = next;
}

interface Nav {
  route: Route;
  history: Route[];
  go(route: Route): void;
  /** Swaps the current route without a history entry or the leave guard (a screen correcting its own route). */
  replace(route: Route): void;
  back(): void;
  /** Goes back through the leave guard and resolves whether it left (false: the person kept their work). */
  backAsking(): Promise<boolean>;
}

export const useNav = create<Nav>((set, get) => ({
  route: { name: "decks" },
  history: [],
  go(route) {
    if (redirect?.(route)) return;
    const current = get().route;
    if (JSON.stringify(current, replacer) === JSON.stringify(route, replacer)) return;
    guarded(() => set({ route, history: [...get().history.slice(-20), get().route] }));
  },
  replace(route) {
    set({ route });
  },
  back() {
    void get().backAsking();
  },
  backAsking() {
    return new Promise<boolean>((resolve) => {
      guarded(
        () => {
          const history = get().history;
          const previous = history[history.length - 1] ?? { name: "decks" };
          set({ route: previous, history: history.slice(0, -1) });
          resolve(true);
        },
        () => resolve(false),
      );
    });
  },
}));

function replacer(_: string, value: unknown) {
  return typeof value === "bigint" ? value.toString() : value;
}
