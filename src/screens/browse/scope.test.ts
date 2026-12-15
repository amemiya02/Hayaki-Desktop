import { describe, expect, it } from "vitest";

import { clauseOf, kindOf, OVERDUE, topLevelTerms, withClause } from "./scope";

describe("top-level terms", () => {
  it("keeps quoted text and groups whole", () => {
    expect(topLevelTerms('"deck:English Words" (tag:a OR tag:b) is:new')).toEqual(['"deck:English Words"', "(tag:a OR tag:b)", "is:new"]);
  });

  it("keeps escaped quotes and spaces inside a term", () => {
    expect(topLevelTerms('"note:say \\"hi\\" now" front:x')).toEqual(['"note:say \\"hi\\" now"', "front:x"]);
  });

  it("refuses a top-level OR", () => {
    expect(topLevelTerms("deck:a OR deck:b")).toBeNull();
    expect(topLevelTerms("(deck:a OR deck:b) is:new")).toEqual(["(deck:a OR deck:b)", "is:new"]);
  });

  it("reads an empty search as no terms", () => {
    expect(topLevelTerms("")).toEqual([]);
    expect(topLevelTerms("   ")).toEqual([]);
  });
});

describe("clause kinds", () => {
  it("knows each pop-up's terms, negated or quoted", () => {
    expect(kindOf("deck:*")).toBe("deck");
    expect(kindOf('"deck:My Deck"')).toBe("deck");
    expect(kindOf("did:123")).toBe("deck");
    expect(kindOf("note:Basic")).toBe("notetype");
    expect(kindOf("is:suspended")).toBe("state");
    expect(kindOf("-is:buried")).toBe("state");
    expect(kindOf("-flag:0")).toBe("flag");
    expect(kindOf("added:7")).toBe("added");
    expect(kindOf("rated:1:1")).toBe("rated");
    expect(kindOf("prop:due=0")).toBe("dueToday");
    expect(kindOf(OVERDUE)).toBe("overdue");
  });

  it("leaves other terms alone", () => {
    expect(kindOf("is:marked")).toBeNull();
    expect(kindOf("tag:deck")).toBeNull();
    expect(kindOf("front:deck:x")).toBeNull();
    expect(kindOf("(deck:a OR deck:b)")).toBeNull();
  });
});

describe("clause values", () => {
  it("reads the value without escapes or quotes", () => {
    expect(clauseOf('"deck:My Deck" is:new', "deck")).toMatchObject({ value: "My Deck", negated: false });
    expect(clauseOf("deck:a\\_b", "deck")?.value).toBe("a_b");
    expect(clauseOf("tag:x -flag:0", "flag")).toMatchObject({ value: "0", negated: true, term: "-flag:0" });
    expect(clauseOf("tag:x", "flag")).toBeNull();
  });

  it("reads the pop-up's own choice before an exclusion of its kind", () => {
    expect(clauseOf("-is:suspended is:new", "state")).toMatchObject({ term: "is:new", value: "new", negated: false, owned: true });
    expect(clauseOf("deck:current -is:suspended", "state")).toMatchObject({ term: "-is:suspended", negated: true, owned: false });
    // Flag's Any Flag is a choice of the pop-up, negated as it is.
    expect(clauseOf("-flag:0", "flag")).toMatchObject({ owned: true, negated: true });
    expect(clauseOf("-flag:2", "flag")).toMatchObject({ owned: false, negated: true });
  });
});

describe("replacing a clause", () => {
  it("replaces its own term in place and keeps the rest", () => {
    expect(withClause("deck:English is:new tag:verb", "deck", '"deck:日本語 N3"')).toBe('"deck:日本語 N3" is:new tag:verb');
    expect(withClause("deck:* is:new", "state", "is:suspended")).toBe("deck:* is:suspended");
  });

  it("adds the clause when the search has none", () => {
    expect(withClause("deck:English", "flag", "flag:1")).toBe("deck:English flag:1");
    expect(withClause("", "added", "added:7")).toBe("added:7");
  });

  it("replaces every term of the kind once", () => {
    expect(withClause("is:new tag:a is:due", "state", "is:review")).toBe("is:review tag:a");
  });

  it("removes the clause for Any", () => {
    expect(withClause("deck:English flag:1", "flag", null)).toBe("deck:English");
    expect(withClause("flag:1", "flag", null)).toBe("");
  });

  it("keeps exclusions of the kind when choosing", () => {
    expect(withClause("deck:current -is:suspended", "state", "is:new")).toBe("deck:current -is:suspended is:new");
    expect(withClause("-is:suspended is:new tag:a", "state", "is:review")).toBe("-is:suspended is:review tag:a");
    expect(withClause("-deck:English::Grammar deck:English", "deck", "deck:Japanese")).toBe("-deck:English::Grammar deck:Japanese");
    expect(withClause('-"note:Basic (and reversed card)"', "notetype", "note:Cloze")).toBe('-"note:Basic (and reversed card)" note:Cloze');
  });

  it("keeps exclusions of the kind for Any", () => {
    expect(withClause("is:new -is:suspended", "state", null)).toBe("-is:suspended");
    expect(withClause("deck:current -is:suspended", "state", null)).toBe("deck:current -is:suspended");
  });

  it("replaces Flag's own Any Flag, but not an excluded flag", () => {
    expect(withClause("deck:x -flag:0", "flag", "flag:3")).toBe("deck:x flag:3");
    expect(withClause("deck:x flag:3", "flag", "-flag:0")).toBe("deck:x -flag:0");
    expect(withClause("-flag:0", "flag", null)).toBe("");
    expect(withClause("-flag:1 flag:2", "flag", "flag:0")).toBe("-flag:1 flag:0");
  });

  it("adds to the whole search when its top level has an OR", () => {
    expect(withClause("tag:a OR tag:b", "deck", "deck:x")).toBe("(tag:a OR tag:b) deck:x");
    expect(withClause("tag:a OR tag:b", "deck", null)).toBe("tag:a OR tag:b");
  });
});
