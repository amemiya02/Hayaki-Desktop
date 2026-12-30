// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { FluentBundle, FluentResource } from "@fluent/bundle";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HelpText } from "./controls";

const ftl = import.meta.glob<string>(["/vendor/anki/ftl/core/{deck-config,importing}.ftl", "/vendor/anki/ftl/core-repo/core/{ja,zh-CN}/{deck-config,importing}.ftl"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Every text Anki has for Deck Options, and the help of the import screens, which the same button shows. */
const texts = Object.entries(ftl).flatMap(([path, source]) => {
  const bundle = new FluentBundle("en", { useIsolating: false });
  bundle.addResource(new FluentResource(source));
  return [...bundle._messages.values()]
    .filter(({ id, value }) => value && (path.endsWith("deck-config.ftl") || id.endsWith("-help")))
    .map(({ id, value }) => [`${path.split("/").at(-2)} ${id}`, bundle.formatPattern(value!, null, [])] as const);
});

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'", "&amp;": "&" };
const plain = (markup: string) => markup.replace(/<[^>]*>/g, "").replace(/&(?:lt|gt|quot|#x27|amp);/g, (entity) => ENTITIES[entity]);
const markupOf = (text: string) => renderToStaticMarkup(<HelpText text={text} />);
/** The texts of the paragraphs and list items, in order. */
const blocksOf = (text: string) => [...markupOf(text).matchAll(/<(p|li)\b[^>]*>(.*?)<\/\1>/gs)].map(([, tag, inner]) => `${tag}: ${plain(inner)}`);

describe("Anki's own help, in English, Chinese and Japanese", () => {
  const failing = (broken: (text: string, shown: string[]) => boolean) =>
    texts.filter(([, text]) => broken(text, blocksOf(text).map((block) => block.slice(block.indexOf(":") + 2)))).map(([id]) => id);

  it("is read from the Engine", () => {
    for (const lang of ["core", "zh-CN", "ja"]) expect(texts.filter(([id]) => id.startsWith(`${lang} deck-config-`)).length).toBeGreaterThan(150);
  });

  it("shows no Markdown and no line break of the file it was written in", () => {
    expect(failing((_, shown) => shown.some((block) => /`|\*|\n|^\s*[-•]|^\d+\. /.test(block)))).toEqual([]);
  });

  it("loses no text", () => {
    const letters = (text: string) => text.replace(/^\s*(?:-|\d+\.)|[`*\s]/gm, "");
    expect(failing((text, shown) => shown.map(letters).join("") !== letters(text))).toEqual([]);
  });

  it("has no link, so none is drawn: once it has one, it has to open in the browser", () => {
    expect(failing((text) => /https?:|\]\(/.test(text))).toEqual([]);
  });
});

describe("HelpText", () => {
  it("joins the lines of a paragraph, with a space only where the script has them", () => {
    expect(blocksOf("The number of days\nto wait.\n\nBy default,\n2.5x.")).toEqual(["p: The number of days to wait.", "p: By default, 2.5x."]);
    expect(blocksOf("当有新卡片可供学习时，\n单日可学习\n新卡片。\n「正面」")).toEqual(["p: 当有新卡片可供学习时，单日可学习新卡片。「正面」"]);
    // Full-width punctuation brings its own space.
    expect(blocksOf("健康检查：\nFSRS 已适配。")).toEqual(["p: 健康检查：FSRS 已适配。"]);
    expect(blocksOf("カードを\nカタカナ\nで FSRS\nを使う")).toEqual(["p: カードをカタカナで FSRS を使う"]);
  });

  it("draws lists, also those that follow their lead at once or go on over a line", () => {
    const list = "Two reasons:\n1. First,\nstill first.\n\n2. Second.\n\nAfter.\n- one\n- two";
    expect(blocksOf(list)).toEqual(["p: Two reasons:", "li: First, still first.", "li: Second.", "p: After.", "li: one", "li: two"]);
    expect(markupOf(list).match(/<[ou]l\b/g)).toEqual(["<ol", "<ul"]);
    // As the Chinese translation writes them.
    expect(blocksOf("-「预设配置」：上限。\n-「当前牌组」：上限。")).toEqual(["li: 「预设配置」：上限。", "li: 「当前牌组」：上限。"]);
  });

  it("marks names and stressed words", () => {
    expect(markupOf("press the `Again`\nbutton")).toMatch(/press the <code[^>]*>Again<\/code> button/);
    expect(markupOf("does *not* and **不属于**更改")).toMatch(/does <strong[^>]*>not<\/strong> and <strong[^>]*>不属于<\/strong>更改/);
    expect(blocksOf("2 * 3 * 4, `1m")).toEqual(["p: 2 * 3 * 4, `1m"]);
  });

  it("takes no HTML from the text", () => {
    expect(markupOf('<img src=x onerror="alert(1)"> `<b>`')).toMatch(/&lt;img src=x .*&lt;b&gt;/);
  });
});
