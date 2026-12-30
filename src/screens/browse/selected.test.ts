// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it, vi } from "vitest";

const getNote = vi.fn();
vi.mock("@/lib/anki/generated/core", () => ({ getNote: (request: unknown) => getNote(request) }));

import { MOST_READ, readTags, selectionLine } from "./selected";

it("names what a dialog acts on", () => {
  expect(selectionLine("cards", 1, "cards", 1)).toBe("1 Card selected");
  expect(selectionLine("cards", 3248, "cards", 3248)).toBe("3,248 Cards selected");
  expect(selectionLine("notes", 1, "notes", 1)).toBe("1 Note selected");
  expect(selectionLine("notes", 24, "notes", 24)).toBe("24 Notes selected");
});

it("names both kinds when the rows are not what it acts on, and not as many", () => {
  expect(selectionLine("notes", 18, "cards", 24)).toBe("24 Cards from 18 Notes");
  expect(selectionLine("notes", 1, "cards", 2)).toBe("2 Cards from 1 Note");
  expect(selectionLine("cards", 24, "notes", 18)).toBe("24 Cards from 18 Notes");
  expect(selectionLine("notes", 1, "cards", 1), "one Card is its one Note").toBe("1 Note selected");
});

it("reads the selected Notes' tags a hundred at a time, until its dialog closes", async () => {
  getNote.mockImplementation(async ({ nid }: { nid: bigint }) => ({ tags: ["Verb", `n${nid}`] }));
  const noteIds = Array.from({ length: 250 }, (_, i) => BigInt(i));
  const tags = new Set<string>();
  await readTags(noteIds, tags, () => false);
  expect(tags.size).toBe(251);
  expect(tags, "in lower case, as tags compare").toContain("verb");

  getNote.mockClear();
  await readTags(noteIds, new Set(), () => getNote.mock.calls.length >= 100);
  expect(getNote).toHaveBeenCalledTimes(100);
});

it("reads no Note of a selection that would take seconds", async () => {
  getNote.mockClear();
  const noteIds = Array.from({ length: MOST_READ + 1 }, (_, i) => BigInt(i));
  await readTags(noteIds, new Set(), () => false);
  expect(getNote).not.toHaveBeenCalled();
  await readTags(noteIds.slice(1), new Set(), () => false);
  expect(getNote).toHaveBeenCalledTimes(MOST_READ);
});
