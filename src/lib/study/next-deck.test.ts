// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";

import { DeckTreeNodeSchema, type DeckTreeNode } from "../anki/proto/anki/decks_pb";
import { deckToContinue, nextDeckWithCards } from "./next-deck";

type Spec = [id: number, name: string, due: number, children?: Spec[]];

function node([id, name, due, children = []]: Spec): DeckTreeNode {
  return create(DeckTreeNodeSchema, { deckId: BigInt(id), name, reviewCount: due, children: children.map(node) });
}

function tree(...top: Spec[]): DeckTreeNode {
  return create(DeckTreeNodeSchema, { deckId: 0n, children: top.map(node) });
}

// English (2) ── CET-6 (3), CET-4 (4); Japanese (5) ── Kana (6); Spanish (7). Names are full, as readDueDeckTree gives them.
const sample = (counts: Record<number, number>) =>
  tree(
    [2, "English", counts[2] ?? 0, [[3, "English::CET-6", counts[3] ?? 0], [4, "English::CET-4", counts[4] ?? 0]]],
    [5, "Japanese", counts[5] ?? 0, [[6, "Japanese::Kana", counts[6] ?? 0]]],
    [7, "Spanish", counts[7] ?? 0],
  );

describe("the Deck Finished offers next", () => {
  it("takes the next Deck with Cards in list order, naming it and counting its Cards", () => {
    expect(nextDeckWithCards(sample({ 5: 14, 6: 14, 7: 3 }), 3n)).toEqual({ id: 5n, name: "Japanese", fullName: "Japanese", count: 14 });
  });

  it("offers a sibling before a later top-level Deck", () => {
    expect(nextDeckWithCards(sample({ 2: 5, 4: 5, 7: 3 }), 3n)?.id).toBe(4n);
  });

  it("skips the finished Deck's subdecks, and parents counting only its Cards", () => {
    // English still counts CET-6's Cards (the tree can lag while studying).
    expect(nextDeckWithCards(sample({ 2: 9, 3: 9 }), 3n)).toBeNull();
    // Kana was studied with Japanese.
    expect(nextDeckWithCards(sample({ 5: 2, 6: 2 }), 5n)).toBeNull();
  });

  it("offers a parent with Cards beyond the finished Deck, once nothing else is due", () => {
    // English holds 5 Cards of its own.
    expect(nextDeckWithCards(sample({ 2: 5 }), 3n)).toEqual({ id: 2n, name: "English", fullName: "English", count: 5 });
    // The lagging tree still counts CET-6's 4, and English has 5 more.
    expect(nextDeckWithCards(sample({ 2: 9, 3: 4 }), 3n)?.id).toBe(2n);
    // Other Decks come first: a sibling, then a later Deck, though the parent comes back first in the walk.
    expect(nextDeckWithCards(sample({ 2: 9, 4: 4 }), 3n)?.id).toBe(4n);
    expect(nextDeckWithCards(sample({ 2: 5, 7: 3 }), 3n)?.id).toBe(7n);
  });

  it("offers the nearest such parent first", () => {
    // A (2) ── B (3) ── C (4)
    const deep = (a: number, b: number) => tree([2, "A", a, [[3, "A::B", b, [[4, "A::B::C", 0]]]]]);
    expect(nextDeckWithCards(deep(6, 6), 4n)).toEqual({ id: 3n, name: "B", fullName: "A::B", count: 6 });
    expect(nextDeckWithCards(deep(2, 0), 4n)).toEqual({ id: 2n, name: "A", fullName: "A", count: 2 });
  });

  it("wraps around to the top of the list", () => {
    expect(nextDeckWithCards(sample({ 3: 4, 2: 4 }), 7n)).toEqual({ id: 2n, name: "English", fullName: "English", count: 4 });
  });

  it("names a subdeck by its own name and keeps the full path", () => {
    expect(nextDeckWithCards(sample({ 6: 3 }), 7n)).toEqual({ id: 6n, name: "Kana", fullName: "Japanese::Kana", count: 3 });
  });

  it("counts New, Learning and Due together", () => {
    const root = create(DeckTreeNodeSchema, {
      children: [
        create(DeckTreeNodeSchema, { deckId: 2n, name: "A" }),
        create(DeckTreeNodeSchema, { deckId: 3n, name: "B", newCount: 2, learnCount: 1, reviewCount: 4 }),
      ],
    });
    expect(nextDeckWithCards(root, 2n)?.count).toBe(7);
  });

  it("starts at the top when the finished Deck is not in the tree", () => {
    expect(nextDeckWithCards(sample({ 7: 1 }), 99n)?.id).toBe(7n);
    expect(nextDeckWithCards(sample({ 7: 1 }), null)?.id).toBe(7n);
  });

  it("finds nothing when no other Deck has Cards, or without a tree", () => {
    expect(nextDeckWithCards(sample({}), 3n)).toBeNull();
    expect(nextDeckWithCards(undefined, 3n)).toBeNull();
  });
});

describe("what Continue on Finished studies", () => {
  // CET-6 (3) is finished with a Learning Card on a 30 minute step, and Japanese (5) has Cards.
  const HALF_HOUR = 1800;
  const waiting = (learning: number, japanese = 14) => {
    const root = sample({ 5: japanese });
    for (const node of [root.children[0], root.children[0].children[0]]) node.learnCount = learning;
    return root;
  };
  const cet6 = { id: 3n, name: "CET-6", fullName: "English::CET-6", count: 1 };

  it("is the finished Deck once the Learning Card it waited for is due", () => {
    expect(deckToContinue(waiting(1), 3n, HALF_HOUR, HALF_HOUR)).toEqual(cet6);
    expect(deckToContinue(waiting(1, 0), 3n, HALF_HOUR, HALF_HOUR)).toEqual(cet6);
  });

  it("is that Deck when the core is asked after the Card came due: it never says less than a minute", () => {
    expect(deckToContinue(waiting(1), 3n, 60, 0)).toEqual(cet6);
  });

  it("is the next Deck until then, whatever an older count says", () => {
    expect(deckToContinue(waiting(0), 3n, HALF_HOUR, 0)?.id).toBe(5n);
    expect(deckToContinue(waiting(1), 3n, HALF_HOUR, 600)?.id).toBe(5n);
    expect(deckToContinue(waiting(1, 0), 3n, 86_400, 0)).toEqual(nextDeckWithCards(waiting(1, 0), 3n));
  });

  it("is the next Deck when the wait is over but no Learning Card is counted", () => {
    expect(deckToContinue(waiting(0), 3n, HALF_HOUR, HALF_HOUR)?.id).toBe(5n);
    expect(deckToContinue(waiting(0, 0), 3n, HALF_HOUR, HALF_HOUR)).toBeNull();
  });
});
