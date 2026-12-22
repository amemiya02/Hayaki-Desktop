// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const resources = vi.hoisted(() => ({ langs: ["ar", "en"] }));
vi.mock("./anki/generated/core", () => ({
  i18nResources: () => Promise.resolve({ json: new TextEncoder().encode(JSON.stringify({ resources: ["a = أ", "b = b"], langs: resources.langs })) }),
}));
vi.mock("./language", () => ({ applyStoredLanguage: () => Promise.resolve() }));

import { displayChord } from "./chord";
import { makeStrings, plainText, setupI18n, t, tr } from "./i18n";

/** What surrounds a run read left to right inside text read right to left. */
const ltr = (text: string) => `\u2066${text}\u2069`;
const strings = makeStrings({ en: { left: "{count} Cards left" }, zh: {}, ja: {} });

describe("Hayaki's English strings in a right-to-left language", () => {
  beforeAll(async () => {
    vi.stubGlobal("document", { documentElement: {} });
    await setupI18n();
  });
  afterAll(() => vi.unstubAllGlobals());

  it("keep their own word order, so a number stays in front of its words", () => {
    expect(strings("left", { count: 29 })).toBe(ltr("29 Cards left"));
    expect(t("common.retry")).toBe(ltr("Try again"));
    expect(displayChord("Ctrl+F")).toBe(ltr(displayChord("Ctrl+F").replace(/[\u2066\u2069]/g, "")));
  });

  it("can be matched against what is typed", () => {
    expect(plainText(t("common.retry"))).toBe("Try again");
  });

  it("leave Anki's strings alone", () => {
    expect(tr("a")).toBe("أ");
  });
});

describe("Hayaki's strings in a left-to-right language", () => {
  it("carry nothing extra", async () => {
    vi.stubGlobal("document", { documentElement: {} });
    resources.langs = ["zh-CN", "en"];
    await setupI18n();
    expect(strings("left", { count: 29 })).toBe("29 Cards left");
    expect(displayChord("Ctrl+F")).not.toMatch(/[\u2066\u2069]/);
    vi.unstubAllGlobals();
  });
});
