import { describe, expect, it } from "vitest";

import { accelerator, actionForKey } from "./keys";

const press = (key: string, code: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) =>
  actionForKey({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("browser shortcuts", () => {
  it("maps Anki's Grade Now, Create Copy and Go keys", () => {
    expect(press("G", "KeyG", { ctrlKey: true, shiftKey: true })).toBe("gradeNow");
    expect(press("e", "KeyE", { ctrlKey: true, altKey: true })).toBe("createCopy");
    expect(press("Home", "Home")).toBe("firstCard");
    expect(press("End", "End")).toBe("lastCard");
  });

  it("zooms with Ctrl and equals, minus, zero, and with Ctrl+Plus", () => {
    expect(press("=", "Equal", { ctrlKey: true })).toBe("zoomIn");
    expect(press("+", "Equal", { ctrlKey: true, shiftKey: true })).toBe("zoomIn");
    expect(press("-", "Minus", { ctrlKey: true })).toBe("zoomOut");
    expect(press("0", "Digit0", { ctrlKey: true })).toBe("zoomReset");
  });

  it("keeps Add Notes and Create Copy apart", () => {
    expect(press("e", "KeyE", { ctrlKey: true })).toBe("addNotes");
  });

  it("toggles the inspector with Option-Command-I, read from the physical key", () => {
    // Option changes the typed character on macOS; the chord reads the key.
    expect(actionForKey({ key: "ˆ", code: "KeyI", ctrlKey: false, metaKey: true, altKey: true, shiftKey: false })).toBe("toggleInspector");
    expect(press("i", "KeyI", { ctrlKey: true, altKey: true })).toBe("toggleInspector");
    expect(press("I", "KeyI", { ctrlKey: true, shiftKey: true })).toBe("cardInfo");
  });
});

describe("native menu accelerators", () => {
  it("writes Anki's chords for the system menu", () => {
    expect(accelerator("changeDeck")).toBe("CmdOrCtrl+D");
    expect(accelerator("removeTags")).toBe("CmdOrCtrl+Alt+Shift+A");
    expect(accelerator("delete")).toBe("CmdOrCtrl+Delete");
    expect(accelerator("flag3")).toBe("CmdOrCtrl+3");
  });

  it("leaves keys without a modifier to the page", () => {
    expect(accelerator("firstCard")).toBeUndefined();
    expect(accelerator("lastCard")).toBeUndefined();
  });
});
