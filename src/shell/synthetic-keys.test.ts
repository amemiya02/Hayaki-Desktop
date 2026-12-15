// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { chordOf } from "@/screens/browse/keys";
import { commandFor } from "@/screens/study/keys";

import { keyForChord } from "./synthetic-keys";

describe("keyForChord", () => {
  it("uses Command for the primary modifier on macOS and Control elsewhere", () => {
    expect(keyForChord("Ctrl+J", true)).toMatchObject({ key: "j", code: "KeyJ", metaKey: true, ctrlKey: false });
    expect(keyForChord("Ctrl+J", false)).toMatchObject({ key: "j", code: "KeyJ", metaKey: false, ctrlKey: true });
  });

  it("spells letters, digits, symbols and named keys", () => {
    expect(keyForChord("Ctrl+Shift+D", true)).toMatchObject({ key: "D", code: "KeyD", shiftKey: true });
    expect(keyForChord("3", true)).toMatchObject({ key: "3", code: "Digit3" });
    expect(keyForChord("@", true)).toMatchObject({ key: "@", code: "" });
    expect(keyForChord(" ", true)).toMatchObject({ key: " ", code: "Space" });
    expect(keyForChord("Escape", true)).toMatchObject({ key: "Escape" });
    expect(keyForChord("Ctrl+Delete", false)).toMatchObject({ key: "Delete", ctrlKey: true });
    expect(keyForChord("Ctrl+Alt+N", true)).toMatchObject({ code: "KeyN", altKey: true, metaKey: true });
  });

  it("reads back as the same Browse chord", () => {
    for (const chord of ["Ctrl+J", "Ctrl+Shift+J", "Ctrl+Shift+I", "Ctrl+K", "Ctrl+Alt+N", "Ctrl+3"]) {
      expect(chordOf(keyForChord(chord, true))).toBe(chord);
      expect(chordOf(keyForChord(chord, false))).toBe(chord);
    }
    expect(chordOf(keyForChord("Ctrl+Delete", true))).toBe("Ctrl+Del");
  });

  it("reaches the Study command the menu item names", () => {
    expect(commandFor(keyForChord(" ", true), "question")).toEqual({ id: "reveal" });
    expect(commandFor(keyForChord("2", true), "answer")).toEqual({ id: "answer", ease: 2 });
    expect(commandFor(keyForChord("@", true), "answer")).toEqual({ id: "suspend", scope: "card" });
    expect(commandFor(keyForChord("Ctrl+4", true), "question")).toEqual({ id: "flag", flag: 4 });
    expect(commandFor(keyForChord("Ctrl+Shift+D", false), "answer")).toEqual({ id: "setDue" });
    expect(commandFor(keyForChord("Ctrl+Delete", true), "answer")).toEqual({ id: "deleteNote" });
    expect(commandFor(keyForChord("Escape", true), "answer")).toEqual({ id: "leave" });
  });
});
