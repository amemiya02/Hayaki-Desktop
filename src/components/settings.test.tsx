// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { SettingsOpenRow, SettingsSection } from "./settings";

const px = (classes: string, name: RegExp) => Number([...classes.matchAll(name)].at(-1)![1]);

it.each([false, true])("the focus ring of a group's first and last row follows the group's corners (in a dialog: %s)", (inDialog) => {
  const html = renderToStaticMarkup(
    <SettingsSection title="Collection" inDialog={inDialog}>
      <SettingsOpenRow label="Export" onClick={() => undefined} />
    </SettingsSection>,
  );
  const [, group] = /class="([^"]*--row-corner[^"]*)"/.exec(html)!;
  // The box's radius less its 1px border.
  expect(px(group, /--row-corner:(\d+)px/g)).toBe(px(group, /rounded-\[(\d+)px\]/g) - 1);
  const [, row] = /<button[^>]*class="([^"]*)"/.exec(html)!;
  expect(row.split(" ")).toEqual(expect.arrayContaining(["first:rounded-t-(--row-corner)", "last:rounded-b-(--row-corner)"]));
});
