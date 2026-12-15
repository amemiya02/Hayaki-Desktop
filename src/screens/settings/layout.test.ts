// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { fitHeight, initialPane, isSettingsPane, paneAfterKey, PANE_ORDER, SETTINGS_MIN_HEIGHT } from "./layout";

describe("Settings window", () => {
  it("opens at the pane asked for, else the last one, else General", () => {
    expect(initialPane("sync", "backups")).toBe("sync");
    expect(initialPane(null, "backups")).toBe("backups");
    expect(initialPane("nonsense", "profiles")).toBe("profiles");
    expect(initialPane(null, "gone")).toBe("general");
    expect(initialPane(null, null)).toBe("general");
  });

  it("knows its panes", () => {
    expect(PANE_ORDER).toEqual(["general", "study", "editing", "sync", "backups", "profiles", "advanced"]);
    expect(isSettingsPane("advanced")).toBe(true);
    expect(isSettingsPane("settings")).toBe(false);
    expect(isSettingsPane(undefined)).toBe(false);
  });

  it("fits the pane between 360 and 85% of the screen", () => {
    expect(fitHeight(200, 1000)).toBe(SETTINGS_MIN_HEIGHT);
    expect(fitHeight(612.2, 1000)).toBe(613);
    expect(fitHeight(1400, 1000)).toBe(850);
    // A screen too small for the minimum keeps the minimum.
    expect(fitHeight(500, 300)).toBe(SETTINGS_MIN_HEIGHT);
    expect(fitHeight(2400, null)).toBe(2400);
  });

  it("moves between panes with the arrows, wrapping, mirrored right to left", () => {
    expect(paneAfterKey("general", "ArrowRight")).toBe("study");
    expect(paneAfterKey("advanced", "ArrowRight")).toBe("general");
    expect(paneAfterKey("general", "ArrowLeft")).toBe("advanced");
    expect(paneAfterKey("sync", "ArrowLeft", true)).toBe("backups");
    expect(paneAfterKey("sync", "Home")).toBe("general");
    expect(paneAfterKey("sync", "End")).toBe("advanced");
    expect(paneAfterKey("sync", "Escape")).toBeNull();
  });
});
