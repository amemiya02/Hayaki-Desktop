// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { DECK_OPTIONS, PANE_LABELS, rank, search, SETTINGS, type Findable, type Group } from "./palette";
import { chordsOn, GLOBAL_KEYS, screenCommands, sheetSections } from "./shortcuts";

describe("what a query finds in the command palette", () => {
  it("ranks the start of a name first, then the start of a word, then the inside of one", () => {
    const names = ["Learn ahead limit"];
    expect(rank("Learn ah", names)).toBe(3);
    expect(rank("ahead", names)).toBe(2);
    expect(rank("head", names)).toBe(1);
    expect(rank("backup", names)).toBe(0);
  });

  it("wants every typed word, in any order", () => {
    expect(rank("ahead learn", ["Learn ahead limit"])).toBe(2);
    expect(rank("limit head", ["Learn ahead limit"])).toBe(1);
    expect(rank("learn retention", ["Learn ahead limit"])).toBe(0);
  });

  it("finds nothing by scattered letters", () => {
    expect(rank("th", ["Switch Profile"])).toBe(0);
    expect(rank("lal", ["Learn ahead limit"])).toBe(0);
    expect(rank("学限", ["学习提前量上限", "Learn ahead limit"])).toBe(0);
  });

  it("finds a Chinese or Japanese name by its own words and by the English ones", () => {
    const zh = ["提前学习的时限", "Learn ahead limit"];
    expect([rank("提前", zh), rank("学习", zh), rank("learn ahead", zh), rank("学习 ahead", zh)]).toEqual([3, 1, 3, 1]);
    const ja = ["目標保持率", "Desired retention"];
    expect([rank("目標", ja), rank("保持率", ja), rank("retention", ja), rank("保持率 目標", ja)]).toEqual([3, 1, 2, 1]);
    // Half-width katakana, full-width Latin.
    expect(rank("ﾃﾞｯｷ", ["デッキオプション"])).toBe(3);
    expect(rank("ｂａｃｋｕｐ", ["Create Backup Now"])).toBe(2);
  });

  it("reads a Deck's path as words", () => {
    expect(rank("jlpt 日本語", ["日本語::JLPT N2 単語"])).toBe(2);
    expect(rank("日本語::jlpt", ["日本語::JLPT N2 単語"])).toBe(3);
    expect(rank("日本語 › jlpt", ["日本語::JLPT N2 単語"])).toBe(3);
  });

  it("counts a keyword only when it is typed whole", () => {
    expect(rank("study", ["日本語"], ["study"])).toBe(2);
    expect(rank("study 日本", ["日本語"], ["study"])).toBe(2);
    expect(rank("stu", ["日本語"], ["study"])).toBe(0);
    expect(rank("th", ["Sakura"], ["theme"])).toBe(0);
  });
});

describe("the groups a query leaves", () => {
  const entry = (label: string, more: Partial<Findable> = {}): Findable => ({ label: () => label, ...more });
  const groups: Group<Findable>[] = [
    { id: "tools", heading: "Tools", entries: [entry("Revert to Backup"), entry("Backup Now"), entry("Check Media")] },
    { id: "settings", heading: "Settings", entries: [entry("Daily backups"), entry("Learning steps", { only: "searching" })] },
    { id: "decks", heading: "Study", entries: [entry("Steps to backup", { names: ["Medicine"], keywords: ["study"] }), entry("Study Medicine", { only: "browsing" })] },
  ];
  const shown = (query: string) => search(groups, query).map((g) => [g.id, ...g.entries.map((e) => e.label())]);

  it("are all of them while nothing is typed, but for what only typing brings out", () => {
    for (const nothing of ["", "  "]) {
      expect(shown(nothing)).toEqual([
        ["tools", "Revert to Backup", "Backup Now", "Check Media"],
        ["settings", "Daily backups"],
        ["decks", "Steps to backup", "Study Medicine"],
      ]);
    }
  });

  it("come best first, and equals keep their places", () => {
    expect(shown("backup")).toEqual([
      ["tools", "Backup Now", "Revert to Backup"],
      ["settings", "Daily backups"],
    ]);
    expect(shown("learn")).toEqual([["settings", "Learning steps"]]);
    expect(shown("daily")).toEqual([["settings", "Daily backups"]]);
    expect(shown("study")).toEqual([["decks", "Steps to backup"]]);
    expect(shown("zxqv")).toEqual([]);
  });

  it("stop at the best so many where a group has a limit, and say that there are more", () => {
    const chapters = Array.from({ length: 9 }, (_, i) => entry(`Chapter ${i + 1}`));
    const [decks] = search([{ id: "decks", heading: "Study", entries: [...chapters, entry("Best chapter")], most: 3 }], "chapter");
    expect(decks.entries.map((e) => e.label())).toEqual(["Chapter 1", "Chapter 2", "Chapter 3"]);
    expect(decks.cut).toBe(true);
    const few = (most: number, query: string) => search([{ id: "decks", heading: "Study", entries: chapters, most }], query).map((g) => [g.entries.length, g.cut]);
    expect(few(3, "")).toEqual([[3, true]]);
    expect(few(3, "9")).toEqual([[1, false]]);
    expect(few(9, "")).toEqual([[9, false]]);
    expect(search(groups, "").some((g) => g.cut), "a group without a limit is whole").toBe(false);
  });
});

describe("the settings in the palette", () => {
  const sources = import.meta.glob<string>("/src/**/*.tsx", { query: "?raw", import: "default", eager: true });
  const preferences = sources["/src/screens/preferences/index.tsx"];
  const section = (name: string) => preferences.slice(preferences.indexOf(`export function ${name}`)).split("\nexport function ").slice(0, 2).join("");
  /** The rows of each pane. */
  const panes: Record<keyof typeof PANE_LABELS, string> = {
    general: sources["/src/screens/settings/GeneralPane.tsx"] + sources["/src/shell/WindowSettings.tsx"],
    study: section("StudyPreferencesSections") + sources["/src/screens/preferences/RwkvSection.tsx"],
    editing: section("EditingPreferencesSections"),
    sync: sources["/src/screens/settings/SyncPane.tsx"],
    backups: section("BackupPreferencesSection"),
    profiles: sources["/src/screens/settings/ProfilesPane.tsx"],
    advanced: sources["/src/screens/preferences/AnkiConnectSection.tsx"],
  };
  /** The key of the string a label function reads. */
  const key = (label: () => string) => /\("([^"]+)"\)/.exec(label.toString())?.[1] ?? "none";

  it("go by the words of their rows, in the pane that has them", () => {
    for (const { pane, label } of SETTINGS) expect(panes[pane].includes(`("${key(label)}")`), `${pane}: ${key(label)}`).toBe(true);
    const options = Object.entries(sources).filter(([path]) => path.startsWith("/src/screens/deck-options/")).map(([, text]) => text).join("");
    for (const label of DECK_OPTIONS) expect(options.includes(`"${label()}"`), label()).toBe(true);
  });

  it("leave out of Deck Options only the rows that FSRS replaces", () => {
    const page = sources["/src/screens/deck-options/sections.tsx"] + sources["/src/screens/deck-options/FsrsSection.tsx"];
    const rows = new Set([...page.matchAll(/ label=\{tr\("([^"]+)"\)\}/g)].map(([, row]) => row));
    const found = DECK_OPTIONS.map((label) => label());
    expect([...rows].filter((row) => !found.includes(row))).toEqual(["scheduling-graduating-interval", "scheduling-easy-interval", "scheduling-minimum-interval"]);
    expect(found).toEqual(expect.arrayContaining(["deck-config-easy-days-title", "deck-config-weights", "deck-config-custom-scheduling"]));
  });

  it("name each pane as its tab does", () => {
    const tabs = sources["/src/screens/settings/panes.tsx"];
    for (const [pane, label] of Object.entries(PANE_LABELS)) expect(tabs).toMatch(new RegExp(`id: "${pane}",.*\\("${key(label)}"\\)`));
  });
});

it("keeps the focus in the palette's field through a click, as an entry may only type into it", () => {
  const source = import.meta.glob<string>("./CommandPalette.tsx", { query: "?raw", import: "default", eager: true })["./CommandPalette.tsx"];
  // cmdk's list and frame would take it.
  expect(source).toMatch(/<Command [^>]*onMouseDown=/);
});

describe("the current screen in the palette", () => {
  it("offers Browse's and Study's commands by a chord each, and none where there is no Card", () => {
    const chords = (route: string, onCard: boolean) => screenCommands(route, onCard).map((i) => i.keys[0]);
    expect(chords("browse", true).slice(0, 3)).toEqual(["Ctrl+J", "Ctrl+Shift+D", "Ctrl+D"]);
    expect(chords("browse", false)).not.toContain("Ctrl+J");
    expect(chords("browse", false)).toContain("Ctrl+Alt+F");
    expect(chords("study", true)).toContain("@");
    for (const route of ["browse", "study"]) {
      expect(new Set(chords(route, true)).size).toBe(chords(route, true).length);
      const listed = sheetSections(route, false).flatMap((s) => s.items).map((i) => i.keys[0]);
      expect(listed).toEqual(expect.arrayContaining(chords(route, true)));
    }
    expect(chords("study", false)).toEqual([]);
    expect(chords("decks", true)).toEqual([]);
  });

  it("shows beside an app-wide command only a chord that runs it there, as the sheet does", () => {
    const all = Object.values(GLOBAL_KEYS).flat();
    expect(chordsOn("decks", all)).toEqual(all);
    for (const route of ["browse", "study"]) {
      const listed = sheetSections(route, false).filter((s) => s.id === "everywhere" || s.id === route).flatMap((s) => s.items).flatMap((i) => i.keys);
      expect(listed).toEqual(expect.arrayContaining([...chordsOn(route, all)]));
    }
    // In Browse these are Card Info, Previous Card and Browse's own zoom.
    for (const own of ["Ctrl+Shift+I", "Ctrl+P", "Ctrl+="]) expect(chordsOn("browse", [own])).toEqual([]);
    expect(chordsOn("browse", GLOBAL_KEYS.preferences)).toEqual(["Ctrl+,"]);
  });
});
