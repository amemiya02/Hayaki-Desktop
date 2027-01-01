// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui";

import { Chooser, ChooserList, filterChooserItems, type ChooserItem } from "./Chooser";

const noop = () => undefined;

const SIX_LEVEL: ChooserItem[] = [
  { id: 1n, name: "日本語::文法::JLPT::N2::敬語::謙譲語" },
  { id: 2n, name: "English::Vocabulary" },
];

describe("Unified Chooser (B-08)", () => {
  it("supports toolbar (28px r7) and field (32px r8) triggers with PathText for nested Decks", () => {
    const toolbar = renderToString(
      <TooltipProvider>
        <Chooser
          trigger="toolbar"
          label="Deck"
          shortcut="Ctrl+D"
          items={SIX_LEVEL}
          value={1n}
          onSelect={noop}
          open={false}
          onOpenChange={noop}
          searchLabel="Search Decks"
          hierarchical
        />
      </TooltipProvider>,
    );
    expect(toolbar).toContain("h-7");
    expect(toolbar).toContain("rounded-[7px]");
    expect(toolbar).toContain("謙譲語");
    expect(toolbar).toContain("flex-wrap-reverse"); // PathText

    const field = renderToString(
      <TooltipProvider>
        <Chooser
          trigger="field"
          label="Deck"
          items={SIX_LEVEL}
          value={1n}
          onSelect={noop}
          open={false}
          onOpenChange={noop}
          searchLabel="Search Decks"
          hierarchical
        />
      </TooltipProvider>,
    );
    expect(field).toContain("h-8");
    expect(field).toContain("rounded-[8px]");
    expect(field).toContain("謙譲語");
    expect(field).toContain("flex-wrap-reverse"); // PathText
  });

  it("renders a 36px search row, 28px r6 items with PathText and leading check, and a quiet empty line", () => {
    const list = renderToString(
      <ChooserList items={SIX_LEVEL} value={1n} searchLabel="Search Decks" hierarchical onSelect={noop} />,
    );
    expect(list).toContain("h-9");
    expect(list).toContain("h-7");
    expect(list).toContain("rounded-[6px]");
    expect(list).toContain("謙譲語");
    expect(list).toContain("lucide-check");

    const empty = renderToString(
      <ChooserList items={[]} value={null} searchLabel="Search Decks" hierarchical onSelect={noop} />,
    );
    expect(empty).toContain("No matches");
    expect(empty).toContain("text-ink-3");
  });

  it("filters 2,000 multi-level Decks by any path segment well under 16ms", () => {
    const many: ChooserItem[] = Array.from({ length: 2000 }, (_, i) => ({
      id: BigInt(i + 1),
      name: `Category ${i % 20}::Sub ${i % 50}::Topic ${i}::Leaf ${i}`,
    }));
    const start = performance.now();
    const hit = filterChooserItems(many, "Topic 1999");
    const elapsed = performance.now() - start;
    expect(hit).toHaveLength(1);
    expect(hit[0].id).toBe(2000n);
    expect(elapsed).toBeLessThan(16);
  });

  it("keeps committed selection separate from pointer hover in dialog mode (commitOnClick=false)", () => {
    const picked: bigint[] = [];
    const list = renderToString(
      <ChooserList
        items={SIX_LEVEL}
        value={1n}
        searchLabel="Filter"
        hierarchical
        commitOnClick={false}
        onPick={(item) => item && picked.push(item.id)}
        onSelect={noop}
      />,
    );
    expect(list).toContain("lucide-check");
    expect(picked).toEqual([]);
  });
});
