// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { QueryObserver } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { OpChangesSchema, type OpChanges } from "./anki/proto/anki/collection_pb";
import { announceChanges } from "./anki/transport";
import { useNav } from "./nav";
import { queryClient } from "./queries";

/** The changes the core reports for some operations (rslib `ops.rs`). */
const changes = (fields: Partial<Record<keyof OpChanges, boolean>>) => create(OpChangesSchema, { mtime: true, ...fields } as never);
const EDIT_NOTE = changes({ note: true, browserTable: true, noteText: true });
const SET_FLAG = changes({ card: true, browserTable: true });
const ANSWER = changes({ card: true, browserTable: true, studyQueues: true });
const ADD_NOTE = changes({ card: true, note: true, noteText: true, browserTable: true, studyQueues: true });
const ADD_TAG = changes({ note: true, tag: true, browserTable: true, browserSidebar: true, noteText: true });
const RENAME_DECK = changes({ deck: true, browserTable: true, browserSidebar: true, studyQueues: true });
const SET_CONFIG = changes({ config: true, browserTable: true, browserSidebar: true });

const KEYS = {
  tree: ["deckTree"],
  studied: ["studiedCount"],
  tags: ["sidebar", "tags"],
  shown: ["sidebar", "shown", "is:due", [], ["is:due"]],
  row: ["browse", "row", 1, "1"],
  columns: ["browse", "allColumns"],
  /** A read nobody described: it must refresh after every change. */
  other: ["somethingNew"],
};

function refreshedBy(change: OpChanges, origin?: string): string[] {
  announceChanges(change, origin);
  return Object.entries(KEYS)
    .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
    .map(([name]) => name);
}

beforeEach(() => {
  queryClient.clear();
  useNav.setState({ route: { name: "decks" } });
  for (const key of Object.values(KEYS)) queryClient.setQueryData(key, "read");
});

describe("what a change refreshes", () => {
  it("leaves the Deck counts and the sidebar alone when a Note's text is edited", () => {
    expect(refreshedBy(EDIT_NOTE)).toEqual(["row", "other"]);
  });

  it("leaves the Deck counts alone when a Card is flagged", () => {
    expect(refreshedBy(SET_FLAG)).toEqual(["studied", "row", "other"]);
  });

  it("counts again after an answer and after a Note is added", () => {
    expect(refreshedBy(ANSWER)).toEqual(["tree", "studied", "row", "other"]);
    expect(refreshedBy(ADD_NOTE)).toContain("tree");
  });

  it("lists tags again when one is added", () => {
    expect(refreshedBy(ADD_TAG)).toEqual(["tags", "row", "other"]);
  });

  it("reads the Deck tree again when a Deck or a setting changes (the RWKV switch is one)", () => {
    expect(refreshedBy(RENAME_DECK)).toContain("tree");
    queryClient.setQueryData(KEYS.tree, "read again");
    expect(refreshedBy(SET_CONFIG)).toContain("tree");
  });

  it("refreshes everything that can change when a change says nothing about itself", () => {
    expect(refreshedBy(create(OpChangesSchema, {}))).toEqual(["tree", "studied", "tags", "row", "other"]);
  });
});

describe("changes made while studying", () => {
  /** A screen that keeps the Deck tree on show, as the menu bar does. */
  function watchTree() {
    const read = vi.fn(() => Promise.resolve("tree"));
    const observer = new QueryObserver(queryClient, { queryKey: KEYS.tree, queryFn: read, staleTime: Infinity });
    return { read, stop: observer.subscribe(() => undefined) };
  }

  it("read nothing until Study is left, then once", () => {
    const { read, stop } = watchTree();
    useNav.setState({ route: { name: "study", deckId: null } });
    announceChanges(ANSWER, "study");
    announceChanges(ANSWER, "study");
    expect(read).not.toHaveBeenCalled();
    useNav.setState({ route: { name: "decks" } });
    expect(read).toHaveBeenCalledTimes(1);
    stop();
  });

  it("are not lost when another window changes something else in between", () => {
    const { read, stop } = watchTree();
    useNav.setState({ route: { name: "study", deckId: null } });
    announceChanges(ANSWER, "study");
    announceChanges(EDIT_NOTE);
    expect(read).not.toHaveBeenCalled();
    useNav.setState({ route: { name: "decks" } });
    expect(read).toHaveBeenCalledTimes(1);
    stop();
  });

  it("are not read twice when the Finished screen already read them", async () => {
    const { read, stop } = watchTree();
    useNav.setState({ route: { name: "study", deckId: null } });
    announceChanges(ANSWER, "study");
    await queryClient.refetchQueries({ queryKey: KEYS.tree, exact: true });
    expect(read).toHaveBeenCalledTimes(1);
    useNav.setState({ route: { name: "decks" } });
    expect(read).toHaveBeenCalledTimes(1);
    stop();
  });
});
