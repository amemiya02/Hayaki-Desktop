// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui";
import { ComputeParamsProgressSchema } from "@/lib/anki/proto/anki/collection_pb";
import { DeckConfig_ConfigSchema, DeckConfigsForUpdateSchema } from "@/lib/anki/proto/anki/deck_config_pb";

import { OptionFilter } from "./controls";
import { FsrsSection } from "./FsrsSection";
import { fromServer, type OptionsState } from "./model";

function sampleState(params: number[] = [], legacyEvaluate = false): OptionsState {
  const config = create(DeckConfig_ConfigSchema, {
    newPerDay: 20,
    reviewsPerDay: 200,
    desiredRetention: 0.9,
    fsrsParams6: params,
    learnSteps: [1, 10],
    relearnSteps: [10],
    easyDaysPercentages: [1, 1, 1, 1, 1, 1, 1],
  });
  const data = create(DeckConfigsForUpdateSchema, {
    allConfig: [{ config: { id: 1n, name: "Default", config }, useCount: 1 }],
    currentDeck: { name: "Japanese", configId: 1n, limits: {} },
    defaults: { config },
    fsrs: true,
    fsrsLegacyEvaluate: legacyEvaluate,
  });
  return fromServer(1n, data);
}

describe("FSRS section", () => {
  it("shows Default parameters, open rows for Help me decide and Simulator, labelled 260px search field, and 28px secondary buttons", () => {
    const state = sampleState([], true);
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <FsrsSection state={state} saved={state} update={() => undefined} notify={() => undefined} onOptimizeAll={() => undefined} />
      </TooltipProvider>,
    );
    expect(html).toContain("Default parameters");
    expect(html).toContain("Reviews used to optimize");
    expect(html).toContain("w-[260px]");
    expect((html.match(/lucide-chevron-right/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(html).toContain(">Optimize<");
    expect(html).not.toContain("bg-accent text-on-accent");
  });

  it("shows truncated mono values with full title when custom parameters are set", () => {
    const params = Array.from({ length: 19 }, (_, i) => (i + 1) * 0.1);
    const state = sampleState(params);
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <FsrsSection state={state} saved={state} update={() => undefined} notify={() => undefined} onOptimizeAll={() => undefined} />
      </TooltipProvider>,
    );
    expect(html).not.toContain("Default parameters");
    expect(html).toContain("font-mono");
    expect(html).toContain('title="0.1000, 0.2000');
  });

  it("keeps row height with a 3px progress bar at the bottom edge while optimizing all presets", () => {
    const state = sampleState();
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <FsrsSection
          state={state}
          saved={state}
          update={() => undefined}
          notify={() => undefined}
          onOptimizeAll={() => undefined}
          optimizingAll
          allProgress={create(ComputeParamsProgressSchema, { current: 50, total: 100, reviews: 400 })}
        />
      </TooltipProvider>,
    );
    expect(html).toContain('role="progressbar"');
    expect(html).toContain("h-[3px]");
    expect(html).toContain("bottom-0");
  });

  it("keeps ActionRow options as direct groupBox children so filtering hides dividers and progress together", () => {
    const state = sampleState([], true);
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <OptionFilter.Provider value="Simulator">
          <FsrsSection
            state={state}
            saved={state}
            update={() => undefined}
            notify={() => undefined}
            onOptimizeAll={() => undefined}
            optimizingAll
            allProgress={create(ComputeParamsProgressSchema, { current: 50, total: 100, reviews: 400 })}
          />
        </OptionFilter.Provider>
      </TooltipProvider>,
    );
    // No bare `<div class="relative"><div data-option` wrapper sits around ActionRow.
    expect(html).not.toMatch(/<div class="relative"><div data-option/);
    // The progress bar renders inside the hidden Optimize All option, so it hides with the row.
    expect(html).toMatch(/<div data-option="true" hidden="" class="relative">[\s\S]*?role="progressbar"/);
    // Only the matching Simulator option is visible (not hidden), with no unhidden wrapper before it.
    expect(html).toMatch(/<div data-option="true">[\s\S]*?simulator/i);
    expect((html.match(/<div data-option="true">/g) ?? []).length).toBe(1);
  });
});
