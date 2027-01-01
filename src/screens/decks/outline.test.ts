// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";

import { DeckTreeNodeSchema, type DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";

import { dayBarName, typeaheadMatch, visibleRows } from "./outline";

function node(id: number, name: string, children: DeckTreeNode[] = [], collapsed = false): DeckTreeNode {
  return create(DeckTreeNodeSchema, { deckId: BigInt(id), name, children, collapsed });
}

const tree = node(0, "", [
  node(1, "Japanese", [node(2, "Japanese::Kanji"), node(3, "Japanese::Kana")]),
  node(4, "Biology", [node(5, "Biology::Cells")], true),
  node(6, "Juggling"),
]);

describe("visibleRows", () => {
  it("lists Decks in order with their depth and parent, skipping collapsed children", () => {
    expect(visibleRows(tree).map((r) => [Number(r.node.deckId), r.depth, r.parent === null ? null : Number(r.parent)])).toEqual([
      [1, 0, null],
      [2, 1, 1],
      [3, 1, 1],
      [4, 0, null],
      [6, 0, null],
    ]);
  });

  it("has no rows without a tree", () => {
    expect(visibleRows(undefined)).toEqual([]);
  });
});

describe("typeaheadMatch", () => {
  const rows = visibleRows(tree);
  const id = (row: ReturnType<typeof typeaheadMatch>) => (row ? Number(row.node.deckId) : null);

  it("moves past the selection for a single letter, so repeating it cycles", () => {
    expect(id(typeaheadMatch(rows, 0, "j"))).toBe(6);
    expect(id(typeaheadMatch(rows, 4, "j"))).toBe(1);
  });

  it("may stay on the selection for a longer prefix", () => {
    expect(id(typeaheadMatch(rows, 0, "ja"))).toBe(1);
    expect(id(typeaheadMatch(rows, 0, "ka"))).toBe(2);
  });

  it("matches the last part of a Deck's name, ignoring case", () => {
    expect(id(typeaheadMatch(rows, 0, "KANA"))).toBe(3);
  });

  it("finds nothing for a prefix no row has", () => {
    expect(typeaheadMatch(rows, 0, "zz")).toBeUndefined();
  });

  it("starts at the top when nothing is selected", () => {
    expect(id(typeaheadMatch(rows, -1, "b"))).toBe(4);
  });
});

describe("dayBarName", () => {
  it("names studied, new, learning and due counts for the day bar", () => {
    expect(dayBarName(29, { newCount: 12, learnCount: 3, reviewCount: 40 })).toBe("29 studied, 12 New, 3 Learning, 40 Due");
    expect(dayBarName(0, { newCount: 1, learnCount: 0, reviewCount: 0 })).toBe("0 studied, 1 New, 0 Learning, 0 Due");
  });
});
