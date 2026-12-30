// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { FluentBundle, FluentResource } from "@fluent/bundle";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { OptionFilter, Row, Section } from "./controls";
import { matchesFilter } from "./filter";
import { helpPlain } from "./help-text";

const ftl = import.meta.glob<string>(["/vendor/anki/ftl/core/{deck-config,scheduling}.ftl", "/vendor/anki/ftl/core-repo/core/{ja,zh-CN}/{deck-config,scheduling}.ftl"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The rows of a few options, as Anki names and explains them in a language. */
function rowsOf(lang: string) {
  const bundle = new FluentBundle("en", { useIsolating: false });
  for (const [path, source] of Object.entries(ftl)) if (path.split("/").at(-2) === lang) bundle.addResource(new FluentResource(source));
  const text = (id: string) => bundle.formatPattern(bundle.getMessage(id)!.value!, null, []);
  const rows = {
    learningSteps: ["deck-config-learning-steps", "deck-config-learning-steps-tooltip"],
    maximumInterval: ["scheduling-maximum-interval", "deck-config-maximum-interval-tooltip"],
    leechThreshold: ["scheduling-leech-threshold", "deck-config-leech-threshold-tooltip"],
    buryNew: ["deck-config-bury-new-siblings", "deck-config-bury-new-tooltip"],
    reviewOrder: ["deck-config-review-sort-order", "deck-config-review-sort-order-tooltip"],
  };
  return (filter: string) =>
    Object.entries(rows)
      .filter(([, [label, help]]) => matchesFilter(filter, [text(label), helpPlain(text(help))]))
      .map(([key]) => key);
}

describe("the options filter", () => {
  it("finds an option by its label, whatever the capitals and spaces", () => {
    expect(rowsOf("core")("learning steps")).toEqual(["learningSteps"]);
    expect(rowsOf("core")(" MAXIMUM  interval ")).toEqual(["maximumInterval"]);
    expect(rowsOf("zh-CN")("初学间隔")).toEqual(["learningSteps"]);
    expect(rowsOf("zh-CN")("最大间隔")).toEqual(["maximumInterval"]);
    expect(rowsOf("ja")("学習ステップ")).toEqual(["learningSteps"]);
    expect(rowsOf("ja")("表示順")).toEqual(["reviewOrder"]);
  });

  it("finds it by its help too, across the marks and the line breaks in it", () => {
    expect(rowsOf("core")("press the again button")).toEqual(["learningSteps"]);
    expect(rowsOf("core")("will become a review card, and will appear")).toEqual(["learningSteps"]);
    expect(rowsOf("zh-CN")("空格分隔。第一个间隔")).toEqual(["learningSteps"]);
    expect(rowsOf("ja")("半角スペース")).toEqual(["learningSteps"]);
  });

  it("takes full-width and half-width forms as one", () => {
    expect(rowsOf("zh-CN")("ＬＥＥＣＨ")).toEqual(["leechThreshold"]);
    expect(rowsOf("ja")("ｽﾃｯﾌﾟ")).toEqual(["learningSteps"]);
  });

  it("asks for every word, and shows everything for none", () => {
    expect(rowsOf("core")("interval leech")).toEqual([]);
    expect(rowsOf("core")("  ")).toHaveLength(5);
  });

  it("hides a row without a match and keeps it in the page, with what was typed in it", () => {
    const page = renderToStaticMarkup(
      <OptionFilter.Provider value="steps">
        <Section id="new-cards" title="New Cards">
          <Row label="Learning steps" name="Learning steps">
            <input defaultValue="1m" />
          </Row>
          <Row label="Insertion order" name="Insertion order">
            <input defaultValue="typed" />
          </Row>
        </Section>
      </OptionFilter.Provider>,
    );
    const rows = page.split("<div data-option").slice(1);
    expect(rows.map((row) => / hidden(?:=""|>| )/.test(row.slice(0, row.indexOf(">") + 1)))).toEqual([false, true]);
    expect(rows[1]).toContain("typed");
  });

  it("shows a section whole when its title matches", () => {
    const page = renderToStaticMarkup(
      <OptionFilter.Provider value="new cards">
        <Section id="new-cards" title="New Cards">
          <Row label="Insertion order" name="Insertion order" />
        </Section>
      </OptionFilter.Provider>,
    );
    expect(page).not.toContain('hidden=""');
  });
});
