// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { buttonVariants } from "./ui";

describe("buttons", () => {
  it.each(Object.entries(buttonVariants))("%s answers a hover and a press, each with a fill of its own", (_, classes) => {
    const hover = /(?:^|\s)hover:bg-(\S+)/.exec(classes)?.[1];
    const press = /(?:^|\s)active:bg-(\S+)/.exec(classes)?.[1];
    expect(hover).toBeDefined();
    expect(press).toBeDefined();
    expect(press).not.toBe(hover);
  });
});
