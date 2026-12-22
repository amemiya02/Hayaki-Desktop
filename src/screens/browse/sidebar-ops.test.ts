import { describe, expect, it } from "vitest";

import { cleanName, renameSaved } from "./sidebar-ops";

describe("names", () => {
  it("drops quotes and surrounding space", () => {
    expect(cleanName(' "Hard" words ')).toBe("Hard words");
  });
});

describe("renameSaved", () => {
  const saved = { one: "tag:a", two: "tag:b" };
  it("moves the search to its new name", () => {
    expect(renameSaved(saved, "one", "uno")).toEqual({ saved: { two: "tag:b", uno: "tag:a" }, overwrites: null });
  });
  it("reports the name it would overwrite", () => {
    const change = renameSaved(saved, "one", "two");
    expect(change.overwrites).toBe("two");
    expect(change.saved).toEqual({ two: "tag:a" });
  });
  it("leaves an unchanged or unknown name alone", () => {
    expect(renameSaved(saved, "one", "one").saved).toBe(saved);
    expect(renameSaved(saved, "nope", "x").saved).toBe(saved);
  });
});
