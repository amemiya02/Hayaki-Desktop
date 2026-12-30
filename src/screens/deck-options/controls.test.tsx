// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { Row } from "./controls";

it("a label that needs two lines breaks before the brackets it ends in, not inside them", () => {
  const label = (text: string) => renderToStaticMarkup(<Row label={text} name={text} />).match(/<label[^>]*>(.*?)<\/label>/)![1];
  expect(label("每日新卡片的上限（张/天）")).toBe('每日新卡片的上限<span class="inline-block">（张/天）</span>');
  expect(label("解答時間の上限 (秒)")).toBe('解答時間の上限 <span class="inline-block">(秒)</span>');
  for (const plain of ["New cards/day", "记忆难点（leech）阈值", "(slow)"]) expect(label(plain)).toBe(plain);
});
