// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { copiedMath, displayToMath, mathChip, mathSource, mathStored, mathToDisplay } from "./mathjax";
import { mathTabOf, shortMathLabel, shouldReturnFocusToSource, switchMathTab } from "./MathjaxPopover";

describe("MathJax chips", () => {
  it("round-trips inline, block and chemistry expressions", () => {
    for (const stored of [
      "a \\(x^2\\) b",
      "\\[\\frac{a}{b}\\]",
      "{{c1::\\(\\ce{H2O}\\)}} and \\(y\\)",
      "<div>\\(a &lt; b &amp;&amp; c\\)</div><br>",
      "\\(\\)",
    ]) {
      expect(displayToMath(mathToDisplay(stored))).toBe(stored);
    }
  });

  it("shows an expression as one atomic chip", () => {
    const display = mathToDisplay("\\(x\\)");
    expect(display).toContain('data-anki="mathjax"');
    expect(display).toContain('contenteditable="false"');
    expect(display).toContain('data-block="false"');
    expect(mathToDisplay("\\[x\\]")).toContain('data-block="true"');
  });

  it("leaves markup and text without math alone", () => {
    for (const stored of ["plain", '<a title="\\(x\\)">link</a>', "<b>bold</b>"]) {
      expect(mathToDisplay(stored)).toBe(stored);
      expect(displayToMath(stored)).toBe(stored);
    }
  });

  it("edits the unescaped source and stores it escaped", () => {
    expect(mathSource("a &lt; b")).toBe("a < b");
    expect(mathStored("a < b && c > d")).toBe("a &lt; b &amp;&amp; c &gt; d");
    expect(displayToMath(mathChip(mathStored("a<b"), false))).toBe("\\(a&lt;b\\)");
  });

  it("never turns text inside a tag into a chip, even after a `>` in a quoted attribute", () => {
    for (const stored of ['<img alt="a > \\(x\\)">', "<img alt='a > \\(x\\)'>", '<a title="1 > 0" href="\\[y\\]">t</a>']) {
      expect(mathToDisplay(stored)).toBe(stored);
    }
    expect(mathToDisplay('<img alt="a > b">\\(x\\)')).toContain('data-anki="mathjax"');
  });

  it("decodes only &lt; &gt; &amp; when reading source", () => {
    expect(mathSource("a &lt; b &amp;amp; &nbsp; &quot;")).toBe("a < b &amp; &nbsp; &quot;");
    const stored = "&nbsp;x&quot;";
    expect(displayToMath(mathToDisplay(`\\(${stored}\\)`))).toBe(`\\(${stored}\\)`);
  });

  it("copies chips in their stored form, delimiters included", () => {
    const chip = mathChip("a &lt; b", false);
    const copied = copiedMath(`x ${chip}<div>${mathChip("y", true)}</div>`);
    expect(copied?.html).toBe("x \\(a &lt; b\\)<div>\\[y\\]</div>");
    expect(copied?.text).toBe("x \\(a < b\\)\n\\[y\\]");
    expect(copiedMath("plain <b>text</b>")).toBeNull();
  });

  it("strips 'MathJax' from tab labels across languages (B-07)", () => {
    expect(shortMathLabel("MathJax inline")).toBe("Inline");
    expect(shortMathLabel("MathJax block")).toBe("Block");
    expect(shortMathLabel("MathJax chemistry")).toBe("Chemistry");
    expect(shortMathLabel("MathJax 行内公式")).toBe("行内公式");
    expect(shortMathLabel("MathJax 行间公式")).toBe("行间公式");
    expect(shortMathLabel("MathJax 化学")).toBe("化学");
    expect(shortMathLabel("MathJax インライン数式")).toBe("インライン数式");
    expect(shortMathLabel("MathJax ブロック数式")).toBe("ブロック数式");
    expect(shortMathLabel("MathJax 化学式")).toBe("化学式");
    expect(shortMathLabel("MathJax-Chemieformel")).toBe("Chemieformel");
    expect(shortMathLabel("Inzeiliges MathJax-Element")).toBe("Inzeiliges Element");
  });

  it("switches cleanly between inline, block and chemistry modes (B-07)", () => {
    expect(mathTabOf("x^2", false)).toBe("inline");
    expect(mathTabOf("x^2", true)).toBe("block");
    expect(mathTabOf("\\ce{H2O}", false)).toBe("chemistry");

    expect(switchMathTab("H2O", "inline", "chemistry")).toEqual({ source: "\\ce{H2O}", block: false });
    expect(switchMathTab("\\ce{H2O}", "chemistry", "inline")).toEqual({ source: "H2O", block: false });
    expect(switchMathTab("\\ce{H2O}", "chemistry", "block")).toEqual({ source: "H2O", block: true });
    expect(switchMathTab("x^2", "inline", "block")).toEqual({ source: "x^2", block: true });
  });

  it("keeps focus on Segmented during keyboard arrow switching, returning focus only on pointer click", () => {
    const keyboardRadio = {
      closest: (sel: string) => (sel === '[role="radiogroup"]' ? {} : null),
      matches: (sel: string) => sel === ":focus-visible",
    } as unknown as Element;
    const pointerRadio = {
      closest: (sel: string) => (sel === '[role="radiogroup"]' ? {} : null),
      matches: () => false,
    } as unknown as Element;
    expect(shouldReturnFocusToSource(keyboardRadio)).toBe(false);
    expect(shouldReturnFocusToSource(pointerRadio)).toBe(true);
    expect(shouldReturnFocusToSource(null)).toBe(true);
  });
});
