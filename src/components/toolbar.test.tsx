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
