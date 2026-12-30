// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";

import { emptySelection } from "./selection";
import { Table } from "./Table";

/** How many pixels inside a column's end edge its resize handle starts and stops. */
function handles(columns: string[]): [number, number][] {
  const nothing = () => undefined;
  const html = renderToString(
    <Table
      mode="cards"
      columns={columns}
      allColumns={[]}
      ids={null}
      generation={0}
      ready={false}
      selection={emptySelection}
      onSelection={nothing}
      sort={{ column: "noteFld", reverse: false }}
      onSort={nothing}
      onToggleColumn={nothing}
      rowMenu={null}
      onEnter={nothing}
      empty={null}
    />,
  );
  expect(/role="row"[^>]*class="([^"]*)"/.exec(html)![1], "nothing in the header is cut off").not.toMatch(/clip|overflow/);
  return [...html.matchAll(/role="separator"[^>]*class="([^"]*)"/g)].map(([, classes]) => {
    const [, minus, end] = / (-?)(?:end|right)-(\d+)/.exec(` ${classes}`)!;
    const outer = Number(`${minus}${end}`) * 4;
    return [outer, outer + Number(/ w-(\d+)/.exec(` ${classes}`)![1]) * 4];
  });
}

it("keeps the last column's resize handle whole beside the inspector, whose own handle covers the table's last 4px", () => {
  expect(handles(["noteFld", "template", "deck"])).toEqual([
    [-4, 4],
    [-4, 4],
    [4, 12],
  ]);
});
