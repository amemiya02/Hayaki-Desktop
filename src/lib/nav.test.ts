// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, describe, expect, it } from "vitest";

import { askToLeave, setLeaveGuard, useNav } from "./nav";

afterEach(() => useNav.setState({ route: { name: "decks" }, history: [] }));

describe("backAsking", () => {
  it("leaves at once without a guard", async () => {
    useNav.getState().go({ name: "browse" });
    await expect(useNav.getState().backAsking()).resolves.toBe(true);
    expect(useNav.getState().route.name).toBe("decks");
  });

  it("resolves false and stays when the guard keeps the work", async () => {
    useNav.getState().go({ name: "stats" });
    const remove = setLeaveGuard(() => Promise.resolve(false));
    await expect(useNav.getState().backAsking()).resolves.toBe(false);
    expect(useNav.getState().route.name).toBe("stats");
    remove();
  });

  it("resolves true once the guard lets go, and the guard is gone after", async () => {
    useNav.getState().go({ name: "stats" });
    setLeaveGuard(() => Promise.resolve(true));
    await expect(useNav.getState().backAsking()).resolves.toBe(true);
    expect(useNav.getState().route.name).toBe("decks");
    useNav.getState().go({ name: "browse" });
    expect(useNav.getState().route.name).toBe("browse");
  });
});

describe("askToLeave", () => {
  it("asks the screen about its work without leaving it", async () => {
    await expect(askToLeave()).resolves.toBe(true);
    useNav.getState().go({ name: "stats" });
    let answer = false;
    const remove = setLeaveGuard(() => Promise.resolve(answer));
    await expect(askToLeave()).resolves.toBe(false);
    answer = true;
    await expect(askToLeave()).resolves.toBe(true);
    expect(useNav.getState().route.name).toBe("stats");
    remove();
  });
});
