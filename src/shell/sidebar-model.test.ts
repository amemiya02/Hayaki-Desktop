// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it, vi } from "vitest";

import { rowShown, searchTerm } from "./sidebar-model";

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

describe("the row whose search Browse shows", () => {
  /** Writes a search as the core does (`rslib/src/search/writer.rs`): one quoting for every term. */
  const written: Record<string, string> = {
    '"tag:a:b"': "tag:a\\:b",
    '"note:Basic (and reversed card)"': '"note:Basic (and reversed card)"',
    "deck:A or tag:b": "deck:A OR tag:b",
  };
  const normalize = vi.fn((search: string) => Promise.resolve(written[search] ?? search));
  const many = Array.from({ length: 2000 }, (_, i) => searchTerm("tag", `topic${i}`));

  it("is found without asking the core about the others", async () => {
    normalize.mockClear();
    await expect(rowShown("tag:a\\:b", [], [...many, searchTerm("tag", "a:b")], normalize)).resolves.toBe('"tag:a:b"');
    expect(normalize.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("needs no core call when it is written the same", async () => {
    normalize.mockClear();
    await expect(rowShown("tag:topic7", ["is:due"], many, normalize)).resolves.toBe("tag:topic7");
    expect(normalize).not.toHaveBeenCalled();
  });

  it("may be a saved search in the person's own words", async () => {
    await expect(rowShown("deck:A OR tag:b", ["deck:A or tag:b"], many, normalize)).resolves.toBe("deck:A or tag:b");
  });

  it("is none for another search, or one the core cannot read", async () => {
    await expect(rowShown("tag:other", [], many, normalize)).resolves.toBeNull();
    await expect(rowShown("x", ["(unfinished"], [], () => Promise.reject(new Error("syntax")))).resolves.toBeNull();
  });
});
