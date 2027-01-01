// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

// Strings Hayaki adds for Export and maintenance tool reports. Anki's own
// words come from the core (`tr`).
import { makeStrings } from "@/lib/i18n";

export const tt = makeStrings({
  en: {
    exportFile: "File",
    exportInclude: "Include",
  },
  zh: {
    exportFile: "文件",
    exportInclude: "包含",
  },
  ja: {
    exportFile: "ファイル",
    exportInclude: "含める項目",
  },
});
