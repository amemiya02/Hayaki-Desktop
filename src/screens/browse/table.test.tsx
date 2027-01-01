// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";

import { emptySelection } from "./selection";
import { Table } from "./Table";

const nothing = () => undefined;

function html({ columns = ["noteFld"], ...rest }: { columns?: string[]; ids?: bigint[]; empty?: ReactNode }): string {
  return renderToString(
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
      {...rest}
    />,
  );
}

/** How many pixels inside a column's end edge its resize handle starts and stops. */
function handles(columns: string[]): [number, number][] {
  const table = html({ columns });
  expect(/role="row"[^>]*class="([^"]*)"/.exec(table)![1], "nothing in the header is cut off").not.toMatch(/clip|overflow/);
  return [...table.matchAll(/role="separator"[^>]*class="([^"]*)"/g)].map(([, classes]) => {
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

it("says that nothing was found in the middle of what is seen of it, not of its columns", () => {
  const table = html({ ids: [], empty: <p>nothing</p> });
  const [, box] = /class="([^"]*)"><p>nothing/.exec(table)!;
  // As wide as the scroller, whose width `cqw` measures, and staying there when it is scrolled sideways.
  expect(box.split(" ")).toEqual(expect.arrayContaining(["sticky", "start-0", "w-[100cqw]", "px-6"]));
  expect(/role="grid"[^>]*class="([^"]*)"/.exec(table)![1].split(" ")).toContain("@container");
});
