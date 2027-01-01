// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

const studyFiles = import.meta.glob<string>(["/src/screens/Study.tsx", "/src/screens/study/**/*.{ts,tsx}", "!/src/screens/study/**/*.test.{ts,tsx}"], {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("nothing lies over the answer band", () => {
  it("never uses undoableToast in Study", () => {
    for (const [path, source] of Object.entries(studyFiles)) {
      expect(source, path).not.toContain("undoableToast");
    }
  });

  it("never calls toast() for Auto Advance or undoable Card actions in useStudyCommands", () => {
    const source = studyFiles["/src/screens/study/useStudyCommands.ts"];
    expect(source).not.toContain("actions-auto-advance-activated");
    expect(source).not.toContain("actions-auto-advance-deactivated");
    expect(source).not.toContain("studying-cards-buried");
    expect(source).not.toContain("studying-card-suspended");
    expect(source).not.toContain("browsing-cards-deleted");
  });

  it("lifts Study notices 8px above the 88px answer band via --toast-bottom", () => {
    expect(studyFiles["/src/screens/Study.tsx"]).toContain("--toast-bottom");
    expect(studyFiles["/src/screens/Study.tsx"]).toContain("96px");
  });
});
