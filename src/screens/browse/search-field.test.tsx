// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui";

import { BrowseSearch } from "./SearchField";

const noop = () => undefined;

function renderSearch(props: Partial<Parameters<typeof BrowseSearch>[0]> = {}) {
  return renderToString(
    <TooltipProvider>
      <BrowseSearch
        value=""
        onChange={noop}
        onSubmit={noop}
        onClear={noop}
        onEscape={noop}
        onDismissError={noop}
        searching={false}
        error={null}
        {...props}
      />
    </TooltipProvider>,
  );
}

describe("BrowseSearch (B-03)", () => {
  it("takes free toolbar room between 160px and 480px while preserving narrow collapse", () => {
    const out = renderSearch();
    expect(out).toContain("min-w-[160px]");
    expect(out).toContain("max-w-[480px]");
    expect(out).toContain("@max-[700px]/toolbar:min-w-[120px]");
    expect(out).toContain("@max-[480px]/toolbar:min-w-[80px]");
    expect(out).toContain("data-over-title");
  });

  it("shows a 20px Clear button with a 12px X when text is present, and hides it when empty", () => {
    expect(renderSearch({ value: "" })).not.toContain('aria-label="Clear"');
    const withText = renderSearch({ value: "deck:English" });
    expect(withText).toContain('aria-label="Clear"');
    expect(withText).toContain("size-5");
    expect(withText).toContain("size-3");
  });

  it("replaces the clear button with a 14px spinner while a slow search is running", () => {
    const out = renderSearch({ value: "deck:English", searching: true, showSpinner: true });
    expect(out).not.toContain('aria-label="Clear"');
    expect(out).toContain("animate-spin");
    expect(out).toContain("size-3.5");
  });

  it("marks the field invalid with aria-describedby when an error is shown", () => {
    const out = renderSearch({ value: "deck:(", error: "Invalid search" });
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('aria-describedby="browse-search-error"');
    expect(out).toContain("border-danger");
  });

  it("adjusts text alignment on Windows so search text sits level with toolbar neighbors", () => {
    const out = renderSearch({ value: "test" });
    expect(out).toContain("[:root[data-platform=windows]_&amp;]:pb-px");
  });
});
