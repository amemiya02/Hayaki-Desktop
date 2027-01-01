// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it } from "vitest";

import { handledByPage, passOn } from "./handled-keys";

const key = () => new Event("keydown", { cancelable: true });

it("tells a key that something used from one that was only cancelled on its way", () => {
  const untouched = key();
  expect(handledByPage(untouched)).toBe(false);

  const used = key();
  used.preventDefault();
  expect(handledByPage(used)).toBe(true);

  // Radix cancels the Escape by which a tooltip closes. It still leaves Study.
  const passed = key();
  passOn(passed);
  passed.preventDefault();
  expect(handledByPage(passed)).toBe(false);
});
