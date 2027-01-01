// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (path: string) => path }));

import { TooltipProvider } from "@/components/ui";
import { NotetypeSchema } from "@/lib/anki/proto/anki/notetypes_pb";

import { EditorField } from "./EditorField";
import { EditorToolbar } from "./EditorToolbar";
import { FieldsEditor } from "./FieldsEditor";
import { TagEditor } from "./TagEditor";
import { DIVIDER } from "./toolbar-fit";

const noop = () => undefined;
const render = (node: ReactNode) =>
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>{node}</TooltipProvider>
    </QueryClientProvider>,
  );

const notetype = create(NotetypeSchema, {
  id: 1n,
  name: "Basic",
  fields: [{ name: "Front" }, { name: "Back" }],
});

describe("Editor layout and single left edge (B-06)", () => {
  it("puts the field name before the collapse chevron in a 24px header above an r8 box", () => {
    const expanded = render(
      <EditorField
        index={0}
        config={{ name: "Front", description: "", fontName: "Arial", fontSize: 20, rtl: false, plainText: false }}
        value=""
        onChange={noop}
        richOpen
        htmlOpen={false}
        onToggleHtml={noop}
        collapsed={false}
        onToggleCollapsed={noop}
        focused={false}
        dropTarget={false}
        onFocusInput={noop}
        onBlurInput={noop}
        onFiles={noop}
        registerRich={noop}
        registerPlain={noop}
      />,
    );
    expect(expanded.indexOf(">Front<")).toBeLessThan(expanded.indexOf("lucide-chevron-right"));
    expect(expanded).toContain("h-6");
    expect(expanded).not.toContain("ps-0.5");
    expect(expanded).toContain("rounded-[8px]");
    expect(expanded).not.toContain("rounded-[10px]");
    expect(expanded).toContain("opacity-0 group-hover/field:opacity-100");

    const collapsed = render(
      <EditorField
        index={0}
        config={{ name: "Front", description: "", fontName: "Arial", fontSize: 20, rtl: false, plainText: false }}
        value="hello"
        onChange={noop}
        richOpen
        htmlOpen={false}
        onToggleHtml={noop}
        collapsed
        onToggleCollapsed={noop}
        focused={false}
        dropTarget={false}
        onFocusInput={noop}
        onBlurInput={noop}
        onFiles={noop}
        registerRich={noop}
        registerPlain={noop}
      />,
    );
    expect(collapsed).toContain("opacity-100");

    const invalid = render(
      <EditorField
        index={0}
        config={{ name: "Front", description: "", fontName: "Arial", fontSize: 20, rtl: false, plainText: false }}
        value=""
        onChange={noop}
        richOpen
        htmlOpen={false}
        onToggleHtml={noop}
        collapsed={false}
        onToggleCollapsed={noop}
        focused
        invalid
        dropTarget={false}
        onFocusInput={noop}
        onBlurInput={noop}
        onFiles={noop}
        registerRich={noop}
        registerPlain={noop}
      />,
    );
    expect(invalid).toContain("border-danger");
    expect(invalid).toContain("shadow-ring-danger");
    expect(invalid).toContain('aria-invalid="true"');
  });

  it("renders a 40px solid bg toolbar without blur or divider lines, 8px group gaps, and aligned tags", () => {
    expect(DIVIDER).toBe(8);
    const bar = render(
      <EditorToolbar
        active={new Set()}
        richTarget
        onCommand={noop}
        onCloze={noop}
        onMath={noop}
        onAttach={noop}
        colours={{ text: "#000000", highlight: "#ffec99" }}
        onColour={noop}
        colourOpen={null}
        onColourOpen={noop}
        clozeEnabled
      />,
    );
    expect(bar).not.toContain("w-px shrink-0 bg-line");
    expect(bar).toContain("w-2 shrink-0");

    const editor = render(
      <FieldsEditor notetype={notetype} mode="edit" fields={["", ""]} onFieldChange={noop} tags={[]} onTagsChange={noop} />,
    );
    expect(editor).toContain("h-10");
    expect(editor).toContain("bg-bg");
    expect(editor).not.toContain("backdrop-blur");
    expect(editor).toContain("border-transparent");
    expect(editor).not.toContain("ps-0.5");

    const tags = render(<TagEditor tags={["verb::n2"]} onChange={noop} />);
    expect(tags).toContain("rounded-[8px]");
    expect(tags).toContain("gap-1.5");
    expect(tags).toContain("h-6");
    expect(tags).toContain("rounded-[6px]");
  });
});
