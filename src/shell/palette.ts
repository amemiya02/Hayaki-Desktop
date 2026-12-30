// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** What the command palette finds, and in what order. `CommandPalette` draws it and runs it. */
import { create } from "zustand";

import { inEnglish, plainText, t, tr } from "@/lib/i18n";
import { tac } from "@/lib/strings/ankiconnect";
import { tp } from "@/lib/strings/preferences";
import { trw } from "@/lib/strings/rwkv";
import { ts } from "@/lib/strings/shell";

import type { SettingsPane } from "./window-bridge";

/** Whether the command palette is open: its chord also comes from the Card page, which only `WindowHost` hears. */
export const usePalette = create<{ open: boolean; toggle(): void; hide(): void }>((set) => ({
  open: false,
  toggle: () => set((s) => ({ open: !s.open })),
  hide: () => set({ open: false }),
}));

/* ------------------------------ Settings ------------------------------ */

/** The Settings panes by the names on their tabs (`screens/settings/panes.tsx`). */
export const PANE_LABELS: Record<SettingsPane, () => string> = {
  general: () => tr("preferences-general"),
  study: () => t("settings.study"),
  editing: () => tr("preferences-editing"),
  sync: () => tr("qt-misc-sync"),
  backups: () => tr("preferences-backups"),
  profiles: () => t("settings.profiles"),
  advanced: () => tp("advanced"),
};

/** Anki ends some labels in a colon, which a row does not show. */
const withoutColon = (label: string) => label.replace(/\s*[:：]\s*$/, "");

/** Every setting by the label of its row, in the panes' order; `section` is over the ones whose own label does not say what they are of. */
export const SETTINGS: { pane: SettingsPane; label: () => string; section?: () => string }[] = [
  { pane: "general", label: () => tr("preferences-language") },
  { pane: "general", label: () => t("settings.mode") },
  { pane: "general", label: () => t("settings.theme") },
  { pane: "general", label: () => ts("zoom") },
  { pane: "general", label: () => t("settings.updates") },
  { pane: "general", label: () => t("settings.updatesAuto") },
  { pane: "general", label: () => t("settings.dataFolder") },
  { pane: "study", label: () => tr("preferences-next-day-starts-at") },
  { pane: "study", label: () => tr("preferences-learn-ahead-limit") },
  { pane: "study", label: () => tr("preferences-timebox-time-limit") },
  { pane: "study", label: () => tr("preferences-show-play-buttons-on-cards-with") },
  { pane: "study", label: () => tr("preferences-interrupt-current-audio-when-answering") },
  { pane: "study", label: () => tr("preferences-show-remaining-card-count") },
  { pane: "study", label: () => tr("preferences-show-next-review-time-above-answer") },
  { pane: "study", label: () => tr("preferences-generate-latex-images-automatically") },
  { pane: "study", label: () => trw("enable") },
  { pane: "editing", label: () => tr("preferences-default-deck") },
  { pane: "editing", label: () => tr("preferences-paste-clipboard-images-as-png") },
  { pane: "editing", label: () => tr("preferences-paste-without-shift-key-strips-formatting") },
  { pane: "editing", label: () => tr("preferences-default-search-text") },
  { pane: "editing", label: () => tr("preferences-ignore-accents-in-search") },
  { pane: "sync", label: () => tr("preferences-account") },
  { pane: "sync", label: () => tr("preferences-automatically-sync-on-profile-openclose") },
  { pane: "sync", label: () => tr("preferences-synchronize-audio-and-images-too") },
  { pane: "backups", label: () => withoutColon(tr("preferences-minutes-between-backups")) },
  { pane: "backups", label: () => withoutColon(tr("preferences-daily-backups")) },
  { pane: "backups", label: () => withoutColon(tr("preferences-weekly-backups")) },
  { pane: "backups", label: () => withoutColon(tr("preferences-monthly-backups")) },
  { pane: "profiles", label: () => t("settings.profiles") },
  { pane: "advanced", label: () => tac("enable"), section: () => tac("title") },
  { pane: "advanced", label: () => tac("port"), section: () => tac("title") },
  { pane: "advanced", label: () => tac("origins"), section: () => tac("title") },
  { pane: "advanced", label: () => tac("apiKey"), section: () => tac("title") },
];

/** The rows of Deck Options by their labels, FSRS's own too while it is off. Only those that it replaces are left out. */
export const DECK_OPTIONS: readonly (() => string)[] = [
  () => "FSRS",
  ...[
    "scheduling-new-cardsday",
    "scheduling-maximum-reviewsday",
    "deck-config-new-cards-ignore-review-limit",
    "deck-config-apply-all-parent-limits",
    "deck-config-learning-steps",
    "deck-config-new-insertion-order",
    "deck-config-relearning-steps",
    "scheduling-leech-threshold",
    "scheduling-leech-action",
    "deck-config-new-gather-priority",
    "deck-config-new-card-sort-order",
    "deck-config-new-review-priority",
    "deck-config-interday-step-priority",
    "deck-config-review-sort-order",
    "deck-config-desired-retention",
    "deck-config-weights",
    "deck-config-reschedule-cards-on-change",
    "deck-config-health-check",
    "deck-config-bury-new-siblings",
    "deck-config-bury-review-siblings",
    "deck-config-bury-interday-learning-siblings",
    "deck-config-disable-autoplay",
    "deck-config-skip-question-when-replaying",
    "deck-config-maximum-answer-secs",
    "scheduling-show-answer-timer",
    "deck-config-stop-timer-on-answer",
    "deck-config-seconds-to-show-question",
    "deck-config-seconds-to-show-answer",
    "deck-config-wait-for-audio",
    "deck-config-question-action",
    "deck-config-answer-action",
    "deck-config-easy-days-title",
    "scheduling-maximum-interval",
    "deck-config-historical-retention",
    "deck-config-ignore-before",
    "deck-config-custom-scheduling",
  ].map((key) => () => tr(key)),
];

/* ------------------------------ Search ------------------------------ */

/** Text as it is compared: without case, character width or Deck separators. */
function fold(text: string): string {
  return plainText(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s:›]+/gu, " ")
    .trim();
}

/** How well a word is found in a name: 2 at the start of one of its words, 1 inside one, 0 nowhere. */
function found(name: string, word: string): number {
  let best = 0;
  for (let at = name.indexOf(word); at !== -1; at = name.indexOf(word, at + 1)) {
    if (!/[\p{L}\p{N}\p{M}]$/u.test(name.slice(0, at))) return 2;
    best = 1;
  }
  return best;
}

/**
 * How well a query finds an entry: 3 when one of its names starts with it, else
 * by the typed word that is found worst, in whatever order they are typed. 0
 * when a word is nowhere. A keyword counts only when it is typed whole.
 */
export function rank(query: string, names: readonly string[], keywords: readonly string[] = []): number {
  const typed = fold(query);
  const own = names.map(fold);
  if (own.some((name) => name.startsWith(typed))) return 3;
  const whole = keywords.map(fold);
  return Math.min(...typed.split(" ").map((word) => (whole.includes(word) ? 2 : Math.max(...own.map((name) => found(name, word))))));
}

export interface Findable {
  label: () => string;
  /** What it is found by instead of its label, which is also found by what it says in English. */
  names?: readonly string[];
  /** Words that find it only when typed whole. */
  keywords?: readonly string[];
  /** Shown only while nothing is typed, or only once something is. */
  only?: "browsing" | "searching";
}

export interface Group<E extends Findable> {
  id: string;
  heading: string;
  entries: E[];
  /** Leaves no more than so many entries, for a group that may have thousands. */
  most?: number;
}

/**
 * The groups and entries a query leaves, the best first; equals keep their places. Without a query, all as they are.
 * `cut` says that a group had more than its `most`.
 */
export function search<E extends Findable>(groups: Group<E>[], query: string): (Group<E> & { cut: boolean })[] {
  const typed = query.trim() !== "";
  const best = (group: { scored: { score: number }[] }) => Math.max(...group.scored.map((s) => s.score));
  return groups
    .map((group) => ({
      group,
      scored: group.entries
        .filter((e) => e.only !== (typed ? "browsing" : "searching"))
        .map((entry) => ({ entry, score: typed ? rank(query, entry.names ?? [entry.label(), inEnglish(entry.label)], entry.keywords) : 1 }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score),
    }))
    .filter(({ scored }) => scored.length > 0)
    .sort((a, b) => best(b) - best(a))
    .map(({ group, scored }) => {
      const entries = scored.slice(0, group.most).map(({ entry }) => entry);
      return { ...group, entries, cut: entries.length < scored.length };
    });
}
