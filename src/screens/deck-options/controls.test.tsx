// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui";

import { Row, stripTrailingUnit } from "./controls";

describe("Deck Options controls", () => {
  it("a label that needs two lines breaks before the brackets it ends in, not inside them", () => {
    const label = (text: string) => renderToStaticMarkup(<Row label={text} name={text} />).match(/<label[^>]*>(.*?)<\/label>/)![1];
    expect(label("每日新卡片的上限（张/天）")).toBe('每日新卡片的上限<span class="inline-block">（张/天）</span>');
    expect(label("解答時間の上限 (秒)")).toBe('解答時間の上限 <span class="inline-block">(秒)</span>');
    for (const plain of ["New cards/day", "记忆难点（leech）阈值", "(slow)"]) expect(label(plain)).toBe(plain);
  });

  it("uses a quiet 14px CircleHelp button that brightens on row hover/focus and places 14px Reset before the control", () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <Row label="Maximum interval" name="Maximum interval" help="How long between reviews." hint="Approx. 1.0x" onRestore={() => undefined}>
          <span data-control="" />
        </Row>
      </TooltipProvider>,
    );
    expect(html).toContain("lucide-circle-help");
    expect(html).toContain("opacity-55");
    expect(html).toContain("group-hover/row:opacity-100");
    expect(html).toContain("group-focus-within/row:opacity-100");
    expect(html).toContain("Approx. 1.0x");
    const resetPos = html.indexOf("lucide-rotate-ccw");
    const controlPos = html.indexOf("data-control");
    expect(resetPos).toBeGreaterThan(-1);
    expect(resetPos).toBeLessThan(controlPos);
    expect(html).toMatch(/lucide-rotate-ccw[^>]*size-3\.5|size-3\.5[^>]*lucide-rotate-ccw/);
  });

  it("never repeats a unit in both label and field", () => {
    expect(stripTrailingUnit("复习卡片的最大间隔（天）", "天")).toBe("复习卡片的最大间隔");
    expect(stripTrailingUnit("Maximum interval (days)", "days")).toBe("Maximum interval");
    expect(stripTrailingUnit("Maximum interval", "days")).toBe("Maximum interval");
    expect(stripTrailingUnit("每日新卡片的上限（张/天）", undefined)).toBe("每日新卡片的上限（张/天）");
  });
});
