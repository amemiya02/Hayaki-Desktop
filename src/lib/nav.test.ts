// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, describe, expect, it } from "vitest";

import { setLeaveGuard, useNav } from "./nav";

afterEach(() => useNav.setState({ route: { name: "decks" }, history: [] }));

describe("backAsking", () => {
  it("leaves at once without a guard", async () => {
    useNav.getState().go({ name: "browse" });
    await expect(useNav.getState().backAsking()).resolves.toBe(true);
    expect(useNav.getState().route.name).toBe("decks");
  });

  it("resolves false and stays when the guard keeps the work", async () => {
    useNav.getState().go({ name: "stats" });
    const remove = setLeaveGuard((_proceed, stay) => {
      queueMicrotask(stay);
      return false;
    });
    await expect(useNav.getState().backAsking()).resolves.toBe(false);
    expect(useNav.getState().route.name).toBe("stats");
    remove();
  });

  it("resolves true once the guard lets go, and the guard is gone after", async () => {
    useNav.getState().go({ name: "stats" });
    setLeaveGuard((proceed) => {
      queueMicrotask(proceed);
      return false;
    });
    await expect(useNav.getState().backAsking()).resolves.toBe(true);
    expect(useNav.getState().route.name).toBe("decks");
    useNav.getState().go({ name: "browse" });
    expect(useNav.getState().route.name).toBe("browse");
  });
});
