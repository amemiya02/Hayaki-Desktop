// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { tf } from "@/lib/strings/filtered";

import customStudySource from "./CustomStudyDialog.tsx?raw";
import filteredDeckSource from "./FilteredDeckDialog.tsx?raw";
import { customStudyNoteKey, customStudyPrimaryKey, filteredDeckTitle, STUDY_MODES } from "./model";

describe("Custom Study and Filtered Deck labels and groups (P-06)", () => {
  it("gives Custom Study primary buttons a verb for every mode, never OK", () => {
    expect(customStudyPrimaryKey("new")).toBe("raiseLimit");
    expect(customStudyPrimaryKey("review")).toBe("raiseLimit");
    for (const mode of ["forgot", "ahead", "preview", "cram"] as const) {
      expect(customStudyPrimaryKey(mode)).toBe("start");
    }
    for (const mode of STUDY_MODES) {
      const label = tf(customStudyPrimaryKey(mode));
      expect(label).not.toBe("OK");
      expect(label.length).toBeGreaterThan(0);
      expect(tf(customStudyNoteKey(mode)).length).toBeGreaterThan(0);
    }
    expect(customStudySource).not.toContain("custom-study-ok");
    expect(customStudySource).toContain("SettingsSection");
  });

  it("titles new Filtered Decks as Create Filtered Deck and existing ones as Rebuild", () => {
    expect(filteredDeckTitle(false, "Filtered Deck 1")).toBe("Create Filtered Deck");
    expect(filteredDeckTitle(false, undefined)).toBe("Create Filtered Deck");
    expect(filteredDeckTitle(true, "Weak Kanji")).toBe("Rebuild Weak Kanji");
    expect(filteredDeckSource).not.toContain("actions-options-for");
  });
});
