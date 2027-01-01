// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PathText } from "./path-text";

const text = (html: string) => html.replace(/<[^>]*>/g, "");

describe("the path of a nested name", () => {
  it("reads as Anki writes it, with the whole name as its tooltip", () => {
    const html = renderToStaticMarkup(<PathText name="日本語::文法::N3" />);
    expect(text(html)).toBe("日本語::文法::N3");
    expect(html).toContain('title="日本語::文法::N3"');
  });

  it("leaves the tooltip to a place that has its own", () => {
    expect(renderToStaticMarkup(<PathText name="A::B" title="" />)).toContain('title=""');
  });

  it("gives way at the parents, never at the last name", () => {
    const html = renderToStaticMarkup(<PathText name="日本語::文法::N3" />);
    const [, parents, leaf] = /(<span class="flex min-w-0 max-w-max[^]*<\/span>)(<span[^>]*>N3<\/span>)/.exec(html)!;
    expect(text(parents!)).toBe("日本語::文法::");
    expect(parents).toMatch(/^<span class="[^"]*flex-\[1_1_3em\]/);
    expect(leaf).toMatch(/class="[^"]*max-w-full shrink-0/);
  });

  it("has no parents to show for a name of its own", () => {
    expect(renderToStaticMarkup(<PathText name="English" />)).not.toContain("::");
  });
});
