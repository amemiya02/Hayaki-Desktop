// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { PopUpButton, ToolbarButton } from "./toolbar";

it("the words of a toolbar have the weight of a control, and the one prominent button more", () => {
  const weights = (markup: string) => markup.match(/\bfont-(?:normal|medium|semibold)\b/g);
  expect(weights(renderToStaticMarkup(<ToolbarButton>Add</ToolbarButton>))).toEqual(["font-medium"]);
  expect(weights(renderToStaticMarkup(<PopUpButton label="Deck" value="Japanese" />))).toEqual(["font-medium"]);
  expect(weights(renderToStaticMarkup(<ToolbarButton prominent>Study Now</ToolbarButton>))).toEqual(["font-semibold"]);
});

it("a prominent button at work shows one spinner at every width, and is not drawn as disabled", () => {
  const markup = renderToStaticMarkup(<ToolbarButton prominent keys="Ctrl+Enter" busy>Save</ToolbarButton>);
  expect(markup).toContain('aria-busy="true"');
  expect(markup).not.toMatch(/ disabled=/);
  // With room for its key the spinner is in that place; without, in the middle, over words that keep their width and their name.
  const [inCap, inMiddle] = [...markup.matchAll(/<span class="([^"]*)"[^>]*>(?:<kbd|<span|<svg)/g)].map((match) => match[1].split(" "));
  expect(inCap).toContain("@max-[700px]/toolbar:hidden");
  expect(inMiddle).toEqual(expect.arrayContaining(["hidden", "@max-[700px]/toolbar:grid"]));
  expect(markup).toMatch(/<button[^>]*@max-\[700px\]\/toolbar:text-transparent[^>]*>Save/);
  expect(renderToStaticMarkup(<ToolbarButton prominent keys="Ctrl+Enter">Save</ToolbarButton>)).not.toContain("text-transparent");
});
