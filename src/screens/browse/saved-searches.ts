// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Anki's saved searches (Browse ▸ Save Current Search), kept in the
 * collection's `savedFilters` config as Anki keeps them, so they carry over
 * between Hayaki and Anki. The app sidebar lists them under Searches; Browse's
 * scope bar adds to them.
 */
import { useQuery } from "@tanstack/react-query";

import { confirm } from "@/components/confirm";
import * as core from "@/lib/anki/generated/core";
import { localeCompare, tr } from "@/lib/i18n";
import { queryClient } from "@/lib/queries";

import { readSavedSearches, writeSavedSearches } from "./config";
import { parsable } from "./search";
import { cleanName, renameSaved } from "./sidebar-ops";

export interface SavedSearch {
  name: string;
  search: string;
}

const KEY = ["browse", "saved"] as const;

/** Saved searches by name, in the interface language's order. */
export function savedList(saved: Record<string, string>): SavedSearch[] {
  return Object.entries(saved)
    .filter(([, search]) => typeof search === "string")
    .map(([name, search]) => ({ name, search }))
    .sort((a, b) => localeCompare(a.name, b.name));
}

/** The saved searches; refreshed after each change here and whenever the collection changes. */
export function useSavedSearches() {
  return useQuery({ queryKey: KEY, queryFn: async () => savedList(await readSavedSearches()) });
}

/** Config writes are quiet (they change no Cards), so the list refreshes itself. */
async function write(saved: Record<string, string>): Promise<void> {
  await writeSavedSearches(saved);
  await queryClient.invalidateQueries({ queryKey: KEY });
}

const askOverwrite = (name: string, action: string) =>
  confirm({ title: tr("browsing-sidebar-saved-searches"), message: tr("browsing-confirm-saved-search-overwrite", { name }), confirm: action });

/**
 * Saves `search` under `name`, in the form the core writes it. Asks before
 * replacing a different search of the same name, as Anki does; resolves
 * false when nothing was saved.
 */
export async function saveSearch(name: string, search: string): Promise<boolean> {
  const clean = cleanName(name);
  if (!clean || clean === "__proto__") return false;
  let text = search.trim();
  try {
    text = text ? (await core.buildSearchString(parsable(text))).val : "";
  } catch {
    // Kept as typed; Browse reports the error when it is run.
  }
  const saved = await readSavedSearches();
  if (Object.hasOwn(saved, clean) && saved[clean] !== text && !(await askOverwrite(clean, tr("actions-save")))) return false;
  await write({ ...saved, [clean]: text });
  return true;
}

/** Renames a saved search, asking before it replaces another of the new name. Resolves false when nothing changed. */
export async function renameSavedSearch(old: string, next: string): Promise<boolean> {
  const clean = cleanName(next);
  if (!clean || clean === old) return false;
  const saved = await readSavedSearches();
  const result = renameSaved(saved, old, clean);
  if (result.saved === saved) return false;
  if (result.overwrites && !(await askOverwrite(clean, tr("actions-rename")))) return false;
  await write(result.saved);
  return true;
}

export async function deleteSavedSearch(name: string): Promise<void> {
  const saved = await readSavedSearches();
  if (!Object.hasOwn(saved, name)) return;
  const next = { ...saved };
  delete next[name];
  await write(next);
}
