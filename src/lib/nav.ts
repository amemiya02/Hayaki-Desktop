// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "zustand";

export type Route =
  | { name: "decks" }
  | { name: "deck"; deckId: bigint }
  | { name: "deck-options"; deckId: bigint }
  | { name: "study"; deckId: bigint | null }
  /** `find`: its search field has the focus first, rather than its list. */
  | { name: "browse"; search?: string; find?: true }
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
 * A screen with unsaved work registers a guard, which is asked before any
 * navigation: true lets it happen now, a promise once the person has answered
 * whether to give the work up.
 */
export type LeaveGuard = () => true | Promise<boolean>;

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
  const answer = guard?.() ?? true;
  if (answer === true) return navigate();
  void answer.then((leave) => {
    if (!leave) return stay();
    if (leaveGuard === guard) leaveGuard = null;
    navigate();
  });
}

/** Asks about unsaved work on screen without leaving it, for when it would go with the collection. False: it is kept. */
export async function askToLeave(): Promise<boolean> {
  return (await leaveGuard?.()) ?? true;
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
