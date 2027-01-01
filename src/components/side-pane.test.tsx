// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { firstPane, gonePane, nextPane, SidePane } from "./side-pane";

describe("a pane that a button shows and hides", () => {
  const closed = firstPane(false, 1280);
  const open = firstPane(true, 1280);

  it("is there at once when its screen opens", () => {
    expect(open).toMatchObject({ here: true, slides: false });
    expect(closed).toMatchObject({ here: false, slides: false });
  });

  it("slides in, and out again before it goes", () => {
    expect(nextPane(closed, true, 1280)).toMatchObject({ here: true, slides: true });
    const leaving = nextPane(open, false, 1280);
    expect(leaving).toMatchObject({ here: true, slides: true });
    expect(gonePane(leaving).here).toBe(false);
  });

  it("is there to turn round while it is on its way out", () => {
    const back = nextPane(nextPane(open, false, 1280), true, 1280);
    expect(back).toMatchObject({ open: true, here: true, slides: true });
    // The end of the way out that was broken off comes too late.
    expect(gonePane(back)).toBe(back);
  });

  it("is put away at once by a narrower window, and comes back at once in a wider one", () => {
    const narrow = nextPane(open, false, 1100);
    expect(narrow).toMatchObject({ here: false, slides: false });
    expect(nextPane(narrow, true, 1280)).toMatchObject({ here: true, slides: false });
  });

  it("stays as it is while nothing about it changes", () => {
    expect(nextPane(open, true, 1280)).toBe(open);
    expect(nextPane(open, true, 1300)).toMatchObject({ here: true, slides: false });
    expect(gonePane(closed)).toBe(closed);
  });

  it("is named, and nothing at all while it is closed", () => {
    const draw = (shown: boolean) =>
      renderToStaticMarkup(
        <SidePane open={shown} size={300} label="Inspector">
          x
        </SidePane>,
      );
    expect(draw(true)).toMatch(/^<aside aria-label="Inspector" style="width:300px" class="[^"]*">x<\/aside>$/);
    expect(draw(false)).toBe("");
  });
});
