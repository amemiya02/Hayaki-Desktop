// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * What the toolbar's sync pill shows for the sync store's state, and which
 * toast reports a finished sync. Progress lives in the pill, and in the dialog
 * that covers a collection sync (ReplacingDialog.tsx); a toast is for a result.
 */
import { t, tr } from "@/lib/i18n";
import type { SyncResult } from "@/lib/sync";

export interface SyncPill {
  /** The popover's heading. */
  title: string;
  /** The pill's label: a spinner and this, never more than a few characters of count. */
  short: string;
  /** Tooltip and accessible name. */
  full: string;
  /** The core's progress lines, already translated. */
  parts: string[];
  /** Media sync can be abandoned; the collection sync cannot. */
  abortable: boolean;
}

/** Up and down counts of Anki's "Added: 1,100↑ 0↓" / "Removed: 5↑ 2↓", without the zeros. */
function mediaCounts(parts: string[]): string {
  // Fluent wraps each number in bidi isolation/directional marks (U+2066..2069, U+200E/F, U+202A..202E).
  const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
  const NUMBER_ARROW = /[\d.,'’\u00a0\u202f]*\d[\d.,'’\u00a0\u202f]*\s*[↑↓]/gu;
  for (const part of parts) {
    const counts = part.replace(BIDI, "").match(NUMBER_ARROW) ?? [];
    const nonzero = counts
      .map((count) => count.replace(/[ \t]+(?=[↑↓])/g, ""))
      .filter((count) => /[1-9]/.test(count));
    if (nonzero.length > 0) return nonzero.join(" ");
  }
  return "";
}

export function syncPill(phase: "idle" | "syncing" | "media", progress: string[]): SyncPill | null {
  if (phase === "idle") return null;
  if (phase === "media") {
    const media = t("sync.mediaShort");
    return {
      title: t("sync.media"),
      short: [media, mediaCounts(progress)].filter(Boolean).join(" "),
      full: progress.length ? `${t("sync.media")} · ${progress.join(" · ")}` : tr("sync-media-starting"),
      parts: progress,
      abortable: true,
    };
  }
  const syncing = tr("sync-syncing");
  return {
    title: syncing,
    short: syncing,
    full: progress.length ? `${syncing} ${progress.join(" · ")}` : syncing,
    parts: progress,
    abortable: false,
  };
}

export interface SyncRow {
  label: string;
  value: string;
}

/** Splits Anki's progress parts ("Added: 1,100↑ 0↓" / "已新增：1,100↑ 0↓") into label and state rows. */
export function syncRows(parts: string[]): SyncRow[] {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^([^:：]+)[:：]\s*(.+)$/.exec(part);
      return match ? { label: match[1].trim(), value: match[2].trim() } : { label: part, value: "" };
    });
}

export interface SyncToast {
  level: "success" | "warning" | "error";
  title: string;
  description?: string;
}

/** The result toast of a finished sync, or none when it was cancelled. */
export function syncToast(result: SyncResult, lastError: string | null): SyncToast | null {
  switch (result) {
    case "done":
      return { level: "success", title: tr("sync-collection-complete"), description: tr("sync-media-complete") };
    case "media-disabled":
      return { level: "success", title: tr("sync-collection-complete") };
    case "media-aborted":
      return { level: "success", title: tr("sync-collection-complete"), description: tr("sync-media-aborted") };
    case "media-failed":
      return { level: "warning", title: tr("sync-media-failed"), description: lastError ?? undefined };
    case "cancelled":
      return null;
    case "error":
      return { level: "error", title: t("sync.failed"), description: lastError ?? undefined };
  }
}
