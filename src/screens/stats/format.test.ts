// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it, vi } from "vitest";

const interfaceLanguage = vi.hoisted(() => ({ now: "" }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<object>()), firstLanguage: () => interfaceLanguage.now }));

import { beforeFigures, hasOwnWords } from "./format";

it("knows the languages Hayaki's own words are in", () => {
  const own = (languages: string[]) => languages.filter((language) => ((interfaceLanguage.now = language), hasOwnWords()));
  const written = ["en-US", "en-GB", "ja", "ja-JP", "zh-CN", "zh-SG", "zh-Hans-CN"];
  expect(own(written)).toEqual(written);
  // Anki has Traditional Chinese, where Hayaki's words would be Simplified.
  expect(own(["de", "de-DE", "fr", "zh-TW", "zh-HK", "zh-Hant-TW", "eo", "enm"])).toEqual([]);
});

it.each([
  ["Richtige Antworten bei Karten mit langem Intervall: 15/19 (78,95%)", "Richtige Antworten bei Karten mit langem Intervall"],
  ["Réponses exactes sur les cartes matures\u00a0: 15/19 (78,95%)", "Réponses exactes sur les cartes matures"],
  ["Հասուն քարտերի ճիշտ պատասխաններ՝ 15/19 (78,95%)", "Հասուն քարտերի ճիշտ պատասխաններ"],
  ["熟練卡片回答正確率：15/19（78.95%）", "熟練卡片回答正確率"],
  ["پاسخ های صحیح در کارتهای دائم: ۱۵/۱۹ (۷۸٫۹۵%)", "پاسخ های صحیح در کارتهای دائم"],
])("finds the label in %s", (sentence, label) => {
  expect(beforeFigures(sentence)).toBe(label);
});
