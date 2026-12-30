// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it, vi } from "vitest";

vi.mock("@/components/confirm", () => ({ confirm: vi.fn() }));

import { importPackage, usePackageImport } from "./import";

const waiting = () => usePackageImport.getState().queue.map(({ path }) => path);

it("a Deck package waits until the dialog of the one before it closes", async () => {
  const done: string[] = [];
  const first = importPackage("/a.apkg").then(() => done.push("a"));
  const second = importPackage("/b.APKG").then(() => done.push("b"));
  expect(waiting()).toEqual(["/a.apkg", "/b.APKG"]);

  const { serial, queue } = usePackageImport.getState();
  queue[0].close();
  await first;
  expect(done).toEqual(["a"]);
  expect(waiting()).toEqual(["/b.APKG"]);
  // The dialog is keyed by it: the next file starts with a dialog of its own.
  expect(usePackageImport.getState().serial).not.toBe(serial);

  queue[1].close();
  await second;
  expect(waiting()).toEqual([]);
});
