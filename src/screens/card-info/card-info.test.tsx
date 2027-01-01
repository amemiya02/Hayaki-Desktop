// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui";
import {
  CardStatsResponse_StatsRevlogEntrySchema,
  CardStatsResponseSchema,
  RevlogEntry_ReviewKind as ReviewKind,
} from "@/lib/anki/proto/anki/stats_pb";

import { CardInfoBody } from "./CardInfoDialog";
import { ForgettingCurve } from "./ForgettingCurve";

const DAY = 86400;

describe("Card Info (T-05)", () => {
  const revlog = [
    create(CardStatsResponse_StatsRevlogEntrySchema, {
      time: BigInt(Math.floor(Date.now() / 1000) - 2 * DAY),
      reviewKind: ReviewKind.REVIEW,
      ease: 2500,
      interval: 8 * DAY,
      buttonChosen: 3,
      takenSecs: 6,
      memoryState: { stability: 8, difficulty: 5 },
    }),
    create(CardStatsResponse_StatsRevlogEntrySchema, {
      time: BigInt(Math.floor(Date.now() / 1000) - 10 * DAY),
      reviewKind: ReviewKind.LEARNING,
      ease: 2500,
      interval: DAY,
      buttonChosen: 3,
      takenSecs: 4,
      memoryState: { stability: 2, difficulty: 5 },
    }),
  ];

  it("renders nested Deck names with PathText and uses Browse's 28px 11/600 review log header", () => {
    const stats = create(CardStatsResponseSchema, {
      added: 1_700_000_000n,
      cardId: 101n,
      noteId: 202n,
      reviews: 2,
      lapses: 0,
      cardType: "Card 1",
      notetype: "Basic",
      deck: "日本語::文法::N2::助詞",
      preset: "Default",
      memoryState: { stability: 8, difficulty: 5 },
      fsrsRetrievability: 0.92,
      desiredRetention: 0.9,
      revlog,
    });
    const html = renderToString(
      <TooltipProvider>
        <CardInfoBody stats={stats} />
      </TooltipProvider>,
    );
    // PathText splits parents and leaf with flex-wrap-reverse so the leaf survives truncation
    expect(html).toContain("flex-wrap-reverse");
    expect(html).toContain("助詞");
    expect(html).toContain('title="日本語::文法::N2::助詞"');
    // Label column 12px ink-2, value column 13px ink
    expect(html).toContain("text-caption text-ink-2");
    expect(html).toContain("text-control text-ink");
    // Review log table header: 28px (h-7), 11/600 (text-micro font-semibold text-ink-3), explicit start alignment on Date & Type
    expect(html).toContain("text-micro font-semibold text-ink-3");
    expect(html).toContain("h-7");
    expect(html).toMatch(/<th scope="col" class="h-7 px-4 text-start font-semibold">[^<]*card-stats-review-log-date<\/th>/);
    expect(html).toMatch(/<th scope="col" class="h-7 px-3 text-start font-semibold">[^<]*card-stats-review-log-type<\/th>/);
  });

  it("draws the forgetting curve with T-02 line, area, grid, 7px dot and TipCard", () => {
    const html = renderToString(
      <ForgettingCurve revlog={revlog} desiredRetention={0.9} decay={0.1542} width={680} initialHover={0} />,
    );
    expect(html).toContain('stroke="var(--line-soft)"');
    expect(html).toContain('stroke="var(--line-strong)"');
    expect(html).toContain('fill="var(--ink)" fill-opacity="0.05"');
    expect(html).toContain('stroke="var(--surface)" stroke-width="3.5"');
    expect(html).toContain('stroke="var(--ink-2)" stroke-width="1.5"');
    // 7px dot (r=3.5) with 2px surface edge (r=5.5)
    expect(html).toContain('r="5.5" fill="var(--surface)"');
    expect(html).toContain('r="3.5" fill="var(--ink-2)"');
    // TipCard table inside popover positioned 8px from top
    expect(html).toContain("top:8px");
    expect(html).toContain("card-stats-fsrs-retrievability");
  });
});
