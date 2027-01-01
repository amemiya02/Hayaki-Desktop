// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { SearchNode_Flag } from "@/lib/anki/proto/anki/search_pb";

import { chordOf, actionForKey } from "./keys";
import { foundNothingOut, idSearch, negated, nodes, plainLabel } from "./search";

describe("nodes", () => {
  it("numbers flags like the core", () => {
    expect(nodes.flag(0).filter).toEqual({ case: "flag", value: SearchNode_Flag.NONE });
    expect(nodes.flag(1).filter).toEqual({ case: "flag", value: SearchNode_Flag.RED });
    expect(nodes.flag(7).filter).toEqual({ case: "flag", value: SearchNode_Flag.PURPLE });
  });

  it("negates a node", () => {
    expect(negated(nodes.addedToday())).toEqual({ filter: { case: "negated", value: { filter: { case: "addedInDays", value: 1 } } } });
  });
});

describe("helpers", () => {
  it("builds id searches", () => {
    expect(idSearch("cid", [1n, 2n, 3n])).toBe("cid:1,2,3");
  });

  it("strips accelerators, markup and ellipses from Anki labels", () => {
    expect(plainLabel("Set &Due Date...")).toBe("Set Due Date");
    expect(plainLabel("<b>Find</b>:")).toBe("Find");
    expect(plainLabel("Add Tags...")).toBe("Add Tags");
    expect(plainLabel("Fil&ter")).toBe("Filter");
    expect(plainLabel("检查并替换(&P)...")).toBe("检查并替换");
    expect(plainLabel("検索と置換 (&P)...")).toBe("検索と置換");
    expect(plainLabel("查找：")).toBe("查找");
    expect(plainLabel("导出（&E）...")).toBe("导出");
    expect(plainLabel("ノートを書き出す (&E)…")).toBe("ノートを書き出す");
  });
});

describe("a failed search", () => {
  it("claims nothing once no rows are left, and keeps the rows there are", () => {
    const invalid = "Invalid search";
    expect(foundNothingOut(null, []), "an empty result").toBe(false);
    expect(foundNothingOut(invalid, []), "then an invalid search").toBe(true);
    expect(foundNothingOut(null, [1n]), "then a valid one").toBe(false);
    expect(foundNothingOut(invalid, [1n]), "an invalid one over its rows").toBe(false);
    expect(foundNothingOut(invalid, null), "a first search still on its way").toBe(false);
  });
});

describe("shortcuts", () => {
  const key = (k: Partial<Parameters<typeof chordOf>[0]>) => ({
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...k,
  });

  it("reads the physical key", () => {
    expect(chordOf(key({ key: "d", code: "KeyD", ctrlKey: true }))).toBe("Ctrl+D");
    expect(chordOf(key({ key: "!", code: "Digit1", ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+1");
    expect(chordOf(key({ key: "Delete", code: "Delete", ctrlKey: true }))).toBe("Ctrl+Del");
    expect(chordOf(key({ key: "Backspace", code: "Backspace", metaKey: true }))).toBe("Ctrl+Del");
    expect(actionForKey(key({ key: "Backspace", code: "Backspace", ctrlKey: true }))).toBeNull();
  });

  it("finds Anki's browser actions", () => {
    expect(actionForKey(key({ key: "d", code: "KeyD", ctrlKey: true }))).toBe("changeDeck");
    expect(actionForKey(key({ key: "D", code: "KeyD", ctrlKey: true, shiftKey: true }))).toBe("setDue");
    expect(actionForKey(key({ key: "a", code: "KeyA", ctrlKey: true, altKey: true, shiftKey: true }))).toBe("removeTags");
    expect(actionForKey(key({ key: "3", code: "Digit3", ctrlKey: true }))).toBe("flag3");
    expect(actionForKey(key({ key: "j", code: "KeyJ", ctrlKey: true }))).toBe("toggleSuspend");
    expect(actionForKey(key({ key: "j", code: "KeyJ" }))).toBeNull();
  });
});
