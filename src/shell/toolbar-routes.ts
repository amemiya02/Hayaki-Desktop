// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { Route } from "@/lib/nav";

/**
 * The areas and pages that fill the toolbar themselves, with `<ToolbarItems>`.
 * The others get Sync and the search field. The route decides, not the screen
 * once it has loaded, so the toolbar never shows one set of items and then
 * another.
 */
const OWN_ITEMS: ReadonlySet<Route["name"]> = new Set<Route["name"]>([
  "decks",
  "browse",
  "stats",
  "change-notetype",
  "deck-options",
  "import-csv",
  "notetypes",
  "notetype",
  "plugins",
]);

/** Those of them with a search of their own for ⌘F. On the others it opens Browse, at its search field. */
const OWN_SEARCH: ReadonlySet<Route["name"]> = new Set<Route["name"]>(["decks", "browse", "stats", "deck-options"]);

/** Settings, Add and the old Deck overview are not pages: a stray route to one shows Decks. */
const shown = ({ name }: Route): Route["name"] => (name === "deck" || name === "settings" || name === "add" ? "decks" : name);

export const bringsToolbarItems = (route: Route): boolean => OWN_ITEMS.has(shown(route));

export const searchesInBrowse = (route: Route): boolean => bringsToolbarItems(route) && !OWN_SEARCH.has(shown(route));
