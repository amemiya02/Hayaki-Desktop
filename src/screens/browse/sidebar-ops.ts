// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * What Browse keeps in the collection besides Cards: flag names and saved
 * searches (`aqt/browser/sidebar/tree.py`), and clearing unused tags.
 */
import * as core from "@/lib/anki/generated/core";
import { tr } from "@/lib/i18n";

import { readJson, writeJson } from "./config";

/** What a person typed as a name: Anki drops double quotes. */
export function cleanName(text: string): string {
  return text.replaceAll('"', "").trim();
}

export async function clearUnusedTags(): Promise<string> {
  const out = await core.clearUnusedTags();
  return tr("browsing-notes-updated", { count: out.count });
}

/** Names a flag, or with an empty name goes back to its default, as Anki does. */
export async function setFlagName(flag: number, name: string): Promise<void> {
  const labels = await readJson<Record<string, string>>("flagLabels", {});
  const next = { ...(labels && typeof labels === "object" ? labels : {}) };
  const clean = cleanName(name);
  if (clean) next[String(flag)] = clean;
  else delete next[String(flag)];
  await writeJson("flagLabels", next);
}

interface SavedChange {
  saved: Record<string, string>;
  /** The name that would be overwritten, so the caller can ask first. */
  overwrites: string | null;
}

/** Renames a saved search; the entry under the new name is replaced. */
export function renameSaved(saved: Record<string, string>, from: string, to: string): SavedChange {
  if (!Object.hasOwn(saved, from) || from === to || to === "__proto__") {
    return { saved, overwrites: null };
  }
  const text = saved[from];
  const entries = Object.entries(saved).filter(([k]) => k !== from && k !== to);
  entries.push([to, text]);
  return {
    saved: Object.fromEntries(entries),
    overwrites: Object.hasOwn(saved, to) ? to : null,
  };
}
