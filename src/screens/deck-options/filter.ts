// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Capitals and full-width or half-width forms count as the same letter. */
const fold = (text: string) => text.normalize("NFKC").toLowerCase();

/** Whether each word typed is in one of the texts. Chinese and Japanese, without spaces, are one word. */
export function matchesFilter(filter: string, texts: string[]): boolean {
  const words = fold(filter).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const all = fold(texts.join("\n"));
  return words.every((word) => all.includes(word));
}
