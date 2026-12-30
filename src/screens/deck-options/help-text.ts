// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Anki's help texts, read as the little Markdown they are written in:
 * paragraphs, lists, `names` and *stressed* words. Nothing else is
 * recognised, so whatever looks like HTML or a link stays text.
 */

export interface HelpRun {
  text: string;
  mark?: "name" | "stress";
}

export interface HelpBlock {
  /** A list and whether it is numbered; without it the block is one paragraph. */
  list?: "bullets" | "numbers";
  /** The items of the list, or the paragraph alone. */
  parts: HelpRun[][];
}

/** A dash needs no space before a bracket: the Chinese translation writes -「预设配置」. */
const ITEM = /^(?:([-*•]|\d+\.)\s+|(-)(?=[\p{Ps}\p{Pi}]))(.+)$/u;
const MARKED = /(`[^`]+`|\*\*[^*]+\*\*|\*[^\s*](?:[^*]*[^\s*])?\*)/;
/** Scripts that write no space between words, with their punctuation. */
const SPACELESS = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]`;
/** A break that needs no space: between such scripts, or after full-width punctuation, which brings its own. */
const SPACELESS_BREAK = new RegExp(`(?<=${SPACELESS})\\n(?=${SPACELESS})|(?<=[、。！，：；？])\\n`, "gu");

function runs(lines: string): HelpRun[] {
  return lines
    .replace(SPACELESS_BREAK, "")
    .replace(/\s+/g, " ")
    .split(MARKED)
    .filter((text) => text)
    .map((text) => {
      if (!MARKED.test(text)) return { text };
      return text.startsWith("`") ? { text: text.slice(1, -1), mark: "name" } : { text: text.replace(/^\*+|\*+$/g, ""), mark: "stress" };
    });
}

export function helpBlocks(text: string): HelpBlock[] {
  const blocks: { list?: HelpBlock["list"]; parts: string[] }[] = [];
  let ended = true;
  for (const line of text.split("\n").map((l) => l.trim())) {
    const last = blocks.at(-1);
    const [, marker, dash, item] = ITEM.exec(line) ?? [];
    const list = item && (/^\d/.test(marker ?? dash) ? "numbers" : "bullets");
    // A list goes on over blank lines between its items; a paragraph does not.
    if (list && last?.list === list) last.parts.push(item);
    else if (list) blocks.push({ list, parts: [item] });
    else if (line && last && !ended) last.parts.push(`${last.parts.pop()}\n${line}`);
    else if (line) blocks.push({ parts: [line] });
    ended = !line;
  }
  return blocks.map(({ list, parts }) => ({ list, parts: parts.map(runs) }));
}

/** The same text without its marks, one line for each paragraph and item. */
export function helpPlain(text: string): string {
  return helpBlocks(text)
    .flatMap(({ parts }) => parts.map((part) => part.map((run) => run.text).join("")))
    .join("\n");
}
