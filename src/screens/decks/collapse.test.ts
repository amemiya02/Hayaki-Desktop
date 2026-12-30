// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create, toBinary } from "@bufbuild/protobuf";
import { QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, error } = vi.hoisted(() => ({ invoke: vi.fn(), error: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("sonner", () => ({ toast: { error } }));

import { BackendErrorSchema } from "@/lib/anki/proto/anki/backend_pb";
import { OpChangesSchema } from "@/lib/anki/proto/anki/collection_pb";
import { DeckTreeNodeSchema, type DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";
import { findDeck, getDeckTree, keys, queryClient } from "@/lib/queries";

import { setCollapsed } from "./collapse";

/** A ── A::B ── A::B::C, with B open or closed, as one count of the Decks returns it. */
const counted = (collapsed: boolean, due = 3): DeckTreeNode =>
  create(DeckTreeNodeSchema, {
    children: [{ deckId: 1n, name: "A", children: [{ deckId: 2n, name: "A::B", collapsed, reviewCount: due, children: [{ deckId: 3n, name: "A::B::C" }] }] }],
  });
const COUNTED_AT = Date.UTC(2026, 11, 22, 22, 0, 0);

/** What the core answers once it has stored the setting: every change to a Deck says the counts may differ. */
const stored = () => new Uint8Array([0, ...toBinary(OpChangesSchema, create(OpChangesSchema, { deck: true, studyQueues: true, browserSidebar: true, mtime: true }))]).buffer;
const refused = () => new Uint8Array([1, ...toBinary(BackendErrorSchema, create(BackendErrorSchema, { message: "disk full" }))]).buffer;

const shown = () => findDeck(getDeckTree(), 2n)?.collapsed;
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const count = vi.fn();
const readUndo = vi.fn();
let stop: (() => void)[];
let answer: (reply: ArrayBuffer) => void;

beforeEach(() => {
  for (const mock of [invoke, error, count, readUndo]) mock.mockReset();
  invoke.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  count.mockResolvedValue(counted(true));
  readUndo.mockResolvedValue({ undo: "", redo: "" });
  queryClient.clear();
  queryClient.setQueryData(keys.deckTree, counted(false), { updatedAt: COUNTED_AT });
  queryClient.setQueryData(["undoStatus"], { undo: "", redo: "Delete Deck" });
  queryClient.setQueryData(["deck", "2"], "the whole Deck");
  // Both are always on screen: the list, and the Edit menu.
  stop = [
    new QueryObserver(queryClient, { queryKey: keys.deckTree, queryFn: count, staleTime: Infinity }).subscribe(() => undefined),
    new QueryObserver(queryClient, { queryKey: ["undoStatus"], queryFn: readUndo, staleTime: Infinity }).subscribe(() => undefined),
  ];
});
afterEach(() => stop.forEach((unsubscribe) => unsubscribe()));

describe("closing a Deck in the list", () => {
  it("shows at once, without waiting for the core or counting the Decks again", async () => {
    const done = setCollapsed(2n, true);
    await settle();
    expect(shown()).toBe(true);
    answer(stored());
    await done;
    await settle();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
    expect(shown()).toBe(true);
  });

  it("reads Redo again, which the core has forgotten, and the Deck, which saving its description writes back", async () => {
    const done = setCollapsed(2n, true);
    await settle();
    answer(stored());
    await done;
    await settle();
    expect(readUndo).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryState(["deck", "2"])?.isInvalidated).toBe(true);
  });

  it("does not make the counts look newer than they are", async () => {
    const done = setCollapsed(2n, true);
    await settle();
    answer(stored());
    await done;
    expect(queryClient.getQueryState(keys.deckTree)?.dataUpdatedAt).toBe(COUNTED_AT);
  });

  it("opens it again and says why when the core refuses", async () => {
    const done = setCollapsed(2n, true);
    await settle();
    answer(refused());
    await done;
    expect(shown()).toBe(false);
    expect(error).toHaveBeenCalledWith("disk full");
  });

  it("starts a count over that was under way, which may not know of it yet", async () => {
    let finish: (tree: DeckTreeNode) => void = () => undefined;
    count.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve))).mockResolvedValue(counted(true, 8));
    void queryClient.invalidateQueries({ queryKey: keys.deckTree });
    const done = setCollapsed(2n, true);
    await settle();
    finish(counted(false, 8));
    await settle();
    expect(shown()).toBe(true);
    answer(stored());
    await done;
    await settle();
    expect(count).toHaveBeenCalledTimes(2);
    expect(shown()).toBe(true);
    expect(findDeck(getDeckTree(), 2n)?.reviewCount).toBe(8);
  });
});
