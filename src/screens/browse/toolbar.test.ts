// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it } from "vitest";

import browse from "./Browse.tsx?raw";

it("every button that the narrowest toolbar leaves out has its row in More", () => {
  const gone = [...browse.matchAll(/<ToolbarButton iconOnly label=\{([^}]*)\}[^>]*className=\{IN_MORE\}/g)].map(([, label]) => label);
  expect(gone).toEqual([`actionLabel("changeDeck")`, `actionLabel("addTags")`, `tr("browsing-flag")`]);
  const groups = /const groups: ActionId\[\]\[\] = \[([\s\S]*?)\n {2}\];/.exec(browse)![1];
  const more = /const moreMenu = \(([\s\S]*?)\n {2}\);/.exec(browse)![1];
  expect(more).toContain("groups.map(");
  for (const label of gone) {
    const [, id] = /actionLabel\("(\w+)"\)/.exec(label) ?? [];
    if (id) expect(groups).toContain(`"${id}"`);
    else expect(more).toContain(`<SubMenu label={${label}}`);
  }
});
