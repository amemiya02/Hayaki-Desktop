import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNav, type Route } from "@/lib/nav";
import { useApp } from "@/lib/session-store";
import { SHORTCUTS } from "@/screens/browse/keys";

import { usePalette } from "./palette";
import { chordAction, chordAppliesOnRoute, togglesPalette, type KeyLike, type PaletteChordContext } from "./window-keys";
import { handleWindowChord } from "./WindowHost";

const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("window chords", () => {
  it("toggles full screen with F11 and Ctrl+Cmd+F, leaving Ctrl+F to search", () => {
    expect(chordAction(key("F11"))).toBe("fullscreen");
    expect(chordAction(key("f", { ctrlKey: true, metaKey: true }))).toBe("fullscreen");
    expect(chordAction(key("f", { ctrlKey: true }))).toBeNull();
  });

  it("zooms with Ctrl or Cmd and = + - 0", () => {
    expect(chordAction(key("=", { ctrlKey: true }))).toBe("zoomIn");
    expect(chordAction(key("+", { metaKey: true, shiftKey: true }))).toBe("zoomIn");
    expect(chordAction(key("-", { ctrlKey: true }))).toBe("zoomOut");
    expect(chordAction(key("0", { metaKey: true }))).toBe("zoomReset");
    expect(chordAction(key("-"))).toBeNull();
  });

  it("undoes with Ctrl+Z and redoes with Ctrl+Shift+Z or Ctrl+Y", () => {
    expect(chordAction(key("z", { ctrlKey: true }))).toBe("undo");
    expect(chordAction(key("Z", { ctrlKey: true, shiftKey: true }))).toBe("redo");
    expect(chordAction(key("y", { metaKey: true }))).toBe("redo");
    expect(chordAction(key("y"))).toBeNull();
  });

  it("opens Study Deck on a bare slash only", () => {
    expect(chordAction(key("/"))).toBe("studyDeck");
    expect(chordAction(key("/", { ctrlKey: true }))).toBeNull();
    expect(chordAction(key("?", { shiftKey: true }))).toBeNull();
  });
});

describe("the command palette's chords", () => {
  const plain = [key("k", { metaKey: true }), key("k", { ctrlKey: true })];
  const shifted = [key("K", { metaKey: true, shiftKey: true }), key("K", { ctrlKey: true, shiftKey: true })];
  const routes: Route["name"][] = [
    "decks", "deck", "deck-options", "study", "browse", "stats", "add", "settings", "notetypes", "notetype", "change-notetype",
    "import-csv", "plugins", "plugin", "image-occlusion",
  ];
  const on = (route: string, more: Partial<PaletteChordContext> = {}): PaletteChordContext => ({ route, typing: false, paletteOpen: false, dialogOpen: false, ...more });

  it("open it on every screen with Shift, and without Shift everywhere but in Browse, where that is Mark", () => {
    for (const route of routes) {
      for (const chord of shifted) expect(togglesPalette(chord, on(route)), route).toBe(true);
      for (const chord of plain) expect(togglesPalette(chord, on(route)), route).toBe(route !== "browse");
    }
    expect(SHORTCUTS.toggleMark).toBe("Ctrl+K");
    expect(Object.values(SHORTCUTS)).not.toContain("Ctrl+Shift+K");
  });

  it("open it from a text field in Browse, where Mark does not listen", () => {
    for (const chord of [...plain, ...shifted]) expect(togglesPalette(chord, on("browse", { typing: true }))).toBe(true);
  });

  it("close it again, both of them and on every screen", () => {
    for (const route of routes) {
      for (const chord of [...plain, ...shifted]) expect(togglesPalette(chord, on(route, { typing: true, paletteOpen: true, dialogOpen: true })), route).toBe(true);
    }
  });

  it("do not open it over another dialog, such as an import in progress", () => {
    for (const route of routes) {
      for (const chord of [...plain, ...shifted]) expect(togglesPalette(chord, on(route, { dialogOpen: true })), route).toBe(false);
    }
  });

  it("are no other keys", () => {
    const others = [key("k"), key("K", { shiftKey: true }), key("k", { ctrlKey: true, altKey: true }), key("p", { ctrlKey: true, shiftKey: true }), key("k", { ctrlKey: true, isComposing: true })];
    for (const other of others) expect(togglesPalette(other, on("decks")), JSON.stringify(other)).toBe(false);
  });
});

describe("a chord the Card page forwards", () => {
  let dialogs: string[] = [];
  beforeEach(() => {
    dialogs = [];
    vi.stubGlobal("document", { querySelector: (selector: string) => (dialogs.includes(selector) ? {} : null) });
    useNav.setState({ route: { name: "study", deckId: 1n } });
    useApp.setState({ status: "ready" });
    usePalette.setState({ open: false });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens the command palette, with Shift or without", () => {
    for (const chord of [key("k", { metaKey: true }), key("K", { metaKey: true, shiftKey: true })]) {
      usePalette.setState({ open: false });
      expect(handleWindowChord(chord)).toBe(true);
      expect(usePalette.getState().open).toBe(true);
    }
  });

  it("opens nothing over a dialog, nor before a collection is open", () => {
    dialogs = ["[role=dialog]"];
    expect(handleWindowChord(key("k", { metaKey: true }))).toBe(false);
    dialogs = [];
    useApp.setState({ status: "choose-profile" });
    expect(handleWindowChord(key("K", { metaKey: true, shiftKey: true }))).toBe(false);
    expect(usePalette.getState().open).toBe(false);
  });
});

describe("undo and redo routes", () => {
  it("apply on decks, deck overview and stats only", () => {
    for (const route of ["decks", "deck", "stats"]) {
      expect(chordAppliesOnRoute("undo", route)).toBe(true);
      expect(chordAppliesOnRoute("redo", route)).toBe(true);
    }
    for (const route of ["image-occlusion", "deck-options", "notetype", "notetypes", "change-notetype", "import-csv", "settings", "browse", "add"]) {
      expect(chordAppliesOnRoute("undo", route)).toBe(false);
      expect(chordAppliesOnRoute("redo", route)).toBe(false);
    }
  });

  it("leaves Study's undo to Study but redoes there", () => {
    expect(chordAppliesOnRoute("undo", "study")).toBe(false);
    expect(chordAppliesOnRoute("redo", "study")).toBe(true);
  });
});
