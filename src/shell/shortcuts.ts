// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The keyboard shortcuts sheet's contents: Anki's own keys per screen
 * (`aqt/main.py`, `overview.py`, `reviewer.py`, `forms/browser.ui`), plus the
 * few Hayaki adds. Labels are functions so they read the loaded language.
 */
import { t, tr, trLabel } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/chord";
import { tb } from "@/lib/strings/browse";
import { ts } from "@/lib/strings/shell";
import { SHORTCUTS, type ActionId } from "@/screens/browse/keys";
import { STUDY_KEYS } from "@/screens/study/keys";
import { STUDY_SHEET_ITEMS } from "@/screens/study/shortcut-items";

export interface ShortcutItem {
  label: () => string;
  /** Alternative chords, such as `["Space", "Enter"]`. */
  keys: string[];
}

export interface ShortcutSection {
  id: "everywhere" | "elsewhere" | "decks" | "overview" | "study" | "browse" | "add" | "editor";
  title: () => string;
  items: ShortcutItem[];
}

export { displayChord, displayKeys, isMacPlatform, splitChord, withChord } from "@/lib/chord";

/** The macOS-only chord for full screen, where Control is a real Control key. */
export const MAC_FULLSCREEN_CHORD = "Ctrl+Cmd+F";

/**
 * The app-wide chords, shared by the shortcuts sheet and the command palette
 * so both always show the same keys.
 */
export const GLOBAL_KEYS = {
  decks: ["D"],
  add: ["A"],
  browse: ["B"],
  stats: ["T"],
  study: ["S"],
  sync: ["Y"],
  search: ["Ctrl+F"],
  studyDeck: ["/"],
  palette: ["Ctrl+K"],
  paletteAnywhere: ["Ctrl+Shift+K"],
  sidebar: ["Ctrl+\\"],
  import: ["Ctrl+Shift+I"],
  export: ["Ctrl+E"],
  notetypes: ["Ctrl+Shift+N"],
  switchProfile: ["Ctrl+Shift+P"],
  preferences: ["Ctrl+P", "Ctrl+,"],
  shortcuts: ["?", "F1"],
  undo: ["Ctrl+Z"],
  redo: ["Ctrl+Shift+Z", "Ctrl+Y"],
  fullscreen: ["F11"],
  zoomIn: ["Ctrl+="],
  zoomOut: ["Ctrl+-"],
  zoomReset: ["Ctrl+0"],
  createFiltered: ["F"],
} as const satisfies Record<string, readonly string[]>;

const browseLabels: Partial<Record<ActionId, () => string>> = {
  focusSearch: () => tr("actions-search"),
  preview: () => tr("actions-preview"),
  cardInfo: () => tr("actions-card-info"),
  changeDeck: () => tr("browsing-change-deck"),
  changeNotetype: () => trLabel("browsing-change-note-type2"),
  setDue: () => tr("actions-set-due-date"),
  forget: () => trLabel("qt-accel-forget"),
  reposition: () => tr("actions-reposition"),
  toggleSuspend: () => tr("browsing-toggle-suspend"),
  toggleBury: () => tr("browsing-toggle-bury"),
  toggleMark: () => tr("browsing-toggle-mark"),
  addTags: () => trLabel("browsing-add-tags2"),
  removeTags: () => trLabel("browsing-remove-tags"),
  findReplace: () => tr("browsing-find-and-replace"),
  createFiltered: () => trLabel("qt-misc-create-filtered-deck"),
  exportNotes: () => trLabel("qt-accel-export-notes"),
  delete: () => tr("browsing-delete-notes"),
  toggleMode: () => tr("browsing-toggle-showing-cards-notes"),
  selectAll: () => trLabel("qt-accel-select-all"),
  invert: () => trLabel("qt-accel-invert-selection"),
  next: () => trLabel("qt-accel-next-card"),
  prev: () => trLabel("qt-accel-previous-card"),
  toggleFilters: () => trLabel("qt-accel-toggle-sidebar"),
  toggleInspector: () => tb("showInspector"),
  focusTable: () => tr("browsing-card-list"),
  focusEditor: () => trLabel("qt-accel-note"),
  undo: () => tr("undo-undo"),
  redo: () => tr("undo-redo"),
  gradeNow: () => trLabel("actions-grade-now"),
  createCopy: () => tr("actions-create-copy"),
  firstCard: () => tr("browsing-first-card"),
  lastCard: () => tr("browsing-last-card"),
  zoomIn: () => trLabel("qt-accel-zoom-in"),
  zoomOut: () => trLabel("qt-accel-zoom-out"),
  zoomReset: () => trLabel("qt-accel-reset-zoom"),
};

const browseOrder: ActionId[] = [
  "focusSearch",
  "toggleFilters",
  "toggleInspector",
  "toggleMode",
  "focusTable",
  "focusEditor",
  "next",
  "prev",
  "selectAll",
  "invert",
  "preview",
  "cardInfo",
  "changeDeck",
  "changeNotetype",
  "setDue",
  "forget",
  "reposition",
  "toggleSuspend",
  "toggleBury",
  "toggleMark",
  "addTags",
  "removeTags",
  "findReplace",
  "createFiltered",
  "exportNotes",
  "delete",
  "gradeNow",
  "createCopy",
  "firstCard",
  "lastCard",
  "zoomIn",
  "zoomOut",
  "zoomReset",
  "undo",
  "redo",
];

const zoomItems: ShortcutItem[] = [
  { label: () => trLabel("qt-accel-zoom-in"), keys: [...GLOBAL_KEYS.zoomIn] },
  { label: () => trLabel("qt-accel-zoom-out"), keys: [...GLOBAL_KEYS.zoomOut] },
  { label: () => trLabel("qt-accel-reset-zoom"), keys: [...GLOBAL_KEYS.zoomReset] },
];

const browseItems = (ids: ActionId[]): ShortcutItem[] =>
  ids.filter((id) => SHORTCUTS[id] && browseLabels[id]).map((id) => ({ label: browseLabels[id]!, keys: [SHORTCUTS[id]!] }));

/** Study's commands on the Card and its Note. */
const studyItems: ShortcutItem[] = [
  { label: () => tr("studying-edit"), keys: ["E"] },
  { label: () => tr("actions-card-info"), keys: ["I"] },
  { label: () => tr("actions-replay-audio"), keys: ["R", "F5"] },
  { label: () => tr("studying-mark-note"), keys: ["*"] },
  { label: () => tr("studying-bury-card"), keys: ["-"] },
  { label: () => tr("studying-bury-note"), keys: ["="] },
  { label: () => tr("actions-suspend-card"), keys: ["@"] },
  { label: () => tr("studying-suspend-note"), keys: ["!"] },
  { label: () => tr("studying-delete-note"), keys: ["Ctrl+Delete"] },
];

export const SECTIONS: ShortcutSection[] = [
  {
    id: "everywhere",
    title: () => ts("everywhere"),
    items: [
      { label: () => ts("openPalette"), keys: [...GLOBAL_KEYS.paletteAnywhere] },
      { label: () => tr("qt-misc-sync"), keys: [...GLOBAL_KEYS.sync] },
      { label: () => ts("showShortcuts"), keys: [...GLOBAL_KEYS.shortcuts] },
      { label: () => trLabel("qt-accel-full-screen"), keys: [...GLOBAL_KEYS.fullscreen, MAC_FULLSCREEN_CHORD] },
    ],
  },
  {
    id: "elsewhere",
    title: () => ts("elsewhere"),
    items: [
      { label: () => t("nav.decks"), keys: [...GLOBAL_KEYS.decks] },
      { label: () => tr("actions-add"), keys: [...GLOBAL_KEYS.add] },
      { label: () => t("nav.browse"), keys: [...GLOBAL_KEYS.browse] },
      { label: () => t("nav.stats"), keys: [...GLOBAL_KEYS.stats] },
      { label: () => tr("studying-study-now"), keys: [...GLOBAL_KEYS.study] },
      { label: () => ts("focusSearch"), keys: [...GLOBAL_KEYS.search] },
      { label: () => ts("openPalette"), keys: [...GLOBAL_KEYS.palette] },
      { label: () => trLabel("qt-misc-study-deck"), keys: [...GLOBAL_KEYS.studyDeck] },
      { label: () => ts("hideSidebar"), keys: [...GLOBAL_KEYS.sidebar] },
      { label: () => trLabel("qt-accel-import"), keys: [...GLOBAL_KEYS.import] },
      { label: () => trLabel("qt-accel-export"), keys: [...GLOBAL_KEYS.export] },
      { label: () => tr("qt-misc-manage-note-types"), keys: [...GLOBAL_KEYS.notetypes] },
      { label: () => trLabel("qt-accel-switch-profile"), keys: [...GLOBAL_KEYS.switchProfile] },
      { label: () => trLabel("qt-accel-preferences"), keys: [...GLOBAL_KEYS.preferences] },
      ...zoomItems,
    ],
  },
  {
    id: "decks",
    title: () => t("nav.decks"),
    items: [
      { label: () => tr("studying-study-now"), keys: ["Enter"] },
      { label: () => trLabel("qt-misc-create-filtered-deck"), keys: [...GLOBAL_KEYS.createFiltered] },
      { label: () => tr("undo-undo"), keys: [...GLOBAL_KEYS.undo] },
      { label: () => tr("undo-redo"), keys: [...GLOBAL_KEYS.redo] },
    ],
  },
  {
    id: "overview",
    title: () => ts("deckOverview"),
    items: [
      { label: () => tr("studying-study-now"), keys: ["S"] },
      { label: () => tr("actions-options"), keys: ["O"] },
      { label: () => tr("actions-custom-study"), keys: ["C"] },
      { label: () => tr("actions-rebuild"), keys: ["R"] },
      { label: () => tr("studying-empty"), keys: ["E"] },
      { label: () => ts("browseDeck"), keys: ["B"] },
    ],
  },
  {
    id: "study",
    title: () => t("settings.study"),
    items: [
      { label: () => tr("studying-show-answer"), keys: ["Space", "Enter"] },
      { label: () => tr("studying-again"), keys: ["1"] },
      { label: () => tr("studying-hard"), keys: ["2"] },
      { label: () => tr("studying-good"), keys: ["3", "Space"] },
      { label: () => tr("studying-easy"), keys: ["4"] },
      { label: () => tr("undo-undo"), keys: ["Ctrl+Z", "U"] },
      { label: () => tr("undo-redo"), keys: [...GLOBAL_KEYS.redo] },
      ...studyItems,
      { label: () => tr("studying-flag-card"), keys: ["Ctrl+1"] },
      ...STUDY_SHEET_ITEMS,
      { label: () => ts("openPalette"), keys: [...GLOBAL_KEYS.palette] },
      { label: () => trLabel("qt-misc-study-deck"), keys: [...GLOBAL_KEYS.studyDeck] },
      ...zoomItems,
      { label: () => ts("leaveStudy"), keys: ["Esc"] },
    ],
  },
  {
    id: "browse",
    title: () => t("nav.browse"),
    items: [
      ...browseItems(browseOrder),
      { label: () => ts("hideSidebar"), keys: [...GLOBAL_KEYS.sidebar] },
      // Ctrl+P is Previous Card here.
      { label: () => trLabel("qt-accel-preferences"), keys: ["Ctrl+,"] },
    ],
  },
  {
    id: "add",
    title: () => tr("actions-add"),
    items: [
      { label: () => ts("addNote"), keys: ["Ctrl+Enter"] },
      { label: () => ts("chooseNotetype"), keys: ["Ctrl+N"] },
      { label: () => ts("chooseDeck"), keys: ["Ctrl+D"] },
    ],
  },
  {
    id: "editor",
    title: () => ts("editor"),
    items: [
      { label: () => ts("tagsField"), keys: ["Ctrl+Shift+T"] },
      { label: () => ts("nextField"), keys: ["Tab"] },
      { label: () => tr("editing-bold-text"), keys: ["Ctrl+B"] },
      { label: () => tr("editing-italic-text"), keys: ["Ctrl+I"] },
      { label: () => tr("editing-underline-text"), keys: ["Ctrl+U"] },
      { label: () => tr("editing-cloze-deletion"), keys: ["Ctrl+Shift+C"] },
      { label: () => tr("editing-attach-picturesaudiovideo"), keys: ["F3"] },
    ],
  },
];

export interface ResolvedSection {
  id: ShortcutSection["id"];
  title: string;
  items: { label: string; keys: string[] }[];
}

/** Resolves the labels and keeps the items (and sections) that match the query. */
export function filterSections(sections: ResolvedSection[], query: string): ResolvedSection[] {
  const q = query.trim().toLowerCase();
  if (!q) return sections;
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) => item.label.toLowerCase().includes(q) || item.keys.some((k) => k.toLowerCase() === q),
      ),
    }))
    .filter((section) => section.items.length > 0);
}

export function resolveSections(sections: ShortcutSection[] = SECTIONS, mac: boolean = isMacPlatform()): ResolvedSection[] {
  return sections.map((s) => ({
    id: s.id,
    title: s.title(),
    items: s.items.map((i) => ({ label: i.label(), keys: mac ? i.keys : i.keys.filter((k) => k !== MAC_FULLSCREEN_CHORD) })),
  }));
}

/** Which section the current screen's shortcuts live in, so it leads the sheet. */
function leadSection(route: string): ShortcutSection["id"] {
  switch (route) {
    case "study":
      return "study";
    case "browse":
      return "browse";
    case "deck":
      return "overview";
    case "add":
      return "add";
    default:
      return "decks";
  }
}

/**
 * What the sheet lists on a screen: the keys that work everywhere, then the
 * screen's own, then the other screens'. Study and Browse refuse most of the
 * app's keys. Browse also has its own use for many of the others, so there only
 * what works is left.
 */
export function sheetSections(route: string, mac: boolean = isMacPlatform()): ResolvedSection[] {
  const lead = ["everywhere", "elsewhere", leadSection(route)];
  const place = (s: ResolvedSection) => (lead.includes(s.id) ? lead.indexOf(s.id) : lead.length);
  return resolveSections(SECTIONS, mac)
    .filter((s) => (route === "browse" ? ["everywhere", "browse", "editor"].includes(s.id) : route !== "study" || s.id !== "elsewhere"))
    .sort((a, b) => place(a) - place(b));
}

/* ------------------------------ For the command palette ------------------------------ */

/** Browse's commands on the selected Cards, then those on the list. */
const browseCards: ActionId[] = [
  "toggleSuspend",
  "setDue",
  "changeDeck",
  "addTags",
  "removeTags",
  "toggleMark",
  "toggleBury",
  "forget",
  "reposition",
  "gradeNow",
  "changeNotetype",
  "createCopy",
  "preview",
  "cardInfo",
  "exportNotes",
  "delete",
];
const browseList: ActionId[] = ["findReplace", "createFiltered", "selectAll", "invert", "toggleMode", "toggleFilters", "toggleInspector"];

/** The current screen's own commands, each run by its first chord. `onCard`: whether there is a Card to run them on. */
export function screenCommands(route: string, onCard: boolean): ShortcutItem[] {
  if (route === "browse") return browseItems([...(onCard ? browseCards : []), ...browseList]);
  // Not the More menu, whose commands these are.
  if (route === "study" && onCard) return [...studyItems, ...STUDY_SHEET_ITEMS.filter((i) => i.keys[0] !== STUDY_KEYS.menu)];
  return [];
}

const chordsOf = (...commands: (keyof typeof GLOBAL_KEYS)[]): string[] => commands.flatMap((c) => [...GLOBAL_KEYS[c]]);

/** The app-wide chords that Study and Browse leave to the app. The rest they refuse, or use for something of their own. */
const LEFT_TO_APP: Partial<Record<string, readonly string[]>> = {
  study: chordsOf("sync", "shortcuts", "fullscreen", "undo", "redo", "studyDeck", "zoomIn", "zoomOut", "zoomReset"),
  browse: [...chordsOf("sync", "shortcuts", "fullscreen", "undo", "sidebar"), "Ctrl+Shift+Z", "Ctrl+,"],
};

/** Of an app-wide command's chords, those that run it on this screen. */
export function chordsOn(route: string, chords: readonly string[]): readonly string[] {
  const left = LEFT_TO_APP[route];
  return left ? chords.filter((chord) => left.includes(chord)) : chords;
}
