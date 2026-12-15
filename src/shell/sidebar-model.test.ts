// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { searchTerm } from "./sidebar-model";

describe("searchTerm", () => {
  it("leaves a plain name bare", () => {
    expect(searchTerm("tag", "verbs")).toBe("tag:verbs");
    expect(searchTerm("note", "Basic")).toBe("note:Basic");
  });

  it("quotes names with spaces, parentheses, colons or stars", () => {
    expect(searchTerm("note", "Basic (and reversed card)")).toBe('"note:Basic (and reversed card)"');
    expect(searchTerm("tag", "a:b")).toBe('"tag:a:b"');
    expect(searchTerm("tag", "x*")).toBe('"tag:x*"');
  });

  it("escapes quotes and backslashes inside", () => {
    expect(searchTerm("note", 'Say "hi"')).toBe('"note:Say \\"hi\\""');
    expect(searchTerm("tag", "a\\b")).toBe("tag:a\\\\b");
  });
});
